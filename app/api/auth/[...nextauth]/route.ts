import type { NextRequest } from "next/server";
import { handlers } from "@/auth";
import {
  diagnoseOAuthProviderConfig,
  isOAuthProviderConfigured,
} from "@/lib/auth/oauth-config";

type OAuthProviderId = "google" | "apple";

const CANCEL_ERROR_CODES = new Set([
  "access_denied",
  "user_cancelled_authorize",
  "user_cancelled",
  "popup_closed_by_user",
  "consent_required",
]);

function extractOAuthRouteInfo(
  pathname: string
): { action: "signin" | "callback"; provider: OAuthProviderId } | null {
  const clean = pathname.replace(/\/+$/, "");
  const match = clean.match(/^\/api\/auth\/(signin|callback)\/(google|apple)$/);
  if (!match) return null;
  return {
    action: match[1] as "signin" | "callback",
    provider: match[2] as OAuthProviderId,
  };
}

/**
 * Builds a relative HTTP 303 See Other redirect back to /login so cross-site POST
 * callbacks (such as Apple's form_post) cleanly switch to GET /login instead of 405.
 */
function buildLoginErrorRedirect(
  errorCode: string,
  provider?: OAuthProviderId
): Response {
  const params = new URLSearchParams({ error: errorCode });
  if (provider) {
    params.set("provider", provider);
  }
  return new Response(null, {
    status: 303,
    headers: {
      Location: `/login?${params.toString()}`,
      "Cache-Control": "no-store",
    },
  });
}

function hasIssuedSessionCookie(setCookies: string[]): boolean {
  return setCookies.some((cookieStr) => {
    const firstPair = cookieStr.split(";")[0]?.trim() ?? "";
    const eqIdx = firstPair.indexOf("=");
    if (eqIdx === -1) return false;
    const name = firstPair.slice(0, eqIdx);
    const value = firstPair.slice(eqIdx + 1);
    const isSessionCookie =
      name === "authjs.session-token" ||
      name === "__Secure-authjs.session-token" ||
      name.startsWith("authjs.session-token.") ||
      name.startsWith("__Secure-authjs.session-token.");
    if (!isSessionCookie || value.length === 0) return false;
    const lower = cookieStr.toLowerCase();
    return (
      !lower.includes("max-age=0") &&
      !lower.includes("expires=thu, 01 jan 1970")
    );
  });
}

