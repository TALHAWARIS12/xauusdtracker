import { prisma } from "@/lib/prisma";
import { resolveCountryCodeFromRequest } from "@/lib/analytics/geo-intelligence";

export type SupportedOAuthProvider = "google" | "apple";

export interface OAuthTokenFields {
  type?: string | null;
  access_token?: string | null;
  refresh_token?: string | null;
  expires_at?: number | null;
  token_type?: string | null;
  scope?: string | null;
  id_token?: string | null;
  session_state?: string | null;
}

export interface ResolveOAuthUserInput {
  provider: SupportedOAuthProvider;
  providerAccountId: string;
  email?: string | null;
  emailVerified: boolean;
  name?: string | null;
  image?: string | null;
  tokens?: OAuthTokenFields;
  referralCode?: string | null;
  timezone?: string | null;
  requestHeaders?: Headers | null;
}

export interface ResolvedOAuthUser {
  id: string;
  email: string;
  name: string | null;
  image: string | null;
  role: "USER" | "ADMIN";
  status: "ACTIVE" | "SUSPENDED";
  tokenVersion: number;
}

export type ResolveOAuthUserResult =
  | {
      ok: true;
      user: ResolvedOAuthUser;
      isNewUser: boolean;
      linkedExistingUser: boolean;
    }
  | {
      ok: false;
      code: "SUSPENDED" | "EMAIL_REQUIRED" | "EMAIL_NOT_VERIFIED" | "DB_ERROR";
      redirectUrl: string;
    };

const USER_SELECT = {
  id: true,
  email: true,
  name: true,
  image: true,
  emailVerified: true,
  role: true,
  status: true,
  tokenVersion: true,
} as const;

export function normalizeEmail(raw?: string | null): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().toLowerCase();
  return cleaned.length > 0 ? cleaned : null;
}

export function normalizeDisplayName(raw?: string | null): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.replace(/\s+/g, " ").trim();
  return cleaned.length > 0 ? cleaned.slice(0, 120) : null;
}

export function normalizeImageUrl(raw?: string | null): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim();
  if (!cleaned) return null;
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return cleaned.slice(0, 2048);
    }
  } catch {}
  return null;
}

export function isApplePrivateRelayEmail(email?: string | null): boolean {
  const normalized = normalizeEmail(email);
  return Boolean(normalized && normalized.endsWith("@privaterelay.appleid.com"));
}

/**
 * Formats linked OAuth provider IDs into a friendly phrase for password-login errors,
 * e.g. "Google", "Apple", or "Google or Apple".
 */
export function formatOAuthProvidersLabel(providers: readonly string[]): string {
  const labels = new Set<string>();
  for (const p of providers) {
    const key = p.toLowerCase().trim();
    if (key === "google") labels.add("Google");
    else if (key === "apple") labels.add("Apple");
    else if (key) labels.add(key.charAt(0).toUpperCase() + key.slice(1));
  }
  const ordered = Array.from(labels);
  if (ordered.length === 0) return "Google or Apple";
  if (ordered.length === 1) return ordered[0];
  if (ordered.length === 2) return `${ordered[0]} or ${ordered[1]}`;
  return `${ordered.slice(0, -1).join(", ")}, or ${ordered[ordered.length - 1]}`;
}

export function buildOAuthOnlyLoginMessage(providers: readonly string[]): string {
  const label = formatOAuthProvidersLabel(providers);
  return `This account uses ${label} sign-in and does not have a password set. Please sign in with ${label}.`;
}

function isUniqueConstraintError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === "P2002"
  );
}

function buildTokenUpdateData(tokens?: OAuthTokenFields) {
  const data: Record<string, string | number | null> = {};
  if (!tokens) return data;
  if (typeof tokens.access_token === "string" && tokens.access_token.length > 0) {
    data.access_token = tokens.access_token;
  }
  // Never overwrite an existing refresh_token with null/undefined (Google only sends it on first consent)
  if (typeof tokens.refresh_token === "string" && tokens.refresh_token.length > 0) {
    data.refresh_token = tokens.refresh_token;
  }
  if (typeof tokens.expires_at === "number" && Number.isFinite(tokens.expires_at)) {
    data.expires_at = tokens.expires_at;
  }
  if (typeof tokens.token_type === "string" && tokens.token_type.length > 0) {
    data.token_type = tokens.token_type;
  }
  if (typeof tokens.scope === "string" && tokens.scope.length > 0) {
    data.scope = tokens.scope;
  }
  if (typeof tokens.id_token === "string" && tokens.id_token.length > 0) {
    data.id_token = tokens.id_token;
  }
  if (typeof tokens.session_state === "string" && tokens.session_state.length > 0) {
    data.session_state = tokens.session_state;
  }
  return data;
}

