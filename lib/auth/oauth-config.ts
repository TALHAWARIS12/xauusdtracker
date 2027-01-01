import crypto from "crypto";
import type { NextAuthConfig } from "next-auth";
import type { NextRequest } from "next/server";

export interface OAuthProviderCredentials {
  clientId: string;
  clientSecret: string;
}

export interface AppleClientSecretParams {
  clientId: string;
  teamId: string;
  keyId: string;
  privateKey: string;
  nowSeconds?: number;
  ttlSeconds?: number;
}

export interface ExtractedAppleProfile {
  sub: string;
  email: string | null;
  emailVerified: boolean;
  isPrivateEmail: boolean;
  name: string | null;
}

// Apple enforces a maximum JWT client_secret lifetime of 180 days (15,777,000s).
// We default to 24 hours and rotate automatically 1 hour before expiry.
const DEFAULT_APPLE_SECRET_TTL_SECONDS = 24 * 60 * 60;
const MAX_APPLE_SECRET_TTL_SECONDS = 180 * 24 * 60 * 60 - 60;
const APPLE_SECRET_REFRESH_BUFFER_SECONDS = 60 * 60;

let cachedAppleSecret: {
  cacheKey: string;
  token: string;
  expiresAtSeconds: number;
} | null = null;

const PLACEHOLDER_ENV_VALUES = new Set(["null", "undefined", "none", "nil", "n/a"]);

/**
 * Reads an environment variable and treats blank or literal placeholder values
 * like `"null"` / `"undefined"` as unset so incomplete setups fail gracefully.
 */
function readEnvValue(raw?: string): string {
  if (typeof raw !== "string") return "";
  let cleaned = raw.trim();
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  if (!cleaned || PLACEHOLDER_ENV_VALUES.has(cleaned.toLowerCase())) {
    return "";
  }
  return cleaned;
}

const loggedConfigWarnings = new Set<string>();

function logConfigWarningOnce(key: string, message: string) {
  if (loggedConfigWarnings.has(key)) return;
  loggedConfigWarnings.add(key);
  console.warn(message);
}

/**
 * Returns a non-sensitive diagnostic list of missing environment variables for a provider,
 * safe to log on the server when troubleshooting OAuth setup.
 */