function appendCookiesToResponse(
  res: Response,
  extraCookies: string[]
): Response {
  const headers = new Headers(res.headers);
  for (const cookie of extraCookies) {
    headers.append("Set-Cookie", cookie);
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

/**
 * Inspects provider-returned OAuth error parameters (Google query params or Apple
 * form_post body) without consuming the original request stream on the happy path.
 */
async function checkProviderReturnedError(
  req: NextRequest,
  provider: OAuthProviderId
): Promise<{ error: string; description?: string | null } | null> {
  // Google (and GET callbacks) deliver errors in the query string
  const queryError = req.nextUrl.searchParams.get("error")?.trim();
  if (queryError) {
    return {
      error: queryError,
      description: req.nextUrl.searchParams.get("error_description"),
    };
  }

  // Apple uses response_mode=form_post (application/x-www-form-urlencoded POST body)
  if (provider === "apple" && req.method.toUpperCase() === "POST") {
    try {
      const cloned = req.clone();
      const contentType = cloned.headers.get("content-type")?.toLowerCase() ?? "";
      if (contentType.includes("application/x-www-form-urlencoded")) {
        const rawBody = await cloned.text();
        const params = new URLSearchParams(rawBody);
        const bodyError = params.get("error")?.trim();
        if (bodyError) {
          return {
            error: bodyError,
            description: params.get("error_description"),
          };
        }
      } else if (contentType.includes("multipart/form-data")) {
        const form = await cloned.formData();
        const bodyError = form.get("error");
        if (typeof bodyError === "string" && bodyError.trim()) {
          const desc = form.get("error_description");
          return {
            error: bodyError.trim(),
            description: typeof desc === "string" ? desc : null,
          };
        }
      }
    } catch {
      // Fall through to NextAuth handler if body cannot be inspected
    }
  }

  return null;
}

async function handleWithAuthSync(
  handler: (req: NextRequest) => Promise<Response>,
  req: NextRequest
): Promise<Response> {
  const pathname = req.nextUrl.pathname.replace(/\/+$/, "");
  const oauthRoute = extractOAuthRouteInfo(pathname);

  // 1. Fail gracefully if an OAuth route is hit while that provider's env vars are missing
  if (oauthRoute && !isOAuthProviderConfigured(oauthRoute.provider)) {
    const diag = diagnoseOAuthProviderConfig(oauthRoute.provider);
    console.warn(
      `[auth] Blocked ${req.method} ${pathname} — ${oauthRoute.provider} OAuth is not configured. Missing: ${diag.missing.join(", ")}`
    );
    return buildLoginErrorRedirect("ProviderUnavailable", oauthRoute.provider);
  }

  // 2. Gracefully handle user cancellations and provider-returned OAuth errors
  if (oauthRoute?.action === "callback") {
    const providerErr = await checkProviderReturnedError(req, oauthRoute.provider);
    if (providerErr) {
      const normalizedErr = providerErr.error.toLowerCase();
      if (CANCEL_ERROR_CODES.has(normalizedErr)) {
        return buildLoginErrorRedirect("OAuthCanceled", oauthRoute.provider);
      }
      console.warn(
        `[auth] ${oauthRoute.provider} OAuth provider returned error "${providerErr.error}"${
          providerErr.description ? `: ${providerErr.description}` : ""
        }`
      );
      return buildLoginErrorRedirect("OAuthProviderError", oauthRoute.provider);
    }
  }

  // 3. Execute NextAuth handler with defensive error fallback for OAuth routes
  let res: Response;
  try {
    res = await handler(req);
  } catch (err) {
    if (oauthRoute) {
      console.error(
        `[auth] Unhandled error on ${oauthRoute.provider} OAuth ${oauthRoute.action}:`,
        err
      );
      return buildLoginErrorRedirect("OAuthCallbackError", oauthRoute.provider);
    }
    throw err;
  }

  // 4. Never expose raw 5xx JSON error pages to users returning from an OAuth callback
  if (oauthRoute && res.status >= 500) {
    console.error(
      `[auth] NextAuth returned HTTP ${res.status} on ${oauthRoute.provider} OAuth ${oauthRoute.action}`
    );
    return buildLoginErrorRedirect("OAuthCallbackError", oauthRoute.provider);
  }

  // 5. On successful OAuth callback, sync client login hint cookie & clear temp cookies
  if (oauthRoute?.action === "callback") {
    const setCookies =
      typeof res.headers.getSetCookie === "function"
        ? res.headers.getSetCookie()
        : [];

    if (hasIssuedSessionCookie(setCookies)) {
      const isSecure =
        req.nextUrl.protocol === "https:" ||
        req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() === "https";
      const clearOAuthAttrs = isSecure
        ? "Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None"
        : "Path=/; Max-Age=0; HttpOnly; SameSite=Lax";

      return appendCookiesToResponse(res, [
        "xauusd_logged_in=1; Path=/; Max-Age=2592000; SameSite=Lax",
        `xauusd_oauth_ref=; ${clearOAuthAttrs}`,
        `xauusd_oauth_tz=; ${clearOAuthAttrs}`,
        "sandbox_pro=; Path=/; Max-Age=0; SameSite=Lax",
        "pro_access=; Path=/; Max-Age=0; SameSite=Lax",
      ]);
    }
  }

  if (pathname === "/api/auth/signout") {
    return appendCookiesToResponse(res, [
      "xauusd_logged_in=; Path=/; Max-Age=0; SameSite=Lax",
    ]);
  }

  return res;
}

export async function GET(req: NextRequest) {
  return handleWithAuthSync(handlers.GET, req);
}

export async function POST(req: NextRequest) {
  return handleWithAuthSync(handlers.POST, req);
}
