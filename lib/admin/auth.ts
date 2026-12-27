import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { withDbRetry } from "@/lib/db-retry";
import {
  checkRateLimit,
  extractClientIp,
  RATE_LIMIT_PRESETS,
  RateLimitConfig,
  rateLimitHeaders,
} from "@/lib/security/rate-limit";

export type AdminPermission =
  | "dashboard:read"
  | "users:read"
  | "users:write"
  | "users:role"
  | "users:delete"
  | "subscriptions:read"
  | "subscriptions:write"
  | "payments:read"
  | "payments:write"
  | "plans:read"
  | "plans:write"
  | "referrals:read"
  | "referrals:write"
  | "setups:read"
  | "setups:write"
  | "settings:read"
  | "settings:write"
  | "analytics:read"
  | "audit:read"
  | "system:health"
  | "export:read";

const ROLE_PERMISSIONS: Record<"USER" | "ADMIN", ReadonlySet<AdminPermission>> = {
  USER: new Set<AdminPermission>(),
  ADMIN: new Set<AdminPermission>([
    "dashboard:read",
    "users:read",
    "users:write",
    "users:role",
    "users:delete",
    "subscriptions:read",
    "subscriptions:write",
    "payments:read",
    "payments:write",
    "plans:read",
    "plans:write",
    "referrals:read",
    "referrals:write",
    "setups:read",
    "setups:write",
    "settings:read",
    "settings:write",
    "analytics:read",
    "audit:read",
    "system:health",
    "export:read",
  ]),
};

export function hasAdminPermission(
  role: string | undefined | null,
  permission: AdminPermission
): boolean {
  if (role !== "ADMIN") return false;
  return ROLE_PERMISSIONS.ADMIN.has(permission);
}

export class AdminAuthError extends Error {
  status: number;
  code: string;
  headers?: Record<string, string>;

  constructor(
    message: string,
    status: number,
    code: string,
    headers?: Record<string, string>
  ) {
    super(message);
    this.name = "AdminAuthError";
    this.status = status;
    this.code = code;
    this.headers = headers;
  }
}

export interface VerifiedAdminContext {
  admin: {
    id: string;
    email: string;
    role: "ADMIN";
    status: "ACTIVE";
    tokenVersion: number;
  };
  ipAddress: string;
  headers: Record<string, string>;
}

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Verifies Origin header against the target host for browser-originated
 * state-changing requests to defend against cross-site request forgery.
 */
export function verifySameOrigin(req: Request): void {
  if (!MUTATING_METHODS.has(req.method.toUpperCase())) {
    return;
  }

  const origin = req.headers.get("origin");
  if (!origin) {
    // Non-browser / server-to-server requests or same-origin requests without Origin header
    return;
  }

  let originHost: string;
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    throw new AdminAuthError(
      "Forbidden: Malformed Origin header.",
      403,
      "CSRF_ORIGIN_INVALID"
    );
  }

  const allowedHosts = new Set<string>();
  const forwardedHost = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const hostHeader = req.headers.get("host")?.trim();
  if (forwardedHost) allowedHosts.add(forwardedHost.toLowerCase());
  if (hostHeader) allowedHosts.add(hostHeader.toLowerCase());

  try {
    allowedHosts.add(new URL(req.url).host.toLowerCase());
  } catch {}

  const configuredAppUrl = process.env.NEXT_PUBLIC_APP_URL;
  if (configuredAppUrl) {
    try {
      allowedHosts.add(new URL(configuredAppUrl).host.toLowerCase());
    } catch {}
  }

  if (allowedHosts.size > 0 && !allowedHosts.has(originHost)) {
    throw new AdminAuthError(
      "Forbidden: Cross-origin administrative request rejected.",
      403,
      "CSRF_ORIGIN_MISMATCH"
    );
  }
}

export interface RequireAdminOptions {
  permission?: AdminPermission;
  request?: Request;
  rateLimit?: RateLimitConfig | false;
  rateLimitBucket?: string;
}

