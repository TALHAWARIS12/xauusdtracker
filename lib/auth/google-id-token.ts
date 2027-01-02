import crypto from "crypto";
import { getGoogleOAuthConfig } from "@/lib/auth/oauth-config";

const GOOGLE_JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs";
const ALLOWED_GOOGLE_ISSUERS = new Set([
  "https://accounts.google.com",
  "accounts.google.com",
]);
const CLOCK_SKEW_SECONDS = 60;
const DEFAULT_JWKS_TTL_MS = 60 * 60 * 1000; // 1 hour
const MAX_JWKS_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const JWKS_FETCH_TIMEOUT_MS = 8_000;

type GoogleJwk = crypto.JsonWebKeyInput["key"] & {
  kid?: string;
  alg?: string;
  use?: string;
};

interface GoogleJwksResponse {
  keys?: GoogleJwk[];
}

export interface VerifiedGoogleIdToken {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
  picture: string | null;
  aud: string;
  azp: string | null;
  exp: number;
}

export class GoogleIdTokenError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 401, code = "INVALID_ID_TOKEN") {
    super(message);
    this.name = "GoogleIdTokenError";
    this.status = status;
    this.code = code;
  }
}

let cachedJwks: {
  keys: Map<string, GoogleJwk>;
  expiresAtMs: number;
} | null = null;

export function resetGoogleJwksCache() {
  cachedJwks = null;
}

/**
 * Returns all allowed Google OAuth client IDs (audiences) for verifying mobile ID tokens.
 * - Includes the website's Google Web Client ID (`AUTH_GOOGLE_ID` / `GOOGLE_CLIENT_ID`),
 *   which Android/iOS native Google Sign-In uses as `serverClientId` (`aud`).
 * - Optionally accepts extra comma-separated IDs via `GOOGLE_MOBILE_CLIENT_IDS`,
 *   `AUTH_GOOGLE_ANDROID_ID`, or `AUTH_GOOGLE_IOS_ID`.
 */
export function getAllowedGoogleAudiences(
  env: NodeJS.ProcessEnv = process.env
): string[] {
  const audiences = new Set<string>();

  const webConfig = getGoogleOAuthConfig(env);
  if (webConfig?.clientId) {
    audiences.add(webConfig.clientId);
  } else {
    const rawWebId = (env.AUTH_GOOGLE_ID || env.GOOGLE_CLIENT_ID || "").trim();
    if (rawWebId && rawWebId.toLowerCase() !== "null") {
      audiences.add(rawWebId);
    }
  }

  const extras = [
    env.GOOGLE_MOBILE_CLIENT_IDS,
    env.AUTH_GOOGLE_ANDROID_ID,
    env.AUTH_GOOGLE_IOS_ID,
  ];
  for (const raw of extras) {
    if (typeof raw !== "string") continue;
    for (const part of raw.split(",")) {
      const cleaned = part.trim();
      if (
        cleaned &&
        cleaned.toLowerCase() !== "null" &&
        cleaned.toLowerCase() !== "undefined"
      ) {
        audiences.add(cleaned);
      }
    }
  }

  return Array.from(audiences);
}

function parseCacheControlMaxAgeMs(headerValue: string | null): number {
  if (!headerValue) return DEFAULT_JWKS_TTL_MS;
  const match = /max-age=(\d+)/i.exec(headerValue);
  if (!match) return DEFAULT_JWKS_TTL_MS;
  const seconds = Number.parseInt(match[1], 10);
  if (!Number.isFinite(seconds) || seconds <= 0) return DEFAULT_JWKS_TTL_MS;
  return Math.min(seconds * 1000, MAX_JWKS_TTL_MS);
}

