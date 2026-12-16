import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import {
  requireAdmin,
  AdminAuthError,
  verifySameOrigin,
} from "@/lib/admin/auth";
import {
  checkRateLimit,
  resetRateLimitStore,
} from "@/lib/security/rate-limit";
import { getSubscriptionStatus, getUserSubscription } from "@/lib/subscription";

vi.mock("@/auth", () => ({
  auth: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: vi.fn(),
    },
    subscription: {
      findUnique: vi.fn(),
    },
  },
}));

describe("Admin RBAC, Session Revocation, CSRF & Rate-Limit Security", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitStore();
  });

  it("rejects unauthenticated requests with 401 UNAUTHENTICATED", async () => {
    const { auth } = await import("@/auth");
    vi.mocked(auth).mockResolvedValue(null as any);

    await expect(
      requireAdmin({ permission: "users:read" })
    ).rejects.toMatchObject({
      status: 401,
      code: "UNAUTHENTICATED",
    });
  });

  it("prevents stale-JWT privilege escalation when DB role was demoted to USER", async () => {
    const { auth } = await import("@/auth");
    const { prisma } = await import("@/lib/prisma");

    // Stale JWT still claims role=ADMIN, but DB says USER
    vi.mocked(auth).mockResolvedValue({
      user: { id: "demoted_admin", role: "ADMIN", tokenVersion: 0 },
    } as any);
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: "demoted_admin",
      email: "ex-admin@xauusdtracker.com",
      role: "USER",
      status: "ACTIVE",
      tokenVersion: 1,
    } as any);

    await expect(
      requireAdmin({ permission: "users:read" })
    ).rejects.toMatchObject({
      status: 403,
      code: "FORBIDDEN",
    });
  });

  it("rejects suspended admin accounts immediately with 403 ACCOUNT_SUSPENDED", async () => {
    const { auth } = await import("@/auth");
    const { prisma } = await import("@/lib/prisma");

    vi.mocked(auth).mockResolvedValue({
      user: { id: "suspended_admin", role: "ADMIN", tokenVersion: 0 },
    } as any);
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: "suspended_admin",
      email: "suspended@xauusdtracker.com",
      role: "ADMIN",
      status: "SUSPENDED",
      tokenVersion: 1,
    } as any);

    await expect(
      requireAdmin({ permission: "dashboard:read" })
    ).rejects.toMatchObject({
      status: 403,
      code: "ACCOUNT_SUSPENDED",
    });
  });

  it("rejects revoked sessions when JWT tokenVersion mismatches DB tokenVersion", async () => {
    const { auth } = await import("@/auth");
    const { prisma } = await import("@/lib/prisma");

    vi.mocked(auth).mockResolvedValue({
      user: { id: "admin_1", role: "ADMIN", tokenVersion: 1 },
    } as any);
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: "admin_1",
      email: "admin@xauusdtracker.com",
      role: "ADMIN",
      status: "ACTIVE",
      tokenVersion: 2, // password was changed / session revoked
    } as any);

    await expect(
      requireAdmin({ permission: "users:write" })
    ).rejects.toMatchObject({
      status: 401,
      code: "SESSION_REVOKED",
    });
  });

  it("blocks cross-origin state-changing requests (CSRF Origin defense)", () => {
    const evilReq = new NextRequest("https://xauusdtracker.com/api/admin/users", {
      method: "POST",
      headers: {
        host: "xauusdtracker.com",
        origin: "https://attacker.example",
      },
    });

    expect(() => verifySameOrigin(evilReq)).toThrow(AdminAuthError);
    try {
      verifySameOrigin(evilReq);
    } catch (err: any) {
      expect(err.status).toBe(403);
      expect(err.code).toBe("CSRF_ORIGIN_MISMATCH");
    }

    const sameOriginReq = new NextRequest(
      "https://xauusdtracker.com/api/admin/users",
      {
        method: "POST",
        headers: {
          host: "xauusdtracker.com",
          origin: "https://xauusdtracker.com",
        },
      }
    );
    expect(() => verifySameOrigin(sameOriginReq)).not.toThrow();
  });

  it("enforces sliding-window rate limits on sensitive admin endpoints", async () => {
    const { auth } = await import("@/auth");
    const { prisma } = await import("@/lib/prisma");

    vi.mocked(auth).mockResolvedValue({
      user: { id: "admin_rl", role: "ADMIN", tokenVersion: 0 },
    } as any);
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: "admin_rl",
      email: "admin@xauusdtracker.com",
      role: "ADMIN",
      status: "ACTIVE",
      tokenVersion: 0,
    } as any);

    const req = new NextRequest("http://localhost:3000/api/admin/users", {
      method: "GET",
      headers: { "x-forwarded-for": "10.0.0.1" },
    });

    // Limit = 2 within 10s
    const ctx1 = await requireAdmin({
      permission: "users:read",
      request: req,
      rateLimit: { limit: 2, windowMs: 10_000 },
      rateLimitBucket: "test:rl",
    });
    expect(ctx1.headers["X-RateLimit-Remaining"]).toBe("1");

    const ctx2 = await requireAdmin({
      permission: "users:read",
      request: req,
      rateLimit: { limit: 2, windowMs: 10_000 },
      rateLimitBucket: "test:rl",
    });
    expect(ctx2.headers["X-RateLimit-Remaining"]).toBe("0");

    await expect(
      requireAdmin({
        permission: "users:read",
        request: req,
        rateLimit: { limit: 2, windowMs: 10_000 },
        rateLimitBucket: "test:rl",
      })
    ).rejects.toMatchObject({
      status: 429,
      code: "RATE_LIMIT_EXCEEDED",
    });

    // Direct unit check on sliding-window helper
    const r = checkRateLimit("custom-key", { limit: 1, windowMs: 5000 });
    expect(r.allowed).toBe(true);
    const r2 = checkRateLimit("custom-key", { limit: 1, windowMs: 5000 });
    expect(r2.allowed).toBe(false);
    expect(r2.retryAfterSeconds).toBeGreaterThanOrEqual(1);
  });

  it("denies subscription access immediately when user account is SUSPENDED", async () => {
    const { prisma } = await import("@/lib/prisma");
    vi.mocked(prisma.subscription.findUnique).mockResolvedValue({
      planId: "yearly",
      status: "ACTIVE",
      currentPeriodEnd: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000),
      user: { status: "SUSPENDED" },
    } as any);

    const active = await getSubscriptionStatus("suspended_u1");
    expect(active).toBe(false);

    const detail = await getUserSubscription("suspended_u1");
    expect(detail.isSubscribed).toBe(false);
    expect(detail.status).toBe("SUSPENDED");
  });
});