/**
 * Authoritative server-side RBAC + DB session verification guard.
 * Never trusts client flags or stale JWT claims alone: always checks PostgreSQL
 * to ensure the actor still exists, holds ADMIN role, is ACTIVE, and has a valid tokenVersion.
 */
export async function requireAdmin(
  options: RequireAdminOptions = {}
): Promise<VerifiedAdminContext> {
  const { permission = "dashboard:read", request, rateLimit, rateLimitBucket } =
    options;

  if (request) {
    verifySameOrigin(request);
  }

  const session = await auth();
  const sessionUser = session?.user;

  if (!sessionUser?.id) {
    throw new AdminAuthError(
      "Unauthorized: Administrative authentication is required.",
      401,
      "UNAUTHENTICATED"
    );
  }

  const ipAddress = extractClientIp(request?.headers);

  // Independently verify the actor in the database to prevent stale-JWT privilege escalation
  const dbUser = await withDbRetry(() =>
    prisma.user.findUnique({
      where: { id: sessionUser.id },
      select: {
        id: true,
        email: true,
        role: true,
        status: true,
        tokenVersion: true,
      },
    })
  );

  if (!dbUser) {
    throw new AdminAuthError(
      "Unauthorized: Session account no longer exists.",
      401,
      "SESSION_INVALID"
    );
  }

  // Enforce account suspension / deactivation immediately
  const resolvedStatus = dbUser.status ?? "ACTIVE";
  if (resolvedStatus !== "ACTIVE") {
    throw new AdminAuthError(
      "Forbidden: Your administrative account has been suspended.",
      403,
      "ACCOUNT_SUSPENDED"
    );
  }

  // Enforce role strictly from DB record (not JWT cache)
  if (dbUser.role !== "ADMIN") {
    throw new AdminAuthError(
      "Unauthorized: Root administrative privileges required.",
      403,
      "FORBIDDEN"
    );
  }

  // Enforce session revocation via tokenVersion if present in session & DB
  const sessionTokenVersion = (sessionUser as { tokenVersion?: unknown })
    .tokenVersion;
  if (
    typeof sessionTokenVersion === "number" &&
    typeof dbUser.tokenVersion === "number" &&
    sessionTokenVersion !== dbUser.tokenVersion
  ) {
    throw new AdminAuthError(
      "Unauthorized: Your session has expired or been revoked. Please sign in again.",
      401,
      "SESSION_REVOKED"
    );
  }

  // Check granular module permission
  if (!hasAdminPermission(dbUser.role, permission)) {
    throw new AdminAuthError(
      `Forbidden: Missing required permission '${permission}'.`,
      403,
      "INSUFFICIENT_PERMISSION"
    );
  }

  // Apply per-admin + IP rate limiting when enabled
  let headers: Record<string, string> = {};
  if (rateLimit !== false) {
    const isMutating = request
      ? MUTATING_METHODS.has(request.method.toUpperCase())
      : false;
    const preset =
      rateLimit ??
      (isMutating ? RATE_LIMIT_PRESETS.ADMIN_WRITE : RATE_LIMIT_PRESETS.ADMIN_READ);
    const bucket = rateLimitBucket ?? (isMutating ? "admin:write" : "admin:read");
    const rl = checkRateLimit(`${bucket}:${dbUser.id}:${ipAddress}`, preset);
    headers = rateLimitHeaders(rl);
    if (!rl.allowed) {
      throw new AdminAuthError(
        `Too many administrative requests. Please retry in ${rl.retryAfterSeconds}s.`,
        429,
        "RATE_LIMIT_EXCEEDED",
        headers
      );
    }
  }

  return {
    admin: {
      id: dbUser.id,
      email: dbUser.email,
      role: "ADMIN",
      status: "ACTIVE",
      tokenVersion: dbUser.tokenVersion ?? 0,
    },
    ipAddress,
    headers,
  };
}