async function fetchGoogleJwks(
  fetchImpl: typeof fetch = fetch
): Promise<Map<string, GoogleJwk>> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), JWKS_FETCH_TIMEOUT_MS);

  try {
    const res = await fetchImpl(GOOGLE_JWKS_URL, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new GoogleIdTokenError(
        "Unable to fetch Google signing certificates.",
        502,
        "GOOGLE_JWKS_UNAVAILABLE"
      );
    }

    const json = (await res.json()) as GoogleJwksResponse;
    const keys = new Map<string, GoogleJwk>();
    for (const jwk of json.keys ?? []) {
      if (jwk && typeof jwk.kid === "string" && jwk.kid.trim()) {
        keys.set(jwk.kid.trim(), jwk);
      }
    }

    if (keys.size === 0) {
      throw new GoogleIdTokenError(
        "Google signing certificates response was empty.",
        502,
        "GOOGLE_JWKS_EMPTY"
      );
    }

    const ttlMs = parseCacheControlMaxAgeMs(res.headers.get("cache-control"));
    cachedJwks = {
      keys,
      expiresAtMs: Date.now() + ttlMs,
    };
    return keys;
  } catch (err) {
    if (err instanceof GoogleIdTokenError) throw err;
    throw new GoogleIdTokenError(
      "Unable to reach Google authentication servers.",
      502,
      "GOOGLE_JWKS_UNAVAILABLE"
    );
  } finally {
    clearTimeout(timeout);
  }
}

async function getGoogleJwkByKid(
  kid: string,
  fetchImpl: typeof fetch = fetch
): Promise<GoogleJwk | null> {
  if (cachedJwks && cachedJwks.expiresAtMs > Date.now()) {
    const cached = cachedJwks.keys.get(kid);
    if (cached) return cached;
  }

  // Force refresh once on cache miss (handles Google key rotation cleanly)
  const freshKeys = await fetchGoogleJwks(fetchImpl);
  return freshKeys.get(kid) ?? null;
}

function decodeBase64UrlJson<T>(segment: string): T {
  try {
    const raw = Buffer.from(segment, "base64url").toString("utf8");
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      throw new Error("not an object");
    }
    return parsed as T;
  } catch {
    throw new GoogleIdTokenError("Malformed Google ID token.", 401, "MALFORMED_ID_TOKEN");
  }
}

export interface VerifyGoogleIdTokenOptions {
  allowedAudiences?: string[];
  nowSeconds?: number;
  fetchImpl?: typeof fetch;
}

/**
 * Cryptographically verifies a Google OIDC ID token (RS256) against Google's official JWKS
 * and validates `iss`, `aud`, `exp`, `nbf`, `sub`, `email`, and `email_verified`.
 *
 * @see https://developers.google.com/identity/gsi/web/guides/verify-google-id-token
 */
