import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { resetRateLimitStore } from "@/lib/security/rate-limit";
import { normalizePlanToMonthlyUsd } from "@/lib/admin/metrics";
import { deriveEffectiveSubscriptionStatus } from "@/lib/admin/users-service";
import { mapProviderToSubscriptionSource } from "@/lib/payment-activation";
import { escapeCsvCell, serializeToCsv } from "@/lib/admin/export-service";

vi.mock("@/auth", () => ({
  auth: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

vi.mock("@/lib/ensure-plans", () => ({
  ensurePlanExists: vi.fn(async (id?: string) => id || "monthly"),
}));

// Shared recursive transaction-capable Prisma mock (hoisted for vi.mock)
const mockDb: any = vi.hoisted(() => {
  const db: any = {
    user: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      delete: vi.fn(),
    },
    subscription: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      count: vi.fn(),
      upsert: vi.fn(),
      updateMany: vi.fn(),
      groupBy: vi.fn(),
    },
    payment: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      aggregate: vi.fn(),
      update: vi.fn(),
      create: vi.fn(),
      groupBy: vi.fn(),
    },
    plan: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    referralEarning: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      groupBy: vi.fn(),
      update: vi.fn(),
    },
    tradeSetup: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    systemSetting: {
      findMany: vi.fn(),
      createMany: vi.fn(),
      update: vi.fn(),
    },
    adminAuditEvent: {
      findMany: vi.fn(),
      count: vi.fn(),
      groupBy: vi.fn(),
      create: vi.fn(),
    },
    siteVisit: {
      findMany: vi.fn(),
      count: vi.fn(),
      groupBy: vi.fn(),
    },
    userOnboarding: {
      count: vi.fn(),
    },
    $queryRaw: vi.fn(),
  };
  db.$transaction = vi.fn(async (arg: any) => {
    if (typeof arg === "function") {
      return arg(db);
    }
    return Promise.all(arg);
  });
  return db;
});

vi.mock("@/lib/prisma", () => ({
  prisma: mockDb,
}));

import { GET as getUsersRoute, POST as createUserRoute } from "@/app/api/admin/users/route";
import {
  PATCH as patchUserRoute,
  DELETE as deleteUserRoute,
} from "@/app/api/admin/users/[id]/route";
import { POST as resetPasswordRoute } from "@/app/api/admin/users/[id]/reset-password/route";
import { POST as manageSubRoute } from "@/app/api/admin/users/[id]/subscription/route";
import { POST as reconcileSubsRoute } from "@/app/api/admin/subscriptions/reconcile/route";
import { POST as refundPaymentRoute } from "@/app/api/admin/payments/[id]/refund/route";
import {
  GET as getPlansRoute,
  POST as createPlanRoute,
} from "@/app/api/admin/plans/route";
import { DELETE as deletePlanRoute } from "@/app/api/admin/plans/[id]/route";
import { PATCH as patchReferralRoute } from "@/app/api/admin/referrals/[id]/route";
import {
  POST as createSetupRoute,
} from "@/app/api/admin/setups/route";
import { DELETE as deleteSetupRoute } from "@/app/api/admin/setups/[id]/route";
import { PATCH as patchSettingsRoute } from "@/app/api/admin/settings/route";
import { GET as exportRoute } from "@/app/api/admin/export/route";
import { GET as overviewRoute } from "@/app/api/admin/overview/route";
import { GET as healthRoute } from "@/app/api/admin/health/route";
import { GET as auditLogsRoute } from "@/app/api/admin/audit-logs/route";
import { GET as paymentsRoute } from "@/app/api/admin/payments/route";

async function mockActiveAdmin(id = "admin_root") {
  const { auth } = await import("@/auth");
  vi.mocked(auth).mockResolvedValue({
    user: { id, email: "admin@xauusdtracker.com", role: "ADMIN", tokenVersion: 0 },
  } as any);
  mockDb.user.findUnique.mockResolvedValueOnce({
    id,
    email: "admin@xauusdtracker.com",
    role: "ADMIN",
    status: "ACTIVE",
    tokenVersion: 0,
  });
}

