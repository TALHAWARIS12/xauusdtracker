import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { resolvePrismaDatabaseUrl } from "@/lib/prisma";
import { isTransientDbError, withDbRetry } from "@/lib/db-retry";
import { adminError } from "@/lib/admin/http";
import { resetRateLimitStore } from "@/lib/security/rate-limit";

vi.mock("@/auth", () => ({
  auth: vi.fn(),
}));

vi.mock("@/lib/ensure-plans", () => ({
  ensurePlanExists: vi.fn(async (id?: string) => id || "monthly"),
}));

const mockDb: any = vi.hoisted(() => {
  const db: any = {
    user: {
      findUnique: vi.fn(),
    },
    payment: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    subscription: {
      upsert: vi.fn(),
    },
    adminAuditEvent: {
      create: vi.fn(),
    },
    referralEarning: {
      findFirst: vi.fn(),
      create: vi.fn(),
    },
  };
  db.$transaction = vi.fn(async (arg: any) => {
    if (typeof arg === "function") return arg(db);
    return Promise.all(arg);
  });
  return db;
});

vi.mock("@/lib/prisma", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/prisma")>();
  return {
    ...actual,
    prisma: mockDb,
    default: mockDb,
  };
});

import { activateSuccessfulPayment } from "@/lib/payment-activation";
import { POST as approvePaymentRoute } from "@/app/api/admin/payments/[id]/approve/route";

