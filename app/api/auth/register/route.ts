import { NextRequest, NextResponse } from "next/server";
import { registerUserCore } from "@/lib/auth/register-user";
import {
  checkRateLimit,
  extractClientIp,
  RATE_LIMIT_PRESETS,
} from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
  Pragma: "no-cache",
} as const;

/**
 * JSON registration endpoint for the native mobile app (reuses the exact same
 * validation, duplicate/OAuth checks, bcrypt hashing, INACTIVE subscription creation,
 * referral handling, and geo logging as the website `registerUser` server action).
 *
 * Does NOT set a session cookie; the client calls standard credentials login after 201.
 */
export async function POST(req: NextRequest) {
  const ip = extractClientIp(req.headers);
  const ipLimit = checkRateLimit(
    `auth:register-ip:${ip}`,
    RATE_LIMIT_PRESETS.AUTH_LOGIN
  );
  if (!ipLimit.allowed) {
    return NextResponse.json(
      {
        ok: false,
        code: "RATE_LIMITED",
        error: `Too many sign-up attempts. Please wait ${ipLimit.retryAfterSeconds} seconds and try again.`,
      },
      {
        status: 429,
        headers: {
          ...NO_STORE_HEADERS,
          "Retry-After": String(ipLimit.retryAfterSeconds),
        },
      }
    );
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION",
          error: "Expected a JSON object body.",
          fieldErrors: {},
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      {
        ok: false,
        code: "VALIDATION",
        error: "Malformed JSON request body.",
        fieldErrors: {},
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const result = await registerUserCore(
    {
      email: body.email,
      password: body.password,
      confirmPassword: body.confirmPassword,
      referralCode: body.referralCode,
      timezone: body.timezone,
    },
    { requestHeaders: req.headers }
  );

  if (!result.ok) {
    if (result.code === "VALIDATION") {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION",
          error: result.error,
          fieldErrors: result.fieldErrors,
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      {
        ok: false,
        code: result.code,
        error: result.error,
      },
      { status: result.status, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    { ok: true },
    { status: 201, headers: NO_STORE_HEADERS }
  );
}
