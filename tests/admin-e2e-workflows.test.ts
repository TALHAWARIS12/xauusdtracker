import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { resetRateLimitStore } from "@/lib/security/rate-limit";
import {
  adminFetch,
  AdminApiClientError,
} from "@/components/admin/admin-api";

vi.mock("@/auth", () => ({
  auth: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

vi.mock("@/lib/ensure-plans", () => ({
  ensurePlanExists: vi.fn(async (id?: string) => id || "monthly"),
}));

// Stateful in-memory DB store simulating persistence across sequential E2E operations
const state = vi.hoisted(() => {
  const plans = new Map<string, any>();
  const setups = new Map<string, any>();
  const users = new Map<string, any>();
  const audits: any[] = [];
  return { plans, setups, users, audits };
});

const mockDb: any = vi.hoisted(() => {
  const db: any = {
    user: {
      findUnique: vi.fn(async ({ where }: any) => {
        if (where.id) return state.users.get(where.id) ?? null;
        if (where.email) {
          for (const u of state.users.values()) {
            if (u.email === where.email) return u;
          }
        }
        return null;
      }),
      count: vi.fn(async () => 0),
      findMany: vi.fn(async () => []),
      create: vi.fn(async ({ data }: any) => {
        const id = `u_${state.users.size + 1}`;
        const row = {
          id,
          email: data.email,
          passwordHash: data.passwordHash,
          role: data.role ?? "USER",
          status: data.status ?? "ACTIVE",
          tokenVersion: 0,
          lastLoginAt: null,
          suspendedAt: null,
          suspendedReason: null,
          referralCode: null,
          referredByCode: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          subscription: data.subscription?.create
            ? {
                id: `sub_${id}`,
                userId: id,
                createdAt: new Date(),
                updatedAt: new Date(),
                plan: null,
                ...data.subscription.create,
              }
            : null,
          payments: [],
          onboarding: null,
          referrals: [],
          referralEarnings: [],
          adminAuditEventsTarget: [],
          _count: { payments: 0, referrals: 0 },
        };
        state.users.set(id, row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const existing = state.users.get(where.id);
        if (!existing) throw Object.assign(new Error("Not found"), { code: "P2025" });
        const updated = {
          ...existing,
          ...data,
          tokenVersion:
            data.tokenVersion?.increment
              ? existing.tokenVersion + data.tokenVersion.increment
              : existing.tokenVersion,
          updatedAt: new Date(),
        };
        state.users.set(where.id, updated);
        return updated;
      }),
      updateMany: vi.fn(async () => ({ count: 0 })),
      delete: vi.fn(async ({ where }: any) => {
        const existing = state.users.get(where.id);
        state.users.delete(where.id);
        return existing;
      }),
    },
    subscription: {
      findMany: vi.fn(async () => []),
      count: vi.fn(async () => 0),
      groupBy: vi.fn(async () => []),
      upsert: vi.fn(async ({ where, create, update }: any) => {
        const u = state.users.get(where.userId);
        const nextSub = u?.subscription
          ? { ...u.subscription, ...update, updatedAt: new Date() }
          : { id: `sub_${where.userId}`, ...create, createdAt: new Date(), updatedAt: new Date() };
        if (u) u.subscription = nextSub;
        return nextSub;
      }),
    },
    payment: {
      aggregate: vi.fn(async () => ({ _sum: { amount: null }, _count: { id: 0 } })),
      count: vi.fn(async () => 0),
      findMany: vi.fn(async () => []),
      groupBy: vi.fn(async () => []),
    },
    plan: {
      findUnique: vi.fn(async ({ where }: any) => {
        if (where.id) {
          const p = state.plans.get(where.id);
          return p ? { ...p, _count: { subscriptions: 0 } } : null;
        }
        if (where.name) {
          for (const p of state.plans.values()) {
            if (p.name === where.name) return p;
          }
        }
        return null;
      }),
      findMany: vi.fn(async () =>
        Array.from(state.plans.values()).map((p) => ({
          ...p,
          _count: { subscriptions: 0 },
        }))
      ),
      create: vi.fn(async ({ data }: any) => {
        const id = data.id || `plan_${state.plans.size + 1}`;
        const row = {
          id,
          name: data.name,
          priceUsd: data.priceUsd,
          billingInterval: data.billingInterval,
          features: data.features ?? [],
          active: data.active ?? true,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        state.plans.set(id, row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const existing = state.plans.get(where.id);
        const updated = { ...existing, ...data, updatedAt: new Date() };
        state.plans.set(where.id, updated);
        return updated;
      }),
      delete: vi.fn(async ({ where }: any) => {
        const existing = state.plans.get(where.id);
        state.plans.delete(where.id);
        return existing;
      }),
    },
    tradeSetup: {
      findUnique: vi.fn(async ({ where }: any) => state.setups.get(where.id) ?? null),
      findMany: vi.fn(async () => Array.from(state.setups.values())),
      count: vi.fn(async () => state.setups.size),
      create: vi.fn(async ({ data }: any) => {
        const id = `setup_${state.setups.size + 1}`;
        const row = { id, ...data, createdAt: new Date() };
        state.setups.set(id, row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const existing = state.setups.get(where.id);
        const updated = { ...existing, ...data };
        state.setups.set(where.id, updated);
        return updated;
      }),
      delete: vi.fn(async ({ where }: any) => {
        const existing = state.setups.get(where.id);
        state.setups.delete(where.id);
        return existing;
      }),
    },
    siteVisit: {
      count: vi.fn(async () => 0),
      findMany: vi.fn(async () => []),
      groupBy: vi.fn(async () => []),
    },
    userOnboarding: {
      count: vi.fn(async () => 0),
    },
    referralEarning: {
      groupBy: vi.fn(async () => []),
      count: vi.fn(async () => 0),
      findMany: vi.fn(async () => []),
    },
    adminAuditEvent: {
      create: vi.fn(async ({ data }: any) => {
        const row = { id: `aud_${state.audits.length + 1}`, ...data, createdAt: new Date() };
        state.audits.push(row);
        return row;
      }),
      count: vi.fn(async () => state.audits.length),
      findMany: vi.fn(async () => state.audits),
      groupBy: vi.fn(async () => []),
    },
    $queryRaw: vi.fn(async () => [{ count: BigInt(0) }]),
  };
  db.$transaction = vi.fn(async (arg: any) =>
    typeof arg === "function" ? arg(db) : Promise.all(arg)
  );
  return db;
});

vi.mock("@/lib/prisma", () => ({
  prisma: mockDb,
}));

import { GET as overviewGet } from "@/app/api/admin/overview/route";
import { POST as plansPost, GET as plansGet } from "@/app/api/admin/plans/route";
import {
  GET as planDetailGet,
  PATCH as planPatch,
  DELETE as planDelete,
} from "@/app/api/admin/plans/[id]/route";
import { POST as usersPost } from "@/app/api/admin/users/route";
import {
  GET as userDetailGet,
  PATCH as userPatch,
  DELETE as userDelete,
} from "@/app/api/admin/users/[id]/route";
import { POST as setupsPost } from "@/app/api/admin/setups/route";
import {
  PATCH as setupPatch,
  DELETE as setupDelete,
} from "@/app/api/admin/setups/[id]/route";

function seedAdminActor() {
  state.users.set("admin_e2e", {
    id: "admin_e2e",
    email: "root@xauusdtracker.com",
    role: "ADMIN",
    status: "ACTIVE",
    tokenVersion: 0,
  });
}

describe("Admin End-to-End Workflows, Empty DB, CRUD Persistence & Error Handling", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    resetRateLimitStore();
    state.plans.clear();
    state.setups.clear();
    state.users.clear();
    state.audits.length = 0;
    seedAdminActor();
    const { auth } = await import("@/auth");
    vi.mocked(auth).mockResolvedValue({
      user: { id: "admin_e2e", email: "root@xauusdtracker.com", role: "ADMIN", tokenVersion: 0 },
    } as any);
  });

  it("handles empty database cleanly on /api/admin/overview without NaN or crashes", async () => {
    const res = await overviewGet(
      new NextRequest("http://localhost:3000/api/admin/overview")
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.data.users.total).toBe(0);
    expect(json.data.subscriptions.activeTotal).toBe(0);
    expect(json.data.revenue.estimatedMrrUsd).toBe(0);
    expect(json.data.revenue.totalCompletedUsd).toBe(0);
    expect(json.data.traffic.visitorToAccountConversionPercent).toBe(0);
    expect(json.data.onboarding.completionRatePercent).toBe(0);
  });

  it("executes full Plan CRUD lifecycle (create -> read -> update -> delete -> 404 on missing)", async () => {
    // Create
    const createRes = await plansPost(
      new NextRequest("http://localhost:3000/api/admin/plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: "e2e-tier",
          name: "E2E Institutional Tier",
          priceUsd: 79,
          billingInterval: "month",
          features: ["Live Order Flow", "Setup Alerts"],
          active: true,
        }),
      })
    );
    expect(createRes.status).toBe(201);

    // Duplicate create rejected with 409
    const dupRes = await plansPost(
      new NextRequest("http://localhost:3000/api/admin/plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: "e2e-tier",
          name: "E2E Institutional Tier",
          priceUsd: 79,
          billingInterval: "month",
        }),
      })
    );
    expect(dupRes.status).toBe(409);

    // Read list & detail
    const listRes = await plansGet(
      new NextRequest("http://localhost:3000/api/admin/plans")
    );
    expect((await listRes.json()).data).toHaveLength(1);

    const detailRes = await planDetailGet(
      new NextRequest("http://localhost:3000/api/admin/plans/e2e-tier"),
      { params: Promise.resolve({ id: "e2e-tier" }) }
    );
    expect(detailRes.status).toBe(200);
    expect((await detailRes.json()).data.priceUsd).toBe(79);

    // Update price
    const patchRes = await planPatch(
      new NextRequest("http://localhost:3000/api/admin/plans/e2e-tier", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ priceUsd: 89, active: false }),
      }),
      { params: Promise.resolve({ id: "e2e-tier" }) }
    );
    expect(patchRes.status).toBe(200);
    expect((await patchRes.json()).data.priceUsd).toBe(89);

    // Delete & verify 404 after deletion
    const delRes = await planDelete(
      new NextRequest("http://localhost:3000/api/admin/plans/e2e-tier", {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: "e2e-tier" }) }
    );
    expect(delRes.status).toBe(200);

    const afterDelRes = await planDetailGet(
      new NextRequest("http://localhost:3000/api/admin/plans/e2e-tier"),
      { params: Promise.resolve({ id: "e2e-tier" }) }
    );
    expect(afterDelRes.status).toBe(404);
    expect(state.audits.map((a) => a.action)).toEqual([
      "CREATE_PLAN",
      "UPDATE_PLAN",
      "DELETE_PLAN",
    ]);
  });

  it("executes full User lifecycle (create -> inspect -> suspend -> reactivate -> delete -> 404)", async () => {
    const createRes = await usersPost(
      new NextRequest("http://localhost:3000/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "lifecycle@example.com",
          role: "USER",
          grantDays: 14,
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const createdId = (await createRes.json()).data.id;

    // Inspect
    const detailRes = await userDetailGet(
      new NextRequest(`http://localhost:3000/api/admin/users/${createdId}`),
      { params: Promise.resolve({ id: createdId }) }
    );
    expect(detailRes.status).toBe(200);

    // Suspend
    const suspRes = await userPatch(
      new NextRequest(`http://localhost:3000/api/admin/users/${createdId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "SUSPENDED", reason: "Policy review" }),
      }),
      { params: Promise.resolve({ id: createdId }) }
    );
    expect(suspRes.status).toBe(200);
    expect(state.users.get(createdId).status).toBe("SUSPENDED");
    expect(state.users.get(createdId).tokenVersion).toBe(1);

    // Reactivate
    const actRes = await userPatch(
      new NextRequest(`http://localhost:3000/api/admin/users/${createdId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "ACTIVE", reason: "Cleared" }),
      }),
      { params: Promise.resolve({ id: createdId }) }
    );
    expect(actRes.status).toBe(200);
    expect(state.users.get(createdId).status).toBe("ACTIVE");

    // Delete & verify 404
    const delRes = await userDelete(
      new NextRequest(`http://localhost:3000/api/admin/users/${createdId}`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: createdId }) }
    );
    expect(delRes.status).toBe(200);

    const missingRes = await userDetailGet(
      new NextRequest(`http://localhost:3000/api/admin/users/${createdId}`),
      { params: Promise.resolve({ id: createdId }) }
    );
    expect(missingRes.status).toBe(404);
  });

  it("executes Trade Setup publish -> status update -> delete and handles malformed JSON & DB outage", async () => {
    // Malformed JSON
    const badJsonRes = await setupsPost(
      new NextRequest("http://localhost:3000/api/admin/setups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{bad-json",
      })
    );
    expect(badJsonRes.status).toBe(400);
    expect((await badJsonRes.json()).code).toBe("INVALID_JSON");

    // Publish valid setup
    const created = await setupsPost(
      new NextRequest("http://localhost:3000/api/admin/setups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symbol: "XAUUSD",
          timeframe: "15M",
          direction: "BEARISH",
          entryMin: 2740,
          entryMax: 2745,
          stopLoss: 2758,
          takeProfit: 2710,
          riskReward: 2.3,
          score: 82,
          rationale: "Bearish rejection at session liquidity high with RSI divergence.",
        }),
      })
    );
    expect(created.status).toBe(201);
    const setupId = (await created.json()).data.id;

    // Update status
    const updated = await setupPatch(
      new NextRequest(`http://localhost:3000/api/admin/setups/${setupId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "COMPLETED" }),
      }),
      { params: Promise.resolve({ id: setupId }) }
    );
    expect(updated.status).toBe(200);
    expect((await updated.json()).data.status).toBe("COMPLETED");

    // Delete
    const deleted = await setupDelete(
      new NextRequest(`http://localhost:3000/api/admin/setups/${setupId}`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: setupId }) }
    );
    expect(deleted.status).toBe(200);

    // Simulated DB failure on overview returns clean 500 without leaking raw stack
    mockDb.user.count.mockRejectedValueOnce(new Error("Connection refused to postgres"));
    const dbErrRes = await overviewGet(
      new NextRequest("http://localhost:3000/api/admin/overview")
    );
    expect(dbErrRes.status).toBe(500);
    const dbErrJson = await dbErrRes.json();
    expect(dbErrJson.ok).toBe(false);
    expect(dbErrJson.code).toBe("INTERNAL_ERROR");
    expect(dbErrJson.error).not.toContain("postgres");
  });

  it("verifies frontend adminFetch client handles validation errors, 401 session expiry, and network failures", async () => {
    const originalFetch = globalThis.fetch;
    try {
      // 1. Field validation error formatting
      globalThis.fetch = vi.fn().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: false,
            error: "Validation failed.",
            code: "VALIDATION_ERROR",
            details: { fieldErrors: { email: ["Valid email is required."] } },
          }),
          { status: 400, headers: { "Content-Type": "application/json" } }
        )
      );
      await expect(adminFetch("/api/admin/users", { method: "POST", body: {} })).rejects.toMatchObject({
        status: 400,
        code: "VALIDATION_ERROR",
      });

      // 2. 401 session expiration error
      globalThis.fetch = vi.fn().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: false,
            error: "Session revoked.",
            code: "SESSION_REVOKED",
          }),
          { status: 401, headers: { "Content-Type": "application/json" } }
        )
      );
      await expect(adminFetch("/api/admin/overview")).rejects.toBeInstanceOf(
        AdminApiClientError
      );

      // 3. Network outage error
      globalThis.fetch = vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch"));
      await expect(adminFetch("/api/admin/overview")).rejects.toMatchObject({
        status: 0,
        code: "NETWORK_ERROR",
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