describe("Admin Payment Approval & Neon Pooler Resilience", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitStore();
    mockDb.$transaction.mockImplementation(async (arg: any) => {
      if (typeof arg === "function") return arg(mockDb);
      return Promise.all(arg);
    });
  });

  describe("resolvePrismaDatabaseUrl", () => {
    it("appends pgbouncer=true and connect_timeout=15 for Neon -pooler URLs", () => {
      const resolved = resolvePrismaDatabaseUrl(
        "postgresql://user:pass@ep-soft-cloud-b4xcuju6-pooler.c-6.us-east-2.aws.neon.tech/neondb?sslmode=require&channel_binding=require"
      );
      expect(resolved).toBeDefined();
      const parsed = new URL(resolved!);
      expect(parsed.searchParams.get("sslmode")).toBe("require");
      expect(parsed.searchParams.get("channel_binding")).toBe("require");
      expect(parsed.searchParams.get("pgbouncer")).toBe("true");
      expect(parsed.searchParams.get("connect_timeout")).toBe("15");
    });

    it("preserves explicit pgbouncer and connect_timeout parameters", () => {
      const resolved = resolvePrismaDatabaseUrl(
        '  "postgresql://user:pass@ep-test-pooler.us-east-2.aws.neon.tech/db?pgbouncer=false&connect_timeout=30"  '
      );
      const parsed = new URL(resolved!);
      expect(parsed.searchParams.get("pgbouncer")).toBe("false");
      expect(parsed.searchParams.get("connect_timeout")).toBe("30");
    });

    it("does not inject pgbouncer=true on non-pooler hosts", () => {
      const resolved = resolvePrismaDatabaseUrl(
        "postgresql://user:pass@ep-direct.us-east-2.aws.neon.tech/neondb?sslmode=require"
      );
      const parsed = new URL(resolved!);
      expect(parsed.searchParams.has("pgbouncer")).toBe(false);
      expect(parsed.searchParams.get("connect_timeout")).toBe("15");
    });

    it("returns undefined for empty or missing URLs", () => {
      expect(resolvePrismaDatabaseUrl(undefined)).toBeUndefined();
      expect(resolvePrismaDatabaseUrl("   ")).toBeUndefined();
    });
  });

  describe("isTransientDbError & withDbRetry", () => {
    it("identifies Prisma transient codes, initialization errors, and PgBouncer prepared statement errors", () => {
      expect(isTransientDbError({ code: "P1017", message: "Server closed" })).toBe(true);
      expect(isTransientDbError({ code: "P2028", message: "Tx timeout" })).toBe(true);
      expect(
        isTransientDbError({
          name: "PrismaClientInitializationError",
          message: "Can't reach database server",
        })
      ).toBe(true);
      expect(
        isTransientDbError(new Error('prepared statement "s0" already exists'))
      ).toBe(true);
      expect(isTransientDbError({ code: "P2002", message: "Unique constraint" })).toBe(
        false
      );
    });

    it("retries transient errors and does not retry deterministic errors", async () => {
      let calls = 0;
      const value = await withDbRetry(
        async () => {
          calls += 1;
          if (calls === 1) {
            throw Object.assign(new Error('prepared statement "s1" does not exist'), {
              code: "P2010",
            });
          }
          return "ok";
        },
        { retries: 1, delayMs: 1 }
      );
      expect(value).toBe("ok");
      expect(calls).toBe(2);

      let nonTransientCalls = 0;
      await expect(
        withDbRetry(
          async () => {
            nonTransientCalls += 1;
            throw Object.assign(new Error("Unique violation"), { code: "P2002" });
          },
          { retries: 2, delayMs: 1 }
        )
      ).rejects.toThrow("Unique violation");
      expect(nonTransientCalls).toBe(1);
    });
  });

  describe("adminError diagnostics", () => {
    it("returns HTTP 503 for transient Prisma / PgBouncer errors", async () => {
      const res = adminError(
        new Error('prepared statement "s2" already exists'),
        "Failed to approve manual payment."
      );
      expect(res.status).toBe(503);
      const body = await res.json();
      expect(body.ok).toBe(false);
      expect(body.code).toBe("DB_TRANSIENT_ERROR");
      expect(body.error).toContain("Temporary database connection issue");
    });

    it("recognizes chunk-split named AdminServiceError objects", async () => {
      const res = adminError({
        name: "AdminServiceError",
        message: "Already completed",
        status: 409,
        code: "ALREADY_COMPLETED",
      });
      expect(res.status).toBe(409);
      const body = await res.json();
      expect(body.code).toBe("ALREADY_COMPLETED");
    });

    it("surfaces safe Prisma code on unexpected 500 errors", async () => {
      const res = adminError(
        Object.assign(new Error("Unexpected constraint"), { code: "P2014" }),
        "Failed to approve manual payment."
      );
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body.code).toBe("P2014");
      expect(body.error).toBe("Failed to approve manual payment. (DB code: P2014)");
    });
  });

  describe("activateSuccessfulPayment resilient fallback", () => {
    it("falls back to sequential activation (including planId FK & P2002 reference handling) if $transaction fails", async () => {
      mockDb.payment.findUnique.mockResolvedValue({
        id: "pay_188",
        userId: "user_188",
        provider: "PAYBILL",
        providerReference: "PB-MY5TN9IR-DD8JW",
        amount: 188,
        currency: "USD",
        status: "PENDING",
        user: {
          id: "user_188",
          email: "marketing@gmail.com",
          referredByCode: null,
          subscription: {
            id: "sub_188",
            status: "INACTIVE",
            currentPeriodEnd: null,
          },
        },
      });

      // Primary $transaction fails persistently (consume arg promises to avoid unhandled rejections in mock)
      mockDb.$transaction.mockImplementation(async (ops: any) => {
        if (Array.isArray(ops)) {
          await Promise.allSettled(ops);
        }
        throw new Error('prepared statement "s3" already exists');
      });

      // Fallback subscription.upsert with planId fails with P2003; retry without planId succeeds
      mockDb.subscription.upsert.mockImplementation(async (args: any) => {
        if (args?.create?.planId || args?.update?.planId) {
          throw Object.assign(new Error("Foreign key failed"), { code: "P2003" });
        }
        return { id: "sub_188", status: "ACTIVE" };
      });

      // Fallback payment.update with providerReference hits P2002; retry preserving existing ref succeeds
      mockDb.payment.update.mockImplementation(async (args: any) => {
        if (args?.data?.providerReference) {
          throw Object.assign(new Error("Unique ref"), { code: "P2002" });
        }
        return { id: "pay_188", status: "COMPLETED" };
      });

      const result = await activateSuccessfulPayment("pay_188", "PB-MY5TN9IR-DD8JW");

      expect(result.success).toBe(true);
      expect(result.isSubscribed).toBe(true);
      expect(result.durationDays).toBe(365);
      expect(result.source).toBe("PAYBILL");
      expect(mockDb.subscription.upsert).toHaveBeenLastCalledWith({
        where: { userId: "user_188" },
        create: expect.objectContaining({
          userId: "user_188",
          status: "ACTIVE",
          source: "PAYBILL",
        }),
        update: expect.objectContaining({
          status: "ACTIVE",
          source: "PAYBILL",
        }),
      });
      const lastSubCall =
        mockDb.subscription.upsert.mock.calls[
          mockDb.subscription.upsert.mock.calls.length - 1
        ][0];
      expect(lastSubCall.create.planId).toBeUndefined();
      expect(lastSubCall.update.planId).toBeUndefined();
      expect(mockDb.payment.update).toHaveBeenLastCalledWith({
        where: { id: "pay_188" },
        data: expect.objectContaining({ status: "COMPLETED" }),
      });
      const lastPayCall =
        mockDb.payment.update.mock.calls[
          mockDb.payment.update.mock.calls.length - 1
        ][0];
      expect(lastPayCall.data.providerReference).toBeUndefined();
    });
  });

  describe("POST /api/admin/payments/[id]/approve route", () => {
    async function setupAdminSession() {
      const { auth } = await import("@/auth");
      vi.mocked(auth).mockResolvedValue({
        user: {
          id: "admin_root",
          email: "admin@admin.com",
          role: "ADMIN",
          tokenVersion: 0,
        },
      } as any);
    }

    it("approves pending $188 Paybill payment even after transient DB hiccup and audit failure", async () => {
      await setupAdminSession();

      // requireAdmin hits one transient P1017 then succeeds
      mockDb.user.findUnique
        .mockRejectedValueOnce(
          Object.assign(new Error("Server has closed the connection"), {
            code: "P1017",
          })
        )
        .mockResolvedValueOnce({
          id: "admin_root",
          email: "admin@admin.com",
          role: "ADMIN",
          status: "ACTIVE",
          tokenVersion: 0,
        });

      const pendingPayment = {
        id: "cmy5tn9is0003lb08mnmeirlm",
        userId: "user_mkt",
        provider: "PAYBILL",
        providerReference: "PB-MY5TN9IR-DD8JW",
        amount: 188,
        currency: "USD",
        status: "PENDING",
        user: {
          id: "user_mkt",
          email: "marketing@gmail.com",
          referredByCode: null,
          subscription: {
            id: "sub_mkt",
            status: "INACTIVE",
            currentPeriodEnd: null,
          },
        },
      };

      mockDb.payment.findUnique.mockResolvedValue(pendingPayment);
      mockDb.payment.update.mockResolvedValue({ ...pendingPayment, status: "COMPLETED" });
      mockDb.subscription.upsert.mockResolvedValue({
        id: "sub_mkt",
        status: "ACTIVE",
        source: "PAYBILL",
      });
      // Simulate non-fatal audit log failure after activation succeeded
      mockDb.adminAuditEvent.create.mockRejectedValue(
        Object.assign(new Error("Audit write timeout"), { code: "P1008" })
      );

      const req = new NextRequest(
        "https://www.xauusdtracker.com/api/admin/payments/cmy5tn9is0003lb08mnmeirlm/approve",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: "https://www.xauusdtracker.com",
            Host: "www.xauusdtracker.com",
          },
          body: JSON.stringify({}),
        }
      );

      const res = await approvePaymentRoute(req, {
        params: Promise.resolve({ id: "cmy5tn9is0003lb08mnmeirlm" }),
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body.data.success).toBe(true);
      expect(body.data.email).toBe("marketing@gmail.com");
      expect(body.data.amount).toBe(188);
      expect(body.data.reference).toBe("PB-MY5TN9IR-DD8JW");
      expect(mockDb.subscription.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: "user_mkt" },
          update: expect.objectContaining({
            planId: "yearly",
            status: "ACTIVE",
            source: "PAYBILL",
          }),
        })
      );
    });

    it("returns HTTP 503 with clear diagnostic code on persistent DB outage", async () => {
      await setupAdminSession();
      mockDb.user.findUnique.mockRejectedValue(
        Object.assign(new Error("Can't reach database server"), {
          code: "P1001",
        })
      );

      const req = new NextRequest(
        "https://www.xauusdtracker.com/api/admin/payments/pay_1/approve",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: "https://www.xauusdtracker.com",
            Host: "www.xauusdtracker.com",
          },
          body: JSON.stringify({ note: "Verified" }),
        }
      );

      const res = await approvePaymentRoute(req, {
        params: Promise.resolve({ id: "pay_1" }),
      });

      expect(res.status).toBe(503);
      const body = await res.json();
      expect(body.ok).toBe(false);
      expect(body.code).toBe("P1001");
      expect(body.error).toContain("Temporary database connection issue");
    });

    it("returns HTTP 409 when approving an already completed payment", async () => {
      await setupAdminSession();
      mockDb.user.findUnique.mockResolvedValue({
        id: "admin_root",
        email: "admin@admin.com",
        role: "ADMIN",
        status: "ACTIVE",
        tokenVersion: 0,
      });
      mockDb.payment.findUnique.mockResolvedValue({
        id: "pay_done",
        userId: "user_1",
        provider: "PAYBILL",
        providerReference: "PB-DONE",
        amount: 48,
        currency: "USD",
        status: "COMPLETED",
        user: { id: "user_1", email: "done@example.com" },
      });

      const req = new NextRequest(
        "https://www.xauusdtracker.com/api/admin/payments/pay_done/approve",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: "https://www.xauusdtracker.com",
            Host: "www.xauusdtracker.com",
          },
          body: JSON.stringify({}),
        }
      );

      const res = await approvePaymentRoute(req, {
        params: Promise.resolve({ id: "pay_done" }),
      });

      expect(res.status).toBe(409);
      const body = await res.json();
      expect(body.code).toBe("ALREADY_COMPLETED");
    });
  });
});