function toResolvedUser(dbUser: {
  id: string;
  email: string;
  name: string | null;
  image: string | null;
  role: "USER" | "ADMIN";
  status: "ACTIVE" | "SUSPENDED";
  tokenVersion: number;
}): ResolvedOAuthUser {
  return {
    id: dbUser.id,
    email: dbUser.email,
    name: dbUser.name,
    image: dbUser.image,
    role: dbUser.role,
    status: dbUser.status,
    tokenVersion: dbUser.tokenVersion,
  };
}

/**
 * Resolves, safely links, or creates a Prisma User + Account for Google or Apple OAuth.
 *
 * Guarantees:
 * 1. Returning OAuth users are matched first by `(provider, providerAccountId)` so Apple
 *    Hide My Email and subsequent Apple logins that omit email/name always resolve cleanly.
 * 2. Stored `User.name` is NEVER overwritten with `null` or empty string (preserves Apple's
 *    one-time first-login name across all future logins).
 * 3. Safe email-based account linking ONLY links when the OAuth provider asserts the email
 *    is verified (`emailVerified === true`), preserving any existing `passwordHash`.
 * 4. Suspended users are always rejected before session issuance.
 * 5. Concurrent double-clicks (`P2002`) recover cleanly via a single re-lookup retry.
 */
