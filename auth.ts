import NextAuth from "next-auth";
import type { NextAuthConfig } from "next-auth";
import type { NextRequest } from "next/server";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import Apple from "next-auth/providers/apple";
import bcrypt from "bcryptjs";
import { cookies, headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import { z } from "zod";
import { authConfig } from "@/auth.config";
import { checkRateLimit, RATE_LIMIT_PRESETS } from "@/lib/security/rate-limit";
import {
  detectSecureRequest,
  extractAppleProfile,
  getAppleOAuthConfig,
  getGoogleOAuthConfig,
  getOAuthCookieConfig,
} from "@/lib/auth/oauth-config";
import {
  resolveOrCreateOAuthUser,
  type SupportedOAuthProvider,
} from "@/lib/auth/oauth-account";

const credentialsSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1, "Password is required").max(72),
});

const DB_SESSION_REVALIDATE_MS = 5 * 60_000; // Re-verify user status/role/tokenVersion every 5m

function isSupportedOAuthProvider(
  provider?: string | null
): provider is SupportedOAuthProvider {
  return provider === "google" || provider === "apple";
}

function buildProviders(): NextAuthConfig["providers"] {
  const providers: NextAuthConfig["providers"] = [
    Credentials({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        const parsedCredentials = credentialsSchema.safeParse(credentials);

        if (!parsedCredentials.success) {
          return null;
        }

        const normalizedEmail = parsedCredentials.data.email.toLowerCase().trim();
        const { password } = parsedCredentials.data;

        // Protect credentials sign-in against brute force
        const rl = checkRateLimit(
          `auth:login:${normalizedEmail}`,
          RATE_LIMIT_PRESETS.AUTH_LOGIN
        );
        if (!rl.allowed) {
          return null;
        }

        const user = await prisma.user.findUnique({
          where: { email: normalizedEmail },
        });

        // Guard against OAuth-only accounts (passwordHash === null) so bcrypt never crashes
        if (!user || !user.passwordHash) {
          return null;
        }

        // Block suspended / deactivated accounts from signing in
        if (user.status !== "ACTIVE") {
          return null;
        }

        const isPasswordValid = await bcrypt.compare(password, user.passwordHash);

        if (!isPasswordValid) {
          return null;
        }

        // Record last login timestamp (non-blocking)
        prisma.user
          .update({
            where: { id: user.id },
            data: { lastLoginAt: new Date() },
          })
          .catch(() => null);

        return {
          id: user.id,
          email: user.email,
          name: user.name ?? undefined,
          image: user.image ?? undefined,
          role: user.role,
          status: user.status,
          tokenVersion: user.tokenVersion,
        };
      },
    }),
  ];

  const googleCfg = getGoogleOAuthConfig();
  if (googleCfg) {
    providers.push(
      Google({
        clientId: googleCfg.clientId,
        clientSecret: googleCfg.clientSecret,
        authorization: {
          params: {
            prompt: "select_account",
          },
        },
      })
    );
  }

  const appleCfg = getAppleOAuthConfig();
  if (appleCfg) {
    providers.push(
      Apple({
        clientId: appleCfg.clientId,
        clientSecret: appleCfg.clientSecret,
        authorization: {
          params: {
            scope: "name email",
            response_mode: "form_post",
          },
        },
        profile(rawProfile) {
          const extracted = extractAppleProfile(
            rawProfile as unknown as Record<string, unknown>
          );
          return {
            id: extracted.sub,
            name: extracted.name,
            email: extracted.email,
            image: null,
          };
        },
      })
    );
  }

  return providers;
}