export async function verifyGoogleIdToken(
  idToken: string,
  options?: VerifyGoogleIdTokenOptions
): Promise<VerifiedGoogleIdToken> {
  if (typeof idToken !== "string") {
    throw new GoogleIdTokenError("idToken is required.", 400, "MISSING_ID_TOKEN");
  }
  const trimmed = idToken.trim();
  if (!trimmed || trimmed.length > 8192) {
    throw new GoogleIdTokenError("Invalid idToken.", 400, "INVALID_ID_TOKEN");
  }

  const allowedAudiences =
    options?.allowedAudiences ?? getAllowedGoogleAudiences();
  if (allowedAudiences.length === 0) {
    throw new GoogleIdTokenError(
      "Google Sign-In is not configured on the server.",
      503,
      "GOOGLE_NOT_CONFIGURED"
    );
  }

  const segments = trimmed.split(".");
  if (segments.length !== 3 || segments.some((s) => s.length === 0)) {
    throw new GoogleIdTokenError(
      "Malformed Google ID token.",
      401,
      "MALFORMED_ID_TOKEN"
    );
  }

  const [headerB64, payloadB64, signatureB64] = segments;
  const header = decodeBase64UrlJson<{ alg?: unknown; kid?: unknown }>(headerB64);
  if (header.alg !== "RS256") {
    throw new GoogleIdTokenError(
      "Unsupported Google ID token signing algorithm.",
      401,
      "UNSUPPORTED_ALG"
    );
  }
  if (typeof header.kid !== "string" || !header.kid.trim()) {
    throw new GoogleIdTokenError(
      "Google ID token is missing key identifier.",
      401,
      "MISSING_KID"
    );
  }

  const jwk = await getGoogleJwkByKid(
    header.kid.trim(),
    options?.fetchImpl ?? fetch
  );
  if (!jwk) {
    throw new GoogleIdTokenError(
      "Google ID token was signed by an unrecognized key.",
      401,
      "UNKNOWN_SIGNING_KEY"
    );
  }

  let signatureValid = false;
  try {
    const publicKey = crypto.createPublicKey({ key: jwk, format: "jwk" });
    signatureValid = crypto.verify(
      "sha256",
      Buffer.from(`${headerB64}.${payloadB64}`, "utf8"),
      publicKey,
      Buffer.from(signatureB64, "base64url")
    );
  } catch {
    signatureValid = false;
  }

  if (!signatureValid) {
    throw new GoogleIdTokenError(
      "Google ID token signature verification failed.",
      401,
      "INVALID_SIGNATURE"
    );
  }

  const payload = decodeBase64UrlJson<Record<string, unknown>>(payloadB64);
  const nowSeconds =
    typeof options?.nowSeconds === "number"
      ? options.nowSeconds
      : Math.floor(Date.now() / 1000);

  // Validate issuer
  if (typeof payload.iss !== "string" || !ALLOWED_GOOGLE_ISSUERS.has(payload.iss)) {
    throw new GoogleIdTokenError(
      "Invalid Google ID token issuer.",
      401,
      "INVALID_ISSUER"
    );
  }

  // Validate audience against our OAuth client IDs
  const audClaim = payload.aud;
  const matchedAud =
    typeof audClaim === "string" && allowedAudiences.includes(audClaim)
      ? audClaim
      : Array.isArray(audClaim)
      ? audClaim.find(
          (a): a is string =>
            typeof a === "string" && allowedAudiences.includes(a)
        ) ?? null
      : null;

  if (!matchedAud) {
    throw new GoogleIdTokenError(
      "Google ID token audience does not match this application.",
      401,
      "INVALID_AUDIENCE"
    );
  }

  // Validate expiration and optional nbf
  if (
    typeof payload.exp !== "number" ||
    !Number.isFinite(payload.exp) ||
    payload.exp + CLOCK_SKEW_SECONDS <= nowSeconds
  ) {
    throw new GoogleIdTokenError(
      "Google ID token has expired.",
      401,
      "TOKEN_EXPIRED"
    );
  }

  if (
    typeof payload.nbf === "number" &&
    Number.isFinite(payload.nbf) &&
    payload.nbf - CLOCK_SKEW_SECONDS > nowSeconds
  ) {
    throw new GoogleIdTokenError(
      "Google ID token is not yet valid.",
      401,
      "TOKEN_NOT_YET_VALID"
    );
  }

  // Validate subject and verified email
  const sub = typeof payload.sub === "string" ? payload.sub.trim() : "";
  if (!sub) {
    throw new GoogleIdTokenError(
      "Google ID token is missing user subject.",
      401,
      "MISSING_SUBJECT"
    );
  }

  const email =
    typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  if (!email) {
    throw new GoogleIdTokenError(
      "Google ID token did not include an email address.",
      401,
      "MISSING_EMAIL"
    );
  }

  const emailVerified =
    payload.email_verified === true || payload.email_verified === "true";
  if (!emailVerified) {
    throw new GoogleIdTokenError(
      "Google account email is not verified.",
      403,
      "EMAIL_NOT_VERIFIED"
    );
  }

  return {
    sub,
    email,
    emailVerified,
    name: typeof payload.name === "string" ? payload.name.trim() || null : null,
    picture:
      typeof payload.picture === "string" ? payload.picture.trim() || null : null,
    aud: matchedAud,
    azp: typeof payload.azp === "string" ? payload.azp.trim() || null : null,
    exp: payload.exp,
  };
}