export async function resolveOrCreateOAuthUser(
  input: ResolveOAuthUserInput,
  attempt = 0
): Promise<ResolveOAuthUserResult> {
  const provider = input.provider;
  const providerAccountId = input.providerAccountId.trim();
  const normalizedEmail = normalizeEmail(input.email);
  const incomingName = normalizeDisplayName(input.name);
  const incomingImage = normalizeImageUrl(input.image);
  const accountType = input.tokens?.type || "oidc";

  if (!providerAccountId) {
    return {
      ok: false,
      code: "DB_ERROR",
      redirectUrl: "/login?error=OAuthCallbackError",
    };
  }

  try {
    // 1. Primary lookup by stable (provider, providerAccountId) identity
    const existingAccount = await prisma.account.findUnique({
      where: {
        provider_providerAccountId: {
          provider,
          providerAccountId,
        },
      },
      include: {
        user: { select: USER_SELECT },
      },
    });

    if (existingAccount?.user) {
      const dbUser = existingAccount.user;
      if (dbUser.status !== "ACTIVE") {
        return {
          ok: false,
          code: "SUSPENDED",
          redirectUrl: "/login?error=suspended",
        };
      }

      // Build non-destructive profile updates: NEVER overwrite existing name/image with null
      const userUpdates: {
        lastLoginAt: Date;
        name?: string;
        image?: string;
        emailVerified?: Date;
      } = {
        lastLoginAt: new Date(),
      };

      if (!dbUser.name && incomingName) {
        userUpdates.name = incomingName;
      }
      if (!dbUser.image && incomingImage) {
        userUpdates.image = incomingImage;
      }
      if (!dbUser.emailVerified && input.emailVerified) {
        userUpdates.emailVerified = new Date();
      }

      const tokenUpdates = buildTokenUpdateData(input.tokens);

      const updatedUser = await prisma.user.update({
        where: { id: dbUser.id },
        data: userUpdates,
        select: USER_SELECT,
      });

      if (Object.keys(tokenUpdates).length > 0) {
        await prisma.account
          .update({
            where: { id: existingAccount.id },
            data: tokenUpdates,
          })
          .catch((err) => {
            console.warn("[oauth] Non-fatal token refresh update error:", err);
          });
      }

      return {
        ok: true,
        user: toResolvedUser(updatedUser),
        isNewUser: false,
        linkedExistingUser: false,
      };
    }

    // 2. First time seeing this (provider, providerAccountId): require a verified email
    if (!normalizedEmail) {
      return {
        ok: false,
        code: "EMAIL_REQUIRED",
        redirectUrl: "/login?error=OAuthEmailRequired",
      };
    }

    if (!input.emailVerified) {
      return {
        ok: false,
        code: "EMAIL_NOT_VERIFIED",
        redirectUrl: "/login?error=EmailNotVerified",
      };
    }

    // 3. Check for an existing User with the same verified email (Safe Account Linking)
    const existingUserByEmail = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: USER_SELECT,
    });

    if (existingUserByEmail) {
      if (existingUserByEmail.status !== "ACTIVE") {
        return {
          ok: false,
          code: "SUSPENDED",
          redirectUrl: "/login?error=suspended",
        };
      }

      const userUpdates: {
        lastLoginAt: Date;
        name?: string;
        image?: string;
        emailVerified?: Date;
      } = {
        lastLoginAt: new Date(),
      };

      if (!existingUserByEmail.name && incomingName) {
        userUpdates.name = incomingName;
      }
      if (!existingUserByEmail.image && incomingImage) {
        userUpdates.image = incomingImage;
      }
      if (!existingUserByEmail.emailVerified && input.emailVerified) {
        userUpdates.emailVerified = new Date();
      }

      const linkedUser = await prisma.$transaction(async (tx) => {
        await tx.account.create({
          data: {
            userId: existingUserByEmail.id,
            type: accountType,
            provider,
            providerAccountId,
            ...buildTokenUpdateData(input.tokens),
          },
        });

        return tx.user.update({
          where: { id: existingUserByEmail.id },
          data: userUpdates,
          select: USER_SELECT,
        });
      });

      return {
        ok: true,
        user: toResolvedUser(linkedUser),
        isNewUser: false,
        linkedExistingUser: true,
      };
    }

    // 4. Brand-new OAuth user sign-up
    let validReferralCode: string | null = null;
    if (
      typeof input.referralCode === "string" &&
      input.referralCode.trim().length > 0
    ) {
      const normalizedRef = input.referralCode.trim().toUpperCase();
      const referrer = await prisma.user.findUnique({
        where: { referralCode: normalizedRef },
        select: { id: true },
      });
      if (referrer) {
        validReferralCode = normalizedRef;
      }
    }

    const createdUser = await prisma.$transaction(async (tx) => {
      return tx.user.create({
        data: {
          email: normalizedEmail,
          name: incomingName,
          image: incomingImage,
          emailVerified: new Date(),
          passwordHash: null,
          role: "USER",
          status: "ACTIVE",
          lastLoginAt: new Date(),
          referredByCode: validReferralCode,
          subscription: {
            create: {
              status: "INACTIVE",
            },
          },
          accounts: {
            create: {
              type: accountType,
              provider,
              providerAccountId,
              ...buildTokenUpdateData(input.tokens),
            },
          },
        },
        select: USER_SELECT,
      });
    });

    // Best-effort geo telemetry matching email/password registration
    if (input.requestHeaders || input.timezone) {
      try {
        const countryCode = resolveCountryCodeFromRequest(
          input.requestHeaders ?? new Headers(),
          input.timezone ?? null
        );
        await prisma.siteVisit.create({
          data: {
            path: "/__account_geo__",
            ipHash: createdUser.id,
            userAgent: countryCode,
            referrer: normalizedEmail,
          },
        });
      } catch {}
    }

    return {
      ok: true,
      user: toResolvedUser(createdUser),
      isNewUser: true,
      linkedExistingUser: false,
    };
  } catch (err) {
    // Handle concurrent double-click race cleanly by retrying lookup once
    if (attempt === 0 && isUniqueConstraintError(err)) {
      return resolveOrCreateOAuthUser(input, 1);
    }
    console.error(`[oauth] Failed to resolve ${provider} user:`, err);
    return {
      ok: false,
      code: "DB_ERROR",
      redirectUrl: "/login?error=OAuthCallbackError",
    };
  }
}