async function buildRuntimeAuthConfig(req?: NextRequest): Promise<NextAuthConfig> {
  let reqHeaders: Headers | null = req?.headers ?? null;
  if (!reqHeaders) {
    try {
      reqHeaders = new Headers(await headers());
    } catch {
      reqHeaders = null;
    }
  }

  const isSecure = detectSecureRequest(req, reqHeaders);
  const oauthCookies = getOAuthCookieConfig(isSecure);

  return {
    ...authConfig,
    ...(oauthCookies ? { cookies: oauthCookies } : {}),
    session: {
      strategy: "jwt",
      maxAge: 30 * 24 * 60 * 60,
      updateAge: 12 * 60 * 60,
    },
    callbacks: {
      ...authConfig.callbacks,
      async signIn({ user, account, profile }) {
        // Existing Credentials login is already authenticated in authorize()
        if (!account || account.provider === "credentials") {
          return true;
        }

        if (!isSupportedOAuthProvider(account.provider)) {
          return true;
        }

        const rawProfile = (profile ?? {}) as Record<string, unknown>;
        let email: string | null = null;
        let emailVerified = false;
        let name: string | null = null;
        let image: string | null = null;

        if (account.provider === "google") {
          email =
            typeof rawProfile.email === "string"
              ? rawProfile.email
              : typeof user.email === "string"
              ? user.email
              : null;
          emailVerified = rawProfile.email_verified === true;
          name =
            typeof rawProfile.name === "string"
              ? rawProfile.name
              : typeof user.name === "string"
              ? user.name
              : null;
          image =
            typeof rawProfile.picture === "string"
              ? rawProfile.picture
              : typeof user.image === "string"
              ? user.image
              : null;
        } else {
          const extracted = extractAppleProfile(rawProfile);
          email =
            extracted.email ??
            (typeof user.email === "string" ? user.email : null);
          emailVerified = extracted.emailVerified;
          // Apple only sends name on first consent; never substitute email as name
          const fallbackName =
            typeof user.name === "string" &&
            user.name.trim().length > 0 &&
            user.name.trim().toLowerCase() !== (email ?? "").trim().toLowerCase()
              ? user.name
              : null;
          name = extracted.name ?? fallbackName;
          image = null;
        }

        // Preserve optional referral code & timezone from /register OAuth sign-ups
        let referralCode: string | null = null;
        let timezone: string | null = null;
        try {
          const cookieStore = await cookies();
          referralCode = cookieStore.get("xauusd_oauth_ref")?.value ?? null;
          timezone = cookieStore.get("xauusd_oauth_tz")?.value ?? null;
        } catch {}

        const resolved = await resolveOrCreateOAuthUser({
          provider: account.provider,
          providerAccountId: account.providerAccountId,
          email,
          emailVerified,
          name,
          image,
          tokens: {
            type: account.type,
            access_token: account.access_token ?? null,
            refresh_token: account.refresh_token ?? null,
            expires_at: account.expires_at ?? null,
            token_type: account.token_type ?? null,
            scope: account.scope ?? null,
            id_token: account.id_token ?? null,
            session_state:
              typeof account.session_state === "string"
                ? account.session_state
                : null,
          },
          referralCode,
          timezone,
          requestHeaders: reqHeaders,
        });

        if (!resolved.ok) {
          return resolved.redirectUrl;
        }

        // Hydrate the NextAuth user object with the canonical Prisma User record
        // so the immediately following jwt() callback receives the real DB cuid, role & status.
        user.id = resolved.user.id;
        user.email = resolved.user.email;
        user.name = resolved.user.name;
        user.image = resolved.user.image;
        user.role = resolved.user.role;
        user.status = resolved.user.status;
        user.tokenVersion = resolved.user.tokenVersion;

        return true;
      },
      async jwt({ token, user, account }) {
        if (user) {
          let resolvedId = user.id;
          let resolvedEmail = user.email ?? token.email;
          let resolvedName = user.name ?? null;
          let resolvedImage = user.image ?? null;
          let resolvedRole = user.role;
          let resolvedStatus = user.status;
          let resolvedTokenVersion = user.tokenVersion;

          // Defensive DB hydration for OAuth sign-ins if callback context ever lacked DB metadata
          if (
            account &&
            isSupportedOAuthProvider(account.provider) &&
            account.providerAccountId &&
            (!resolvedRole || typeof resolvedTokenVersion !== "number")
          ) {
            try {
              const linkedAccount = await prisma.account.findUnique({
                where: {
                  provider_providerAccountId: {
                    provider: account.provider,
                    providerAccountId: account.providerAccountId,
                  },
                },
                include: {
                  user: {
                    select: {
                      id: true,
                      email: true,
                      name: true,
                      image: true,
                      role: true,
                      status: true,
                      tokenVersion: true,
                    },
                  },
                },
              });
              if (linkedAccount?.user) {
                resolvedId = linkedAccount.user.id;
                resolvedEmail = linkedAccount.user.email;
                resolvedName = linkedAccount.user.name;
                resolvedImage = linkedAccount.user.image;
                resolvedRole = linkedAccount.user.role;
                resolvedStatus = linkedAccount.user.status;
                resolvedTokenVersion = linkedAccount.user.tokenVersion;
              }
            } catch (err) {
              console.warn("[auth] Failed to hydrate OAuth user in jwt callback:", err);
            }
          }

          token.sub = resolvedId ?? token.sub;
          token.id = resolvedId;
          token.email = resolvedEmail;
          if (resolvedName) {
            token.name = resolvedName;
          }
          if (resolvedImage) {
            token.picture = resolvedImage;
          }
          token.role = resolvedRole ?? "USER";
          token.status = resolvedStatus ?? "ACTIVE";
          token.tokenVersion = resolvedTokenVersion ?? 0;
          token.lastVerifiedAt = Date.now();
          token.revoked = false;
          return token;
        }

        if (token.revoked) {
          return token;
        }

        // Periodically re-verify user role, status, and tokenVersion against DB
        // so suspended, demoted, or password-reset sessions cannot persist.
        const userId =
          typeof token.id === "string" && token.id
            ? token.id
            : typeof token.sub === "string" && token.sub
            ? token.sub
            : null;
        if (userId && !token.id) {
          token.id = userId;
        }
        const lastVerified =
          typeof token.lastVerifiedAt === "number" ? token.lastVerifiedAt : 0;

        if (userId && Date.now() - lastVerified >= DB_SESSION_REVALIDATE_MS) {
          try {
            const dbUser = await prisma.user.findUnique({
              where: { id: userId },
              select: {
                id: true,
                email: true,
                name: true,
                image: true,
                role: true,
                status: true,
                tokenVersion: true,
              },
            });

            if (!dbUser || dbUser.status !== "ACTIVE") {
              token.revoked = true;
              token.status = "SUSPENDED";
              token.role = "USER";
              return token;
            }

            if (
              typeof token.tokenVersion === "number" &&
              dbUser.tokenVersion !== token.tokenVersion
            ) {
              // Password was reset or role/security version rotated: revoke stale JWT
              // without mislabeling the user account as SUSPENDED.
              token.revoked = true;
              token.status = dbUser.status;
              token.role = "USER";
              return token;
            }

            token.id = dbUser.id;
            token.email = dbUser.email ?? token.email;
            if (dbUser.name) {
              token.name = dbUser.name;
            }
            if (dbUser.image) {
              token.picture = dbUser.image;
            }
            token.role = dbUser.role;
            token.status = dbUser.status;
            token.tokenVersion = dbUser.tokenVersion;
            token.lastVerifiedAt = Date.now();
          } catch (err) {
            console.warn("[auth] DB session revalidation skipped due to error:", err);
          }
        }

        return token;
      },
    },
    providers: buildProviders(),
  };
}

export const { handlers, auth, signIn, signOut } = NextAuth(
  buildRuntimeAuthConfig
);