export function diagnoseOAuthProviderConfig(
  provider: "google" | "apple",
  env: NodeJS.ProcessEnv = process.env
): { configured: boolean; missing: string[]; hint?: string } {
  if (provider === "google") {
    const missing: string[] = [];
    if (!(readEnvValue(env.AUTH_GOOGLE_ID) || readEnvValue(env.GOOGLE_CLIENT_ID))) {
      missing.push("AUTH_GOOGLE_ID");
    }
    if (!(readEnvValue(env.AUTH_GOOGLE_SECRET) || readEnvValue(env.GOOGLE_CLIENT_SECRET))) {
      missing.push("AUTH_GOOGLE_SECRET");
    }
    return { configured: missing.length === 0, missing };
  }

  const missing: string[] = [];
  const hasClientId = Boolean(
    readEnvValue(env.AUTH_APPLE_ID) || readEnvValue(env.APPLE_CLIENT_ID)
  );
  if (!hasClientId) missing.push("AUTH_APPLE_ID");

  const hasTeam = Boolean(readEnvValue(env.APPLE_TEAM_ID));
  const hasKey = Boolean(readEnvValue(env.APPLE_KEY_ID));
  const hasPrivateKey = Boolean(readEnvValue(env.APPLE_PRIVATE_KEY));
  const hasStaticSecret = Boolean(
    readEnvValue(env.AUTH_APPLE_SECRET) || readEnvValue(env.APPLE_CLIENT_SECRET)
  );

  if (!hasStaticSecret && !(hasTeam && hasKey && hasPrivateKey)) {
    if (hasTeam || hasKey || hasPrivateKey) {
      if (!hasTeam) missing.push("APPLE_TEAM_ID");
      if (!hasKey) missing.push("APPLE_KEY_ID");
      if (!hasPrivateKey) missing.push("APPLE_PRIVATE_KEY");
    } else {
      missing.push("APPLE_TEAM_ID + APPLE_KEY_ID + APPLE_PRIVATE_KEY (or AUTH_APPLE_SECRET)");
    }
  }

  if (missing.length === 0 && hasTeam && hasKey && hasPrivateKey) {
    // Validate that the private key actually parses cleanly
    if (!getAppleOAuthConfig(env)) {
      return {
        configured: false,
        missing: ["valid APPLE_PRIVATE_KEY (PEM .p8)"],
        hint: "APPLE_PRIVATE_KEY could not be parsed as an ES256 PKCS#8 PEM key.",
      };
    }
  }

  return { configured: missing.length === 0, missing };
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

/**
 * Normalizes a PEM private key stored in environment variables (e.g. Vercel single-line
 * strings with literal `\n` escape sequences or surrounding quotes).
 */
export function normalizePemPrivateKey(raw: string): string {
  let cleaned = raw.trim();
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  return cleaned.replace(/\\r\\n/g, "\n").replace(/\\n/g, "\n").trim();
}

/**
 * Generates an RFC 7515 ES256-signed Apple Sign-In `client_secret` JWT using Node's
 * built-in `crypto` module (zero extra npm dependencies).
 *
 * @see https://developer.apple.com/documentation/accountorganizationaldatasharing/creating-a-client-secret
 */
export function generateAppleClientSecret(params: AppleClientSecretParams): string {
  const clientId = params.clientId.trim();
  const teamId = params.teamId.trim();
  const keyId = params.keyId.trim();
  const pem = normalizePemPrivateKey(params.privateKey);

  if (!clientId || !teamId || !keyId || !pem) {
    throw new Error(
      "Missing required Apple signing parameters (clientId, teamId, keyId, privateKey)."
    );
  }

  const now =
    typeof params.nowSeconds === "number" && Number.isFinite(params.nowSeconds)
      ? Math.floor(params.nowSeconds)
      : Math.floor(Date.now() / 1000);
  const requestedTtl = params.ttlSeconds ?? DEFAULT_APPLE_SECRET_TTL_SECONDS;
  const ttl = Math.max(
    60,
    Math.min(Math.floor(requestedTtl), MAX_APPLE_SECRET_TTL_SECONDS)
  );

  const header = {
    alg: "ES256",
    kid: keyId,
    typ: "JWT",
  };
  const payload = {
    iss: teamId,
    iat: now,
    exp: now + ttl,
    aud: "https://appleid.apple.com",
    sub: clientId,
  };

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  const keyObject = crypto.createPrivateKey({ key: pem, format: "pem" });
  const signature = crypto.sign("sha256", Buffer.from(signingInput, "utf8"), {
    key: keyObject,
    dsaEncoding: "ieee-p1363",
  });

  return `${signingInput}.${base64UrlEncode(signature)}`;
}

export function resetAppleClientSecretCache() {
  cachedAppleSecret = null;
  loggedConfigWarnings.clear();
}

export function getGoogleOAuthConfig(
  env: NodeJS.ProcessEnv = process.env
): OAuthProviderCredentials | null {
  const clientId =
    readEnvValue(env.AUTH_GOOGLE_ID) || readEnvValue(env.GOOGLE_CLIENT_ID);
  const clientSecret =
    readEnvValue(env.AUTH_GOOGLE_SECRET) ||
    readEnvValue(env.GOOGLE_CLIENT_SECRET);
  if (!clientId || !clientSecret) {
    if (clientId || clientSecret) {
      logConfigWarningOnce(
        "google:partial",
        `[auth] Google OAuth partially configured — missing ${
          !clientId ? "AUTH_GOOGLE_ID" : "AUTH_GOOGLE_SECRET"
        }. Google sign-in disabled until both variables are set.`
      );
    }
    return null;
  }
  return { clientId, clientSecret };
}

/**
 * Resolves Apple Sign-In credentials.
 * Supports:
 * 1. Dynamic ES256 JWT generation from `APPLE_TEAM_ID` + `APPLE_KEY_ID` + `APPLE_PRIVATE_KEY`
 *    (recommended: automatically rotates before expiry so Sign in with Apple never expires).
 * 2. Static pre-signed JWT via `AUTH_APPLE_SECRET` (or `APPLE_CLIENT_SECRET`).
 *
 * Never throws: malformed keys log an error and disable only the Apple provider so
 * email/password and Google auth remain 100% operational.
 */
export function getAppleOAuthConfig(
  env: NodeJS.ProcessEnv = process.env
): OAuthProviderCredentials | null {
  const clientId =
    readEnvValue(env.AUTH_APPLE_ID) || readEnvValue(env.APPLE_CLIENT_ID);
  const teamId = readEnvValue(env.APPLE_TEAM_ID);
  const keyId = readEnvValue(env.APPLE_KEY_ID);
  const privateKey = readEnvValue(env.APPLE_PRIVATE_KEY);
  const staticSecret =
    readEnvValue(env.AUTH_APPLE_SECRET) || readEnvValue(env.APPLE_CLIENT_SECRET);

  if (!clientId) {
    if (teamId || keyId || privateKey || staticSecret) {
      logConfigWarningOnce(
        "apple:missing-id",
        "[auth] Apple OAuth partially configured — missing AUTH_APPLE_ID (Services ID). Apple sign-in disabled."
      );
    }
    return null;
  }

  if (teamId && keyId && privateKey) {
    const nowSeconds = Math.floor(Date.now() / 1000);
    const keyHash = crypto
      .createHash("sha256")
      .update(privateKey)
      .digest("hex")
      .slice(0, 16);
    const cacheKey = `${clientId}:${teamId}:${keyId}:${keyHash}`;

    if (
      cachedAppleSecret &&
      cachedAppleSecret.cacheKey === cacheKey &&
      cachedAppleSecret.expiresAtSeconds - nowSeconds >
        APPLE_SECRET_REFRESH_BUFFER_SECONDS
    ) {
      return { clientId, clientSecret: cachedAppleSecret.token };
    }

    try {
      const token = generateAppleClientSecret({
        clientId,
        teamId,
        keyId,
        privateKey,
        nowSeconds,
        ttlSeconds: DEFAULT_APPLE_SECRET_TTL_SECONDS,
      });
      cachedAppleSecret = {
        cacheKey,
        token,
        expiresAtSeconds: nowSeconds + DEFAULT_APPLE_SECRET_TTL_SECONDS,
      };
      return { clientId, clientSecret: token };
    } catch (err) {
      console.error(
        "[auth] Failed to sign dynamic Apple client secret JWT from APPLE_PRIVATE_KEY:",
        err
      );
      // Fall through to static AUTH_APPLE_SECRET if present
    }
  } else if (teamId || keyId || privateKey) {
    const missingParts = [
      !teamId && "APPLE_TEAM_ID",
      !keyId && "APPLE_KEY_ID",
      !privateKey && "APPLE_PRIVATE_KEY",
    ].filter(Boolean);
    logConfigWarningOnce(
      "apple:partial-signing",
      `[auth] Apple OAuth dynamic key config incomplete — missing ${missingParts.join(", ")}.`
    );
  }

  if (!staticSecret) {
    logConfigWarningOnce(
      "apple:missing-secret",
      "[auth] Apple OAuth missing signing credentials (set APPLE_TEAM_ID + APPLE_KEY_ID + APPLE_PRIVATE_KEY, or AUTH_APPLE_SECRET). Apple sign-in disabled."
    );
    return null;
  }

  return { clientId, clientSecret: staticSecret };
}

export function isOAuthProviderConfigured(
  provider: "google" | "apple",
  env: NodeJS.ProcessEnv = process.env
): boolean {
  if (provider === "google") return Boolean(getGoogleOAuthConfig(env));
  if (provider === "apple") return Boolean(getAppleOAuthConfig(env));
  return false;
}

export function getEnabledOAuthProviders(env: NodeJS.ProcessEnv = process.env) {
  return {
    google: isOAuthProviderConfigured("google", env),
    apple: isOAuthProviderConfigured("apple", env),
  };
}

/**
 * Safely parses Apple's OIDC ID-token claims plus the one-time `user` JSON payload
 * sent ONLY on the user's first consent via `response_mode=form_post`.
 *
 * Unlike Auth.js's default Apple `profile()` (which crashes if `user.name` is missing
 * and sets `name = profile.email` on subsequent sign-ins), this function:
 * - Never throws on partial/missing `user` or `user.name` fields
 * - Returns `name: null` on subsequent sign-ins so stored DB names are never overwritten
 * - Handles Apple "Hide My Email" (`@privaterelay.appleid.com`) and string/boolean claims
 */
export function extractAppleProfile(
  rawProfile: Record<string, unknown>
): ExtractedAppleProfile {
  const sub = typeof rawProfile.sub === "string" ? rawProfile.sub.trim() : "";

  let userObj: Record<string, unknown> | null = null;
  if (rawProfile.user && typeof rawProfile.user === "object") {
    userObj = rawProfile.user as Record<string, unknown>;
  } else if (typeof rawProfile.user === "string" && rawProfile.user.trim()) {
    try {
      const parsed = JSON.parse(rawProfile.user);
      if (parsed && typeof parsed === "object") {
        userObj = parsed as Record<string, unknown>;
      }
    } catch {}
  }

  let name: string | null = null;
  if (userObj && userObj.name && typeof userObj.name === "object") {
    const nameObj = userObj.name as Record<string, unknown>;
    const first =
      typeof nameObj.firstName === "string" ? nameObj.firstName.trim() : "";
    const last =
      typeof nameObj.lastName === "string" ? nameObj.lastName.trim() : "";
    const combined = [first, last].filter(Boolean).join(" ").trim();
    if (combined) {
      name = combined.slice(0, 120);
    }
  }

  const rawEmail =
    typeof rawProfile.email === "string" && rawProfile.email.trim()
      ? rawProfile.email
      : typeof userObj?.email === "string" && userObj.email.trim()
      ? userObj.email
      : null;

  const email = rawEmail ? rawEmail.trim().toLowerCase() : null;

  const emailVerified =
    rawProfile.email_verified === true || rawProfile.email_verified === "true";

  const isPrivateEmail =
    rawProfile.is_private_email === true ||
    rawProfile.is_private_email === "true" ||
    Boolean(email && email.endsWith("@privaterelay.appleid.com"));

  return {
    sub,
    email,
    emailVerified,
    isPrivateEmail,
    name,
  };
}

/**
 * Returns NextAuth cookie overrides needed for Apple's `response_mode=form_post`.
 *
 * When Apple redirects back via cross-site `POST /api/auth/callback/apple`, browsers
 * strip `SameSite=Lax` cookies. Setting `SameSite=None; Secure; HttpOnly` on HTTPS
 * for the short-lived OAuth handshake cookies (`state`, `nonce`, `pkceCodeVerifier`,
 * and `callbackUrl`) guarantees the POST callback receives them cleanly while keeping
 * `sessionToken` and `csrfToken` at their stricter `SameSite=Lax` defaults.
 *
 * On plain HTTP (`http://localhost:3000`), returns `undefined` so local Google OAuth
 * works across all browsers (browsers reject `SameSite=None` without `Secure`).
 */
export function getOAuthCookieConfig(
  isSecure: boolean
): NextAuthConfig["cookies"] | undefined {
  if (!isSecure) {
    return undefined;
  }

  return {
    callbackUrl: {
      name: "__Secure-authjs.callback-url",
      options: {
        httpOnly: true,
        sameSite: "none",
        path: "/",
        secure: true,
      },
    },
    state: {
      name: "__Secure-authjs.state",
      options: {
        httpOnly: true,
        sameSite: "none",
        path: "/",
        secure: true,
        maxAge: 60 * 15,
      },
    },
    nonce: {
      name: "__Secure-authjs.nonce",
      options: {
        httpOnly: true,
        sameSite: "none",
        path: "/",
        secure: true,
        maxAge: 60 * 15,
      },
    },
    pkceCodeVerifier: {
      name: "__Secure-authjs.pkce.code_verifier",
      options: {
        httpOnly: true,
        sameSite: "none",
        path: "/",
        secure: true,
        maxAge: 60 * 15,
      },
    },
  };
}

export function detectSecureRequest(
  req?: NextRequest,
  fallbackHeaders?: Headers | null,
  env: NodeJS.ProcessEnv = process.env
): boolean {
  const protoFromReq = req?.headers
    ?.get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  if (protoFromReq === "https") return true;
  if (protoFromReq === "http") return false;

  if (req?.nextUrl?.protocol === "https:") return true;
  if (req?.nextUrl?.protocol === "http:") return false;

  const protoFromHeaders = fallbackHeaders
    ?.get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  if (protoFromHeaders === "https") return true;
  if (protoFromHeaders === "http") return false;

  const authUrl = (env.AUTH_URL || env.NEXTAUTH_URL || "").trim().toLowerCase();
  if (authUrl.startsWith("https://")) return true;
  if (authUrl.startsWith("http://")) return false;

  return env.NODE_ENV === "production";
}
