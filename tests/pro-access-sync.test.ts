import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { authConfig } from "@/auth.config";
import { deriveEffectiveSubscriptionStatus } from "@/lib/admin/users-service";

vi.mock("@/auth", () => ({
  auth: vi.fn(),
}));

const mockDb: any = vi.hoisted(() => ({
  user: {
    findUnique: vi.fn(),
  },
  subscription: {
    findUnique: vi.fn(),
    updateMany: vi.fn(),
  },
  payment: {
    findFirst: vi.fn(),
    findUnique: vi.fn(),
  },
}));

vi.mock("@/lib/prisma", () => ({
  prisma: mockDb,
}));

import { getUserSubscription } from "@/lib/subscription";
import { GET as getSubStatus } from "@/app/api/subscription/status/route";
import { GET as getPaymentStatus } from "@/app/api/payment/status/route";

const ROOT = process.cwd();

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf-8");
}

describe("Pro Access Reliability, Session Sync & Admin Status Parity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("retries once on transient database errors instead of falsely downgrading an active Pro user to Free", async () => {
    const future = new Date(Date.now() + 25 * 24 * 60 * 60 * 1000);
    mockDb.subscription.findUnique
      .mockRejectedValueOnce(new Error("Connection terminated unexpectedly"))
      .mockResolvedValueOnce({
        userId: "pro_u1",
        planId: "monthly",
        status: "ACTIVE",
        currentPeriodEnd: future,
        updatedAt: new Date(),
        plan: { name: "Monthly Pro", billingInterval: "month" },
        user: { status: "ACTIVE" },
      });

    const info = await getUserSubscription("pro_u1");
    expect(info.isSubscribed).toBe(true);
    expect(info.status).toBe("ACTIVE");
    expect(info.planId).toBe("monthly");
    expect(mockDb.subscription.findUnique).toHaveBeenCalledTimes(2);
  });

  it("resolves active Pro subscription by normalized email fallback if userId lookup returns null", async () => {
    const future = new Date(Date.now() + 20 * 24 * 60 * 60 * 1000);
    mockDb.subscription.findUnique.mockResolvedValueOnce(null);
    mockDb.user.findUnique.mockResolvedValueOnce({
      id: "pro_u_canonical",
      status: "ACTIVE",
      subscription: {
        userId: "pro_u_canonical",
        planId: "yearly",
        status: "ACTIVE",
        currentPeriodEnd: future,
        updatedAt: new Date(),
        plan: { name: "Yearly Pro", billingInterval: "year" },
      },
    });

    const info = await getUserSubscription("stale_id", {
      email: "  Trader@Example.com ",
    });

    expect(info.isSubscribed).toBe(true);
    expect(info.status).toBe("ACTIVE");
    expect(info.planId).toBe("yearly");
    expect(mockDb.user.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { email: "trader@example.com" },
      })
    );
  });

  it("returns HTTP 500 with no-store & Vary: Cookie from /api/subscription/status on persistent DB failure so client preserves Pro state", async () => {
    const { auth } = await import("@/auth");
    vi.mocked(auth).mockResolvedValueOnce({
      user: { id: "pro_u2", email: "pro@example.com", role: "USER" },
    } as any);

    mockDb.subscription.findUnique
      .mockRejectedValueOnce(new Error("DB offline"))
      .mockRejectedValueOnce(new Error("DB offline"));

    const res = await getSubStatus();
    expect(res.status).toBe(500);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(res.headers.get("vary")).toContain("Cookie");
  });

  it("reports sessionMatchesPayer=false and masked email hint on /api/payment/status when payer is signed out or on a different account", async () => {
    const { auth } = await import("@/auth");
    vi.mocked(auth).mockResolvedValueOnce({
      user: { id: "other_user", email: "wrong@example.com" },
    } as any);

    mockDb.payment.findFirst.mockResolvedValueOnce({
      id: "ord_paid_1",
      userId: "payer_user",
      status: "COMPLETED",
      provider: "NOWPAYMENTS",
      amount: 48,
      currency: "USD",
      createdAt: new Date("2026-12-24T10:00:00Z"),
      confirmedAt: new Date("2026-12-24T10:05:00Z"),
      user: {
        id: "payer_user",
        email: "paidtrader@gmail.com",
        subscription: {
          status: "ACTIVE",
          currentPeriodEnd: new Date(Date.now() + 25 * 86400 * 1000),
        },
      },
    });

    const req = new NextRequest(
      "http://localhost:3000/api/payment/status?order_id=ord_paid_1"
    );
    const res = await getPaymentStatus(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");

    const data = await res.json();
    expect(data.isSubscribed).toBe(true);
    expect(data.sessionAuthenticated).toBe(true);
    expect(data.sessionMatchesPayer).toBe(false);
    expect(data.sessionEmail).toBe("wrong@example.com");
    expect(data.payerEmailHint).toBe("pa***@gmail.com");
  });

  it("falls back to token.sub in NextAuth session callback when token.id is absent", async () => {
    const sessionCallback = authConfig.callbacks?.session;
    expect(sessionCallback).toBeDefined();

    const result = await sessionCallback!({
      session: { user: { email: "legacy@example.com" }, expires: "" } as any,
      token: { sub: "legacy_sub_123", role: "USER", status: "ACTIVE" } as any,
    } as any);

    expect((result as any).user.id).toBe("legacy_sub_123");
  });

  it("aligns admin deriveEffectiveSubscriptionStatus with live user access for suspended accounts and >30d null-expiry rows", () => {
    const now = new Date("2026-12-25T12:00:00Z");

    expect(
      deriveEffectiveSubscriptionStatus(
        { status: "ACTIVE", currentPeriodEnd: new Date("2027-01-20T00:00:00Z") },
        now,
        "SUSPENDED"
      )
    ).toBe("SUSPENDED");

    expect(
      deriveEffectiveSubscriptionStatus(
        {
          status: "ACTIVE",
          currentPeriodEnd: null,
          updatedAt: new Date("2026-11-15T00:00:00Z"),
        },
        now,
        "ACTIVE"
      )
    ).toBe("EXPIRED");
  });

  it("wires post-login cache bypass, self-password-change session rotation, dashboard Pro sync UX, and account/checkout hydrators", () => {
    const hookSrc = readProjectFile("hooks/useClientSubscription.ts");
    expect(hookSrc).toContain("hasLoggedInCookie() && !storeState.authenticated");
    expect(hookSrc).toContain("clearClientSubscriptionCache");

    const dashSrc = readProjectFile("components/dashboard/DashboardClient.tsx");
    expect(dashSrc).toContain("dashboard-signin-pro-btn");
    expect(dashSrc).toContain("dashboard-sync-access-btn");
    expect(dashSrc).toContain("subscribeClientSubscription");

    const paymentSrc = readProjectFile("components/payment/PaymentStatusClient.tsx");
    expect(paymentSrc).toContain("payment-session-mismatch-alert");
    expect(paymentSrc).toContain("refreshClientSubscription({ force: true })");

    const authActionsSrc = readProjectFile("actions/auth-actions.ts");
    expect(authActionsSrc).toContain('await signIn("credentials"');
    expect(authActionsSrc).toContain("Failed to rotate session after password change");

    expect(readProjectFile("app/account/page.tsx")).toContain("ClientSubscriptionSync");
    expect(readProjectFile("app/checkout/page.tsx")).toContain("ClientSubscriptionSync");
  });
});
