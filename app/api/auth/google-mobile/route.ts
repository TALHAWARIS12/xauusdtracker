import { NextRequest, NextResponse } from "next/server";
import { encode } from "next-auth/jwt";
import { authConfig } from "@/auth.config";
import { detectSecureRequest } from "@/lib/auth/oauth-config";
import {
  GoogleIdTokenError,
  verifyGoogleIdToken,
} from "@/lib/auth/google-id-token";
import { resolveOrCreateOAuthUser } from "@/lib/auth/oauth-account";
import {
  checkRateLimit,
  extractClientIp,
} from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60; // Matches authConfig (30 days)
const MOBILE_AUTH_RATE_LIMIT = { limit: 25, windowMs: 15 * 60 * 1000 } as const;

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
  Pragma: "no-cache",
} as const;

function resolveSessionSecret(): string | null {
  const configured = authConfig.secret;
  if (typeof configured === "string" && configured.trim()) {
    return configured.trim();
  }
  if (Array.isArray(configured)) {
    const first = configured.find((s) => typeof s === "string" && s.trim());
    if (first) return first.trim();
  }
  const fromEnv = (
    process.env.AUTH_SECRET ||
    process.env.NEXTAUTH_SECRET ||
    ""
  ).trim();
  return fromEnv || null;
}

/**
 * Native Android / mobile Google Sign-In endpoint.
 *
 * Body: `{ idToken: string, referralCode?: string, timezone?: string }`
 *
 * 1. Cryptographically verifies the Google OIDC ID token (RS256 against Google JWKS,
 *    checking `iss`, `aud` against our OAuth client IDs, `exp`, and `email_verified`).
 * 2. Resolves, safely links, or creates the user via `resolveOrCreateOAuthUser`.
 * 3. Issues the exact same NextAuth v5 encrypted JWT session cookie as email & web OAuth
 *    login so `/api/subscription/status`, `/api/play/verify`, `/account`, and `/dashboard`
 *    authenticate seamlessly.
 */
export async function POST(req: NextRequest) {
  const ip = extractClientIp(req.headers);
  const rl = checkRateLimit(`auth:google-mobile:${ip}`, MOBILE_AUTH_RATE_LIMIT);
  if (!rl.allowed) {
    return NextResponse.json(
      {
        ok: false,
        code: "RATE_LIMIT_EXCEEDED",
        error: `Too many sign-in attempts. Please wait ${rl.retryAfterSeconds} seconds and try again.`,
      },
      {
        status: 429,
        headers: {
          ...NO_STORE_HEADERS,
          "Retry-After": String(rl.retryAfterSeconds),
        },
      }
    );
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json(
        { ok: false, code: "INVALID_JSON", error: "Expected a JSON object body." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { ok: false, code: "INVALID_JSON", error: "Malformed JSON request body." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const idToken = typeof body.idToken === "string" ? body.idToken.trim() : "";
  if (!idToken) {
    return NextResponse.json(
      { ok: false, code: "MISSING_ID_TOKEN", error: "idToken is required." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const referralCode =
    typeof body.referralCode === "string" && body.referralCode.trim()
      ? body.referralCode.trim().slice(0, 64)
      : null;
  const timezone =
    typeof body.timezone === "string" && body.timezone.trim()
      ? body.timezone.trim().slice(0, 100)
      : null;

  let verified;
  try {
    verified = await verifyGoogleIdToken(idToken);
  } catch (err) {
    if (err instanceof GoogleIdTokenError) {
      if (err.status >= 500) {
        console.error("[auth/google-mobile] Token verification infrastructure error:", err);
      }
      return NextResponse.json(
        { ok: false, code: err.code, error: err.message },
        { status: err.status, headers: NO_STORE_HEADERS }
      );
    }
    console.error("[auth/google-mobile] Unexpected token verification error:", err);
    return NextResponse.json(
      {
        ok: false,
        code: "VERIFICATION_FAILED",
        error: "Unable to verify Google ID token.",
      },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  const resolved = await resolveOrCreateOAuthUser({
    provider: "google",
    providerAccountId: verified.sub,
    email: verified.email,
    emailVerified: verified.emailVerified,
    name: verified.name,
    image: verified.picture,
    tokens: {
      type: "oidc",
      id_token: idToken,
    },
    referralCode,
    timezone,
    requestHeaders: req.headers,
  });

  if (!resolved.ok) {
    const statusMap = {
      SUSPENDED: 403,
      EMAIL_NOT_VERIFIED: 403,
      EMAIL_REQUIRED: 400,
      DB_ERROR: 503,
    } as const;
    const messageMap = {
      SUSPENDED:
        "This account has been suspended. Please contact support for assistance.",
      EMAIL_NOT_VERIFIED: "Google account email is not verified.",
      EMAIL_REQUIRED: "An email address is required to sign in.",
      DB_ERROR: "Unable to complete sign-in right now. Please try again.",
    } as const;

    return NextResponse.json(
      {
        ok: false,
        code: resolved.code,
        error: messageMap[resolved.code],
      },
      { status: statusMap[resolved.code], headers: NO_STORE_HEADERS }
    );
  }

  const secret = resolveSessionSecret();
  if (!secret) {
    console.error("[auth/google-mobile] AUTH_SECRET is not configured.");
    return NextResponse.json(
      {
        ok: false,
        code: "SERVER_MISCONFIGURED",
        error: "Authentication service is temporarily unavailable.",
      },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const isSecure = detectSecureRequest(req);
  const sessionCookieName = isSecure
    ? "__Secure-authjs.session-token"
    : "authjs.session-token";

  const { user } = resolved;
  const encodedJwt = await encode({
    secret,
    salt: sessionCookieName,
    maxAge: SESSION_MAX_AGE_SECONDS,
    token: {
      sub: user.id,
      id: user.id,
      email: user.email,
      ...(user.name ? { name: user.name } : {}),
      ...(user.image ? { picture: user.image } : {}),
      role: user.role,
      status: user.status,
      tokenVersion: user.tokenVersion,
      lastVerifiedAt: Date.now(),
      revoked: false,
    },
  });

  const res = NextResponse.json(
    {
      ok: true,
      isNewUser: resolved.isNewUser,
      linkedExistingUser: resolved.linkedExistingUser,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        image: user.image,
        role: user.role,
        status: user.status,
      },
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );

  // Set exact NextAuth v5 session cookie
  res.cookies.set(sessionCookieName, encodedJwt, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: isSecure,
    maxAge: SESSION_MAX_AGE_SECONDS,
  });

  // Keep client-side indicator cookie synced (matches credentials & web OAuth)
  res.cookies.set("xauusd_logged_in", "1", {
    httpOnly: false,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });

  res.cookies.delete("sandbox_pro");
  res.cookies.delete("pro_access");

  return res;
}