describe("Admin Backend API Routes & Domain Integrity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitStore();
  });

  describe("Pure calculation & CSV security utilities", () => {
    it("normalizes plan prices accurately to monthly MRR", () => {
      expect(normalizePlanToMonthlyUsd(48, "month")).toBeCloseTo(48, 2);
      expect(normalizePlanToMonthlyUsd(188, "year")).toBeCloseTo(15.67, 2);
      expect(normalizePlanToMonthlyUsd(10, "week")).toBeCloseTo(43.33, 2);
      expect(normalizePlanToMonthlyUsd(5, "day")).toBeCloseTo(150, 2);
    });

    it("detects expired ACTIVE subscriptions accurately", () => {
      const now = new Date("2026-12-05T12:00:00Z");
      expect(
        deriveEffectiveSubscriptionStatus(
          { status: "ACTIVE", currentPeriodEnd: new Date("2026-12-01T00:00:00Z") },
          now
        )
      ).toBe("EXPIRED");
      expect(
        deriveEffectiveSubscriptionStatus(
          { status: "ACTIVE", currentPeriodEnd: new Date("2027-01-01T00:00:00Z") },
          now
        )
      ).toBe("ACTIVE");
      expect(deriveEffectiveSubscriptionStatus(null, now)).toBe("INACTIVE");
    });

    it("maps payment providers to accurate SubscriptionSource enum values", () => {
      expect(mapProviderToSubscriptionSource("PAYBILL")).toBe("PAYBILL");
      expect(mapProviderToSubscriptionSource("NOWPAYMENTS")).toBe("NOWPAYMENTS");
      expect(mapProviderToSubscriptionSource("INTASEND")).toBe("INTASEND");
      expect(mapProviderToSubscriptionSource("PAYSTACK")).toBe("PAYSTACK");
      expect(mapProviderToSubscriptionSource("MANUAL")).toBe("MANUAL_OVERRIDE");
    });

    it("neutralizes CSV formula injection payloads safely", () => {
      expect(escapeCsvCell("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
      expect(escapeCsvCell("+1+2")).toBe("'+1+2");
      expect(escapeCsvCell("-SUM(A1:A2)")).toBe("'-SUM(A1:A2)");
      expect(escapeCsvCell("@evil")).toBe("'@evil");
      expect(escapeCsvCell('hello, "world"')).toBe('"hello, ""world"""');

      const csv = serializeToCsv(["email", "note"], [
        { email: "a@b.com", note: "=1+1" },
      ]);
      expect(csv).toBe("email,note\r\na@b.com,'=1+1");
    });
  });

  describe("Users Management API (/api/admin/users)", () => {
    it("creates a user with generated strong temp password and records audit log", async () => {
      await mockActiveAdmin();
      mockDb.user.findUnique.mockResolvedValueOnce(null); // email availability check
      mockDb.user.create.mockResolvedValue({
        id: "u_new_1",
        email: "newtrader@example.com",
        role: "USER",
        status: "ACTIVE",
        createdAt: new Date("2026-12-05T10:00:00Z"),
        subscription: { status: "ACTIVE", currentPeriodEnd: new Date("2027-01-04T10:00:00Z") },
      });
      mockDb.adminAuditEvent.create.mockResolvedValue({});

      const req = new NextRequest("http://localhost:3000/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "NewTrader@Example.com",
          role: "USER",
          grantDays: 30,
          reason: "VIP onboarding",
        }),
      });

      const res = await createUserRoute(req);
      expect(res.status).toBe(201);
      const json = await res.json();
      expect(json.ok).toBe(true);
      expect(json.data.email).toBe("newtrader@example.com");
      expect(json.data.temporaryPassword).toBeDefined();
      expect(json.data.temporaryPassword.length).toBeGreaterThanOrEqual(14);
      expect(mockDb.adminAuditEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ action: "ADMIN_CREATE_USER" }),
        })
      );
    });

    it("prevents an admin from demoting or suspending themselves", async () => {
      await mockActiveAdmin("admin_self");
      mockDb.user.findUnique.mockResolvedValueOnce({
        id: "admin_self",
        email: "admin@xauusdtracker.com",
        role: "ADMIN",
        status: "ACTIVE",
        tokenVersion: 0,
      });

      const req = new NextRequest(
        "http://localhost:3000/api/admin/users/admin_self",
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ role: "USER", reason: "Accidental self-demote" }),
        }
      );

      const res = await patchUserRoute(req, {
        params: Promise.resolve({ id: "admin_self" }),
      });
      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.code).toBe("SELF_DEMOTION_FORBIDDEN");
    });

    it("prevents demoting or suspending the last active administrator", async () => {
      await mockActiveAdmin("admin_1");
      mockDb.user.findUnique.mockResolvedValueOnce({
        id: "admin_2",
        email: "lastadmin@xauusdtracker.com",
        role: "ADMIN",
        status: "ACTIVE",
        tokenVersion: 0,
      });
      mockDb.user.count.mockResolvedValueOnce(1);

      const req = new NextRequest("http://localhost:3000/api/admin/users/admin_2", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "SUSPENDED" }),
      });

      const res = await patchUserRoute(req, {
        params: Promise.resolve({ id: "admin_2" }),
      });
      expect(res.status).toBe(409);
      const json = await res.json();
      expect(json.code).toBe("LAST_ADMIN_PROTECTED");
    });

    it("increments tokenVersion on password reset to revoke active sessions", async () => {
      await mockActiveAdmin();
      mockDb.user.findUnique.mockResolvedValueOnce({
        id: "user_target",
        email: "trader@example.com",
      });
      mockDb.user.update.mockResolvedValue({});
      mockDb.adminAuditEvent.create.mockResolvedValue({});

      const req = new NextRequest(
        "http://localhost:3000/api/admin/users/user_target/reset-password",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason: "User locked out" }),
        }
      );

      const res = await resetPasswordRoute(req, {
        params: Promise.resolve({ id: "user_target" }),
      });
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.ok).toBe(true);
      expect(json.data.newPassword.length).toBeGreaterThanOrEqual(14);
      expect(mockDb.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "user_target" },
          data: expect.objectContaining({
            tokenVersion: { increment: 1 },
          }),
        })
      );
    });

    it("refuses to hard-delete a user who has completed payment records", async () => {
      await mockActiveAdmin();
      mockDb.user.findUnique.mockResolvedValueOnce({
        id: "paying_user",
        email: "payer@example.com",
        role: "USER",
        status: "ACTIVE",
        _count: { payments: 2 },
      });

      const req = new NextRequest(
        "http://localhost:3000/api/admin/users/paying_user",
        { method: "DELETE" }
      );
      const res = await deleteUserRoute(req, {
        params: Promise.resolve({ id: "paying_user" }),
      });

      expect(res.status).toBe(409);
      const json = await res.json();
      expect(json.code).toBe("FINANCIAL_RECORDS_PROTECTED");
      expect(mockDb.user.delete).not.toHaveBeenCalled();
    });

    it("returns paginated user directory with metadata", async () => {
      await mockActiveAdmin();
      mockDb.user.count.mockResolvedValueOnce(1);
      mockDb.user.findMany.mockResolvedValueOnce([
        {
          id: "u1",
          email: "member@example.com",
          role: "USER",
          status: "ACTIVE",
          lastLoginAt: null,
          suspendedAt: null,
          suspendedReason: null,
          referralCode: null,
          referredByCode: null,
          createdAt: new Date("2026-11-01T00:00:00Z"),
          updatedAt: new Date("2026-11-01T00:00:00Z"),
          subscription: null,
          payments: [],
          _count: { payments: 0, referrals: 0 },
        },
      ]);
      mockDb.siteVisit.findMany.mockResolvedValueOnce([]);

      const req = new NextRequest(
        "http://localhost:3000/api/admin/users?page=1&pageSize=10&search=member"
      );
      const res = await getUsersRoute(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.ok).toBe(true);
      expect(json.data).toHaveLength(1);
      expect(json.meta.pagination.total).toBe(1);
    });
  });

  describe("Subscription Extension & Expiration Reconciliation", () => {
    it("extends an active unexpired subscription from existing currentPeriodEnd instead of overwriting it", async () => {
      await mockActiveAdmin();
      const existingEnd = new Date(Date.now() + 200 * 24 * 60 * 60 * 1000);
      mockDb.user.findUnique.mockResolvedValueOnce({
        id: "yearly_user",
        email: "yearly@example.com",
        subscription: {
          id: "sub_1",
          planId: "yearly",
          status: "ACTIVE",
          source: "NOWPAYMENTS",
          currentPeriodEnd: existingEnd,
        },
      });
      mockDb.subscription.upsert.mockImplementation(async ({ update }: any) => ({
        id: "sub_1",
        userId: "yearly_user",
        planId: update.planId,
        status: update.status,
        source: update.source,
        currentPeriodEnd: update.currentPeriodEnd,
      }));
      mockDb.adminAuditEvent.create.mockResolvedValue({});

      const req = new NextRequest(
        "http://localhost:3000/api/admin/users/yearly_user/subscription",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "EXTEND",
            durationDays: 30,
            reason: "Loyalty bonus +30 days",
          }),
        }
      );

      const res = await manageSubRoute(req, {
        params: Promise.resolve({ id: "yearly_user" }),
      });
      expect(res.status).toBe(200);
      const json = await res.json();
      const newEnd = new Date(json.data.subscription.currentPeriodEnd);
      const diffDays = Math.round(
        (newEnd.getTime() - existingEnd.getTime()) / (24 * 60 * 60 * 1000)
      );
      // Must be ~230 days from now (+30 days beyond existingEnd), NOT shrunk to 30 days!
      expect(diffDays).toBe(30);
    });

    it("reconciles overdue ACTIVE subscriptions to INACTIVE with audit event", async () => {
      await mockActiveAdmin();
      mockDb.subscription.findMany.mockResolvedValueOnce([
        { id: "sub_exp_1", userId: "u_1" },
        { id: "sub_exp_2", userId: "u_2" },
      ]);
      mockDb.subscription.updateMany.mockResolvedValueOnce({ count: 2 });
      mockDb.adminAuditEvent.create.mockResolvedValueOnce({});

      const req = new NextRequest(
        "http://localhost:3000/api/admin/subscriptions/reconcile",
        { method: "POST" }
      );
      const res = await reconcileSubsRoute(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.data.reconciledCount).toBe(2);
      expect(mockDb.adminAuditEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            action: "RECONCILE_EXPIRED_SUBSCRIPTIONS",
          }),
        })
      );
    });
  });

  describe("Payments Refund, Plans CRUD, Referrals, Setups, Settings & Export", () => {
    it("refunds a completed payment and revokes access atomically", async () => {
      await mockActiveAdmin();
      mockDb.payment.findUnique.mockResolvedValueOnce({
        id: "pay_100",
        userId: "u_100",
        provider: "PAYBILL",
        providerReference: "REF100",
        amount: 48,
        currency: "USD",
        status: "COMPLETED",
        user: { id: "u_100", email: "refund@example.com", subscription: { id: "s1" } },
      });
      mockDb.payment.update.mockResolvedValue({});
      mockDb.subscription.upsert.mockResolvedValue({});
      mockDb.adminAuditEvent.create.mockResolvedValue({});

      const req = new NextRequest(
        "http://localhost:3000/api/admin/payments/pay_100/refund",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            reason: "Duplicate M-Pesa transfer refunded to customer",
            revokeAccess: true,
          }),
        }
      );

      const res = await refundPaymentRoute(req, {
        params: Promise.resolve({ id: "pay_100" }),
      });
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.data.accessRevoked).toBe(true);
      expect(mockDb.payment.update).toHaveBeenCalledWith({
        where: { id: "pay_100" },
        data: { status: "REFUNDED" },
      });
      expect(mockDb.subscription.upsert).toHaveBeenCalled();
    });

    it("lists plans, creates a plan, and blocks deleting a plan with active subscriptions", async () => {
      await mockActiveAdmin();
      mockDb.plan.findMany.mockResolvedValueOnce([
        {
          id: "monthly",
          name: "Monthly Pro",
          priceUsd: 48,
          billingInterval: "month",
          features: ["Live feed"],
          active: true,
          _count: { subscriptions: 15 },
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ]);
      mockDb.subscription.groupBy.mockResolvedValueOnce([
        { planId: "monthly", _count: { id: 12 } },
      ]);

      const listRes = await getPlansRoute(
        new NextRequest("http://localhost:3000/api/admin/plans")
      );
      expect(listRes.status).toBe(200);
      const listJson = await listRes.json();
      expect(listJson.data[0].activeSubscriptions).toBe(12);

      // Create new plan
      await mockActiveAdmin();
      mockDb.plan.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
      mockDb.plan.create.mockResolvedValueOnce({
        id: "quarterly",
        name: "Quarterly Pro",
        priceUsd: 120,
        billingInterval: "month",
        features: ["Quarterly savings"],
        active: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      mockDb.adminAuditEvent.create.mockResolvedValue({});

      const createRes = await createPlanRoute(
        new NextRequest("http://localhost:3000/api/admin/plans", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: "quarterly",
            name: "Quarterly Pro",
            priceUsd: 120,
            billingInterval: "month",
            features: ["Quarterly savings"],
          }),
        })
      );
      expect(createRes.status).toBe(201);

      // Block deleting in-use plan
      await mockActiveAdmin();
      mockDb.plan.findUnique.mockResolvedValueOnce({
        id: "monthly",
        name: "Monthly Pro",
        priceUsd: 48,
        _count: { subscriptions: 15 },
      });
      const delRes = await deletePlanRoute(
        new NextRequest("http://localhost:3000/api/admin/plans/monthly", {
          method: "DELETE",
        }),
        { params: Promise.resolve({ id: "monthly" }) }
      );
      expect(delRes.status).toBe(409);
      const delJson = await delRes.json();
      expect(delJson.code).toBe("PLAN_IN_USE");
    });

    it("marks a GRANTED referral commission as PAID_OUT with audit trail", async () => {
      await mockActiveAdmin();
      mockDb.referralEarning.findUnique.mockResolvedValueOnce({
        id: "ref_1",
        referrerId: "u_ref",
        referredUserId: "u_buyer",
        commissionUsd: 37.6,
        status: "GRANTED",
        grantedAt: new Date(),
        referrer: { id: "u_ref", email: "partner@example.com" },
      });
      mockDb.referralEarning.update.mockResolvedValueOnce({
        id: "ref_1",
        referrerId: "u_ref",
        commissionUsd: 37.6,
        status: "PAID_OUT",
        grantedAt: new Date(),
      });
      mockDb.adminAuditEvent.create.mockResolvedValue({});

      const res = await patchReferralRoute(
        new NextRequest("http://localhost:3000/api/admin/referrals/ref_1", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status: "PAID_OUT",
            reason: "Paid via USDT TRC20 tx #abc",
          }),
        }),
        { params: Promise.resolve({ id: "ref_1" }) }
      );
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.data.status).toBe("PAID_OUT");
      expect(mockDb.adminAuditEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ action: "MARK_REFERRAL_PAID_OUT" }),
        })
      );
    });

    it("publishes a trade setup and deletes a spam community profit post", async () => {
      await mockActiveAdmin();
      mockDb.tradeSetup.create.mockResolvedValueOnce({
        id: "setup_1",
        symbol: "XAUUSD",
        timeframe: "15M",
        direction: "BULLISH",
        entryMin: 2700,
        entryMax: 2705,
        stopLoss: 2690,
        takeProfit: 2730,
        riskReward: 2.5,
        score: 85,
        rationale: "Confluence EMA 20/50 breakout with liquidity sweep below Asian low.",
        status: "ACTIVE",
        createdAt: new Date(),
      });
      mockDb.adminAuditEvent.create.mockResolvedValue({});

      const postRes = await createSetupRoute(
        new NextRequest("http://localhost:3000/api/admin/setups", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            symbol: "XAUUSD",
            timeframe: "15M",
            direction: "BULLISH",
            entryMin: 2700,
            entryMax: 2705,
            stopLoss: 2690,
            takeProfit: 2730,
            riskReward: 2.5,
            score: 85,
            rationale:
              "Confluence EMA 20/50 breakout with liquidity sweep below Asian low.",
          }),
        })
      );
      expect(postRes.status).toBe(201);

      await mockActiveAdmin();
      mockDb.tradeSetup.findUnique.mockResolvedValueOnce({
        id: "win_spam_1",
        symbol: "COMMUNITY_WIN",
        direction: "BULLISH",
        status: "COMPLETED",
      });
      mockDb.tradeSetup.delete.mockResolvedValueOnce({});
      const delRes = await deleteSetupRoute(
        new NextRequest("http://localhost:3000/api/admin/setups/win_spam_1", {
          method: "DELETE",
        }),
        { params: Promise.resolve({ id: "win_spam_1" }) }
      );
      expect(delRes.status).toBe(200);
      expect(mockDb.adminAuditEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            action: "MODERATE_DELETE_COMMUNITY_WIN",
          }),
        })
      );
    });

    it("validates system settings types and rejects invalid numeric values", async () => {
      await mockActiveAdmin();
      mockDb.systemSetting.findMany
        .mockResolvedValueOnce([{ key: "referral.commission_percent" }])
        .mockResolvedValueOnce([
          {
            key: "referral.commission_percent",
            value: "20",
            valueType: "NUMBER",
            category: "REFERRAL",
            label: "Referral Commission (%)",
          },
        ]);
      mockDb.systemSetting.createMany.mockResolvedValue({ count: 0 });

      const badRes = await patchSettingsRoute(
        new NextRequest("http://localhost:3000/api/admin/settings", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            settings: [{ key: "referral.commission_percent", value: "150" }],
          }),
        })
      );
      expect(badRes.status).toBe(400);
      const badJson = await badRes.json();
      expect(badJson.code).toBe("INVALID_SETTING_VALUE");
    });

    it("exports users as sanitized CSV and records an export audit event", async () => {
      await mockActiveAdmin();
      mockDb.user.findMany.mockResolvedValueOnce([
        {
          id: "u_csv_1",
          email: "=HYPERLINK(\"http://evil\")@test.com",
          role: "USER",
          status: "ACTIVE",
          lastLoginAt: null,
          createdAt: new Date("2026-12-01T00:00:00Z"),
          subscription: null,
        },
      ]);
      mockDb.adminAuditEvent.create.mockResolvedValueOnce({});

      const res = await exportRoute(
        new NextRequest(
          "http://localhost:3000/api/admin/export?resource=users&format=csv&limit=10"
        )
      );
      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toContain("text/csv");
      expect(res.headers.get("Content-Disposition")).toContain("xauusd-users-");
      const csvText = await res.text();
      expect(csvText).toContain("'=HYPERLINK");
      expect(mockDb.adminAuditEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ action: "ADMIN_DATA_EXPORT" }),
        })
      );
    });

    it("computes accurate overview KPIs, health checks, payment filtering, and audit logs", async () => {
      // 1. Overview KPIs
      await mockActiveAdmin();
      mockDb.user.count
        .mockResolvedValueOnce(100) // total
        .mockResolvedValueOnce(98) // active
        .mockResolvedValueOnce(2) // suspended
        .mockResolvedValueOnce(3) // admins
        .mockResolvedValueOnce(5) // 24h
        .mockResolvedValueOnce(20) // 7d
        .mockResolvedValueOnce(50); // 30d
      mockDb.subscription.findMany.mockResolvedValueOnce([
        {
          id: "s1",
          source: "NOWPAYMENTS",
          planId: "monthly",
          plan: { id: "monthly", name: "Monthly Pro", priceUsd: 48, billingInterval: "month" },
        },
        {
          id: "s2",
          source: "PAYBILL",
          planId: "yearly",
          plan: { id: "yearly", name: "Yearly Pro", priceUsd: 188, billingInterval: "year" },
        },
        {
          id: "s3",
          source: "MANUAL_OVERRIDE",
          planId: "monthly",
          plan: { id: "monthly", name: "Monthly Pro", priceUsd: 48, billingInterval: "month" },
        },
      ]);
      mockDb.subscription.count
        .mockResolvedValueOnce(4) // expiredOverdue
        .mockResolvedValueOnce(90) // inactive
        .mockResolvedValueOnce(3); // canceled
      mockDb.payment.aggregate
        .mockResolvedValueOnce({ _sum: { amount: 2360 }, _count: { id: 30 } }) // real rev
        .mockResolvedValueOnce({ _sum: { amount: 500 }, _count: { id: 8 } }) // 30d
        .mockResolvedValueOnce({ _sum: { amount: 48 }, _count: { id: 1 } }) // 24h
        .mockResolvedValueOnce({ _sum: { amount: 96 }, _count: { id: 2 } }) // sandbox excluded
        .mockResolvedValueOnce({ _sum: { amount: 144 }, _count: { id: 3 } }) // pending
        .mockResolvedValueOnce({ _sum: { amount: 48 }, _count: { id: 1 } }); // refunded
      mockDb.payment.count
        .mockResolvedValueOnce(2) // pending manual paybill
        .mockResolvedValueOnce(10); // failed
      mockDb.siteVisit.count
        .mockResolvedValueOnce(5000)
        .mockResolvedValueOnce(250);
      mockDb.$queryRaw
        .mockResolvedValueOnce([{ count: BigInt(1000) }])
        .mockResolvedValueOnce([{ count: BigInt(80) }]);
      mockDb.userOnboarding.count
        .mockResolvedValueOnce(40)
        .mockResolvedValueOnce(10);
      mockDb.referralEarning.groupBy.mockResolvedValueOnce([
        { status: "GRANTED", _sum: { commissionUsd: 37.6 }, _count: { id: 1 } },
      ]);

      const ovRes = await overviewRoute(
        new NextRequest("http://localhost:3000/api/admin/overview")
      );
      expect(ovRes.status).toBe(200);
      const ovJson = await ovRes.json();
      expect(ovJson.ok).toBe(true);
      expect(ovJson.data.subscriptions.activeTotal).toBe(3);
      expect(ovJson.data.subscriptions.paidActive).toBe(2);
      expect(ovJson.data.subscriptions.manualVipActive).toBe(1);
      expect(ovJson.data.subscriptions.expiredOverdue).toBe(4);
      // 48 + 188/12 = 63.67 (VIP excluded from MRR!)
      expect(ovJson.data.revenue.estimatedMrrUsd).toBeCloseTo(63.67, 2);
      expect(ovJson.data.revenue.sandboxExcludedCount).toBe(2);
      expect(ovJson.data.traffic.uniqueVisitorsTotal).toBe(1000);
      expect(ovJson.data.onboarding.completionRatePercent).toBe(80);

      // 2. System Health
      await mockActiveAdmin();
      mockDb.$queryRaw.mockResolvedValueOnce([{ "?column?": 1 }]);
      mockDb.subscription.count.mockResolvedValueOnce(4);
      mockDb.payment.count.mockResolvedValueOnce(2).mockResolvedValueOnce(1);
      mockDb.tradeSetup.count.mockResolvedValueOnce(12);
      mockDb.user.count.mockResolvedValueOnce(2);

      const healthRes = await healthRoute(
        new NextRequest("http://localhost:3000/api/admin/health?probeFeed=false")
      );
      expect(healthRes.status).toBe(200);
      const healthJson = await healthRes.json();
      expect(healthJson.data.database.status).toBe("NOMINAL");
      expect(healthJson.data.operationalCounters.overdueActiveSubscriptions).toBe(4);
      expect(healthJson.data.alerts.some((a: any) => a.code === "PENDING_MANUAL_PAYMENTS")).toBe(true);

      // 3. Payments GET + Audit Logs GET
      await mockActiveAdmin();
      mockDb.payment.count.mockResolvedValueOnce(1);
      mockDb.payment.findMany.mockResolvedValueOnce([
        {
          id: "p1",
          userId: "u1",
          provider: "PAYBILL",
          providerReference: "REF1",
          amount: 48,
          currency: "USD",
          status: "COMPLETED",
          createdAt: new Date(),
          confirmedAt: new Date(),
          user: { id: "u1", email: "buyer@example.com", subscription: { status: "ACTIVE" } },
        },
      ]);
      mockDb.payment.aggregate.mockResolvedValueOnce({
        _sum: { amount: 48 },
        _count: { id: 1 },
      });
      const payRes = await paymentsRoute(
        new NextRequest("http://localhost:3000/api/admin/payments?status=COMPLETED&excludeSandbox=true")
      );
      expect(payRes.status).toBe(200);
      const payJson = await payRes.json();
      expect(payJson.data).toHaveLength(1);
      expect(payJson.meta.summary.matchingAmountUsd).toBe(48);

      await mockActiveAdmin();
      mockDb.adminAuditEvent.count.mockResolvedValueOnce(1);
      mockDb.adminAuditEvent.findMany.mockResolvedValueOnce([
        {
          id: "aud1",
          adminUserId: "admin_root",
          actorEmail: "admin@xauusdtracker.com",
          targetUserId: null,
          adminUser: { id: "admin_root", email: "admin@xauusdtracker.com" },
          targetUser: null,
          action: "UPDATE_SYSTEM_SETTINGS",
          reason: "Updated support email",
          entityType: "SYSTEM_SETTING",
          entityId: "support.email",
          metadata: null,
          ipAddress: "127.0.0.1",
          createdAt: new Date(),
        },
      ]);
      mockDb.adminAuditEvent.groupBy.mockResolvedValueOnce([
        { action: "UPDATE_SYSTEM_SETTINGS", _count: { id: 1 } },
      ]);
      const audRes = await auditLogsRoute(
        new NextRequest("http://localhost:3000/api/admin/audit-logs?action=UPDATE_SYSTEM_SETTINGS")
      );
      expect(audRes.status).toBe(200);
      const audJson = await audRes.json();
      expect(audJson.data[0].action).toBe("UPDATE_SYSTEM_SETTINGS");
      expect(audJson.meta.availableActions[0].count).toBe(1);
    });
  });
});
