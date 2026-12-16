import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { COMPANY_INFO } from "@/lib/company";
import { buildGlobalGraphSchema } from "@/lib/schema";

vi.mock("@/auth", () => ({
  auth: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

const mockDb: any = vi.hoisted(() => {
  const db: any = {
    user: {
      findUnique: vi.fn(),
    },
    subscription: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      updateMany: vi.fn(),
    },
    adminAuditEvent: {
      create: vi.fn(),
    },
  };
  db.$transaction = vi.fn(async (arg: any) =>
    typeof arg === "function" ? arg(db) : Promise.all(arg)
  );
  return db;
});

vi.mock("@/lib/prisma", () => ({
  prisma: mockDb,
}));

import {
  getSubscriptionStatus,
  getUserSubscription,
  revokeAllExpiredSubscriptions,
} from "@/lib/subscription";
import { GET as getSubStatusRoute } from "@/app/api/subscription/status/route";
import { GET as cronRevokeGet } from "@/app/api/cron/revoke-expired-subscriptions/route";

const ROOT = process.cwd();

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf-8");
}

describe("Corporate Legal Entity & Company Details (XAUUSDTRACKER LLC)", () => {
  it("exports exact verified legal entity name, New Mexico LLC structure, and registered Albuquerque address", () => {
    expect(COMPANY_INFO.legalName).toBe("XAUUSDTRACKER LLC");
    expect(COMPANY_INFO.jurisdiction).toContain("New Mexico");
    expect(COMPANY_INFO.address.street).toBe("1209 Mountain Road Pl NE, Ste R");
    expect(COMPANY_INFO.address.city).toBe("Albuquerque");
    expect(COMPANY_INFO.address.state).toBe("NM");
    expect(COMPANY_INFO.address.postalCode).toBe("87110");
    expect(COMPANY_INFO.address.country).toBe("United States");
    expect(COMPANY_INFO.supportEmail).toBe("Support@xauusdtracker.com");
  });

  it("embeds XAUUSDTRACKER LLC legalName and PostalAddress in global Organization JSON-LD schema", () => {
    const schema = buildGlobalGraphSchema();
    const org = (schema["@graph"] ?? []).find((n) => n["@type"] === "Organization") as any;
    expect(org).toBeDefined();
    expect(org.legalName).toBe("XAUUSDTRACKER LLC");
    expect(org.address).toEqual({
      "@type": "PostalAddress",
      streetAddress: "1209 Mountain Road Pl NE, Ste R",
      addressLocality: "Albuquerque",
      addressRegion: "NM",
      postalCode: "87110",
      addressCountry: "US",
    });
  });

  it("displays COMPANY_INFO across Footer, /company, legal pages, Checkout, PaymentStatus, and SupportWidget", () => {
    const files = [
      "components/layout/Footer.tsx",
      "app/company/page.tsx",
      "app/terms/page.tsx",
      "app/privacy/page.tsx",
      "app/disclaimer/page.tsx",
      "components/checkout/CheckoutClient.tsx",
      "components/payment/PaymentStatusClient.tsx",
      "components/support/SupportWidget.tsx",
      "app/page.tsx",
    ];

    for (const rel of files) {
      const src = readProjectFile(rel);
      expect(src, `${rel} should reference COMPANY_INFO`).toContain("COMPANY_INFO");
      // Security: never leak raw IRS EIN in public source code
      expect(src, `${rel} must never expose raw EIN`).not.toContain("43-3257717");
    }

    const footerSrc = readProjectFile("components/layout/Footer.tsx");
    expect(footerSrc).toContain('href="/company"');
    expect(footerSrc).toContain("footer-company-details");
  });
});

describe("Automatic Subscription Expiry Revocation & Pay-to-Renew Enforcement", () => {
  const originalCronSecret = process.env.CRON_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    mockDb.subscription.updateMany.mockResolvedValue({ count: 1 });
  });

  afterEach(() => {
    if (originalCronSecret === undefined) {
      delete process.env.CRON_SECRET;
    } else {
      process.env.CRON_SECRET = originalCronSecret;
    }
  });

  it("automatically revokes an overdue ACTIVE subscription (>1 month) in PostgreSQL and returns EXPIRED", async () => {
    const expiredDate = new Date(Date.now() - 15 * 24 * 60 * 60 * 1000);
    mockDb.subscription.findUnique.mockResolvedValue({
      planId: "monthly",
      status: "ACTIVE",
      currentPeriodEnd: expiredDate,
      updatedAt: new Date(Date.now() - 45 * 24 * 60 * 60 * 1000),
      plan: { name: "Monthly Pro", billingInterval: "month" },
      user: { status: "ACTIVE" },
    });

    const info = await getUserSubscription("user_overdue_1");

    expect(info.isSubscribed).toBe(false);
    expect(info.isExpired).toBe(true);
    expect(info.status).toBe("EXPIRED");
    expect(info.planId).toBeNull();
    expect(info.previousPlanId).toBe("monthly");
    expect(info.planName).toBe("Monthly Pro");
    expect(info.daysExpired).toBeGreaterThanOrEqual(15);

    // Must atomically persist status = INACTIVE in DB while preserving currentPeriodEnd
    expect(mockDb.subscription.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: "user_overdue_1",
          status: "ACTIVE",
        }),
        data: expect.objectContaining({
          status: "INACTIVE",
        }),
      })
    );
  });

  it("enforces a 30-day ceiling even if an ACTIVE subscription is missing currentPeriodEnd", async () => {
    mockDb.subscription.findUnique.mockResolvedValue({
      planId: "monthly",
      status: "ACTIVE",
      currentPeriodEnd: null,
      updatedAt: new Date(Date.now() - 35 * 24 * 60 * 60 * 1000),
      plan: { name: "Monthly Pro", billingInterval: "month" },
      user: { status: "ACTIVE" },
    });

    const isActive = await getSubscriptionStatus("user_null_end");
    expect(isActive).toBe(false);
    expect(mockDb.subscription.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: "user_null_end",
          status: "ACTIVE",
          currentPeriodEnd: null,
        }),
        data: expect.objectContaining({
          status: "INACTIVE",
        }),
      })
    );
  });

  it("keeps isExpired=true for already-reconciled INACTIVE subscriptions with a past currentPeriodEnd so users are prompted to pay", async () => {
    const expiredDate = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
    mockDb.subscription.findUnique.mockResolvedValue({
      planId: "monthly",
      status: "INACTIVE",
      currentPeriodEnd: expiredDate,
      updatedAt: expiredDate,
      plan: { name: "Monthly Pro", billingInterval: "month" },
      user: { status: "ACTIVE" },
    });

    const info = await getUserSubscription("user_reconciled_expired");
    expect(info.isSubscribed).toBe(false);
    expect(info.isExpired).toBe(true);
    expect(info.status).toBe("EXPIRED");
    expect(info.planName).toBe("Monthly Pro");
    expect(info.daysExpired).toBeGreaterThanOrEqual(8);
    // Already INACTIVE in DB, so no redundant updateMany call needed
    expect(mockDb.subscription.updateMany).not.toHaveBeenCalled();
  });

  it("treats never-subscribed users as INACTIVE (not EXPIRED) and unexpired paid users as ACTIVE", async () => {
    mockDb.subscription.findUnique.mockResolvedValueOnce({
      planId: null,
      status: "INACTIVE",
      currentPeriodEnd: null,
      updatedAt: new Date(),
      plan: null,
      user: { status: "ACTIVE" },
    });

    const freeUser = await getUserSubscription("user_free");
    expect(freeUser.isSubscribed).toBe(false);
    expect(freeUser.isExpired).toBe(false);
    expect(freeUser.status).toBe("INACTIVE");

    const futureDate = new Date(Date.now() + 20 * 24 * 60 * 60 * 1000);
    mockDb.subscription.findUnique.mockResolvedValueOnce({
      planId: "monthly",
      status: "ACTIVE",
      currentPeriodEnd: futureDate,
      updatedAt: new Date(),
      plan: { name: "Monthly Pro", billingInterval: "month" },
      user: { status: "ACTIVE" },
    });

    const activeUser = await getUserSubscription("user_active");
    expect(activeUser.isSubscribed).toBe(true);
    expect(activeUser.isExpired).toBe(false);
    expect(activeUser.status).toBe("ACTIVE");
    expect(activeUser.planId).toBe("monthly");
    expect(activeUser.daysRemaining).toBeGreaterThanOrEqual(20);
  });

  it("batch-revokes all overdue ACTIVE subscriptions and logs an audit event", async () => {
    const past = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    mockDb.subscription.findMany.mockResolvedValueOnce([
      { id: "s1", userId: "u1", currentPeriodEnd: past, updatedAt: past },
      { id: "s2", userId: "u2", currentPeriodEnd: past, updatedAt: past },
    ]);
    mockDb.subscription.updateMany.mockResolvedValueOnce({ count: 2 });
    mockDb.adminAuditEvent.create.mockResolvedValueOnce({});

    const res = await revokeAllExpiredSubscriptions();
    expect(res.revokedCount).toBe(2);
    expect(res.revokedUserIds).toEqual(["u1", "u2"]);
    expect(mockDb.adminAuditEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "AUTO_REVOKE_EXPIRED_SUBSCRIPTIONS",
        }),
      })
    );
  });

  it("secures /api/cron/revoke-expired-subscriptions with CRON_SECRET and runs batch sweep when authorized", async () => {
    process.env.CRON_SECRET = "super-secret-cron-key";
    const { auth } = await import("@/auth");
    vi.mocked(auth).mockResolvedValue(null as any);

    const unauthorizedReq = new NextRequest(
      "https://www.xauusdtracker.com/api/cron/revoke-expired-subscriptions",
      { method: "GET" }
    );
    const unauthRes = await cronRevokeGet(unauthorizedReq);
    expect(unauthRes.status).toBe(401);

    mockDb.subscription.findMany.mockResolvedValueOnce([]);
    const authorizedReq = new NextRequest(
      "https://www.xauusdtracker.com/api/cron/revoke-expired-subscriptions",
      {
        method: "GET",
        headers: { authorization: "Bearer super-secret-cron-key" },
      }
    );
    const okRes = await cronRevokeGet(authorizedReq);
    expect(okRes.status).toBe(200);
    const body = await okRes.json();
    expect(body.ok).toBe(true);
    expect(body.revokedCount).toBe(0);
  });

  it("returns live no-store subscription status including isExpired from GET /api/subscription/status", async () => {
    const { auth } = await import("@/auth");
    vi.mocked(auth).mockResolvedValue({
      user: { id: "expired_u9", email: "expired@example.com" },
    } as any);

    const past = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
    mockDb.subscription.findUnique.mockResolvedValueOnce({
      planId: "monthly",
      status: "ACTIVE",
      currentPeriodEnd: past,
      updatedAt: past,
      plan: { name: "Monthly Pro", billingInterval: "month" },
      user: { status: "ACTIVE" },
    });

    const res = await getSubStatusRoute();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    const json = await res.json();
    expect(json.authenticated).toBe(true);
    expect(json.isSubscribed).toBe(false);
    expect(json.isExpired).toBe(true);
    expect(json.status).toBe("EXPIRED");
    expect(json.previousPlanId).toBe("monthly");
  });

  it("schedules automated daily cron job in vercel.json and renders pay-to-renew UI across user surfaces", () => {
    const vercelConfig = JSON.parse(readProjectFile("vercel.json"));
    expect(vercelConfig.crons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: "/api/cron/revoke-expired-subscriptions",
        }),
      ])
    );

    expect(readProjectFile("components/dashboard/DashboardClient.tsx")).toContain(
      "dashboard-subscription-expired-banner"
    );
    expect(readProjectFile("components/dashboard/DashboardClient.tsx")).toContain(
      "SubscriptionExpiredModal"
    );
    expect(readProjectFile("components/layout/Header.tsx")).toContain(
      "header-renew-expired"
    );
    expect(readProjectFile("app/account/page.tsx")).toContain(
      "account-subscription-expired-alert"
    );
    expect(readProjectFile("app/pricing/page.tsx")).toContain(
      "pricing-expired-renewal-banner"
    );
    expect(readProjectFile("components/checkout/CheckoutClient.tsx")).toContain(
      "checkout-expired-renewal-banner"
    );
  });
});
