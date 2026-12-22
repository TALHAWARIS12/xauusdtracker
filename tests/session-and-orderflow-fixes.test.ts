import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { authConfig } from "@/auth.config";
import { generateFallbackCandles } from "@/lib/market/historical";
import {
  calculateVolumeDistribution,
  deriveSeedOrderFlowFromCandles,
} from "@/lib/market/liquidity-engine";

vi.mock("@/auth", () => ({
  auth: vi.fn(),
}));

vi.mock("@/lib/subscription", () => ({
  getUserSubscription: vi.fn(),
}));

const ROOT = process.cwd();

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf-8");
}

describe("Order Flow Cold-Start Fix, Institutional XAU/USD Parity & Session Persistence", () => {
  it("seeds active two-sided buy/sell volume and separate buy/sell trade counts from historical candles", () => {
    const candles = generateFallbackCandles(60, 3592.0);
    const seeded = deriveSeedOrderFlowFromCandles(candles);

    expect(seeded.buyVolume).toBeGreaterThan(500);
    expect(seeded.sellVolume).toBeGreaterThan(500);
    expect(seeded.totalVolume).toBeCloseTo(seeded.buyVolume + seeded.sellVolume, 2);
    expect(seeded.buyRatio).toBeGreaterThan(0.25);
    expect(seeded.buyRatio).toBeLessThan(0.75);
    expect(seeded.sellRatio).toBeCloseTo(1 - seeded.buyRatio, 4);

    expect(seeded.buyTradesCount).toBeGreaterThan(50);
    expect(seeded.sellTradesCount).toBeGreaterThan(50);
    expect(seeded.recentTradesCount).toBe(
      (seeded.buyTradesCount ?? 0) + (seeded.sellTradesCount ?? 0)
    );
  });

  it("prevents a tiny 0.3 oz / 0 oz trade sample from collapsing buyer/seller sentiment to 100% / 0%", () => {
    const candles = generateFallbackCandles(30, 3592.0);
    const tinyColdStartSample = {
      buyVolume: 0.3,
      sellVolume: 0,
      totalVolume: 0.3,
      delta: 0.3,
      buyRatio: 1.0,
      sellRatio: 0.0,
      recentTradesCount: 2,
      buyTradesCount: 2,
      sellTradesCount: 0,
    };

    const dist = calculateVolumeDistribution(candles, tinyColdStartSample);
    expect(dist.bullRatio).toBeLessThan(0.85);
    expect(dist.bearRatio).toBeGreaterThan(0.15);
    expect(dist.sellerHeadcount).toBeGreaterThan(10_000);
    expect(dist.buyerHeadcount).toBeGreaterThan(10_000);
  });

  it("renders distinct buyTradesCount and sellTradesCount in MarketPressureCards", () => {
    const src = readProjectFile("components/dashboard/MarketPressureCards.tsx");
    expect(src).toContain("buyTradesCount");
    expect(src).toContain("sellTradesCount");
    expect(src).toContain("buy orders");
    expect(src).toContain("sell orders");
  });

  it("eliminates discounted PAXGUSDT feeds from WebSocket, historical, and market API routes", () => {
    const marketFiles = [
      "hooks/useMarketData.ts",
      "lib/market/historical.ts",
      "app/api/market/candles/route.ts",
      "app/api/market/ticker/route.ts",
    ];

    for (const relPath of marketFiles) {
      const src = readProjectFile(relPath);
      expect(src.toLowerCase(), `${relPath} must not fall back to PAXGUSDT`).not.toContain(
        "paxgusdt"
      );
    }
  });

  it("configures 30-day sliding NextAuth JWT sessions without mutating NEXTAUTH_URL to ephemeral VERCEL_URL", () => {
    expect(authConfig.session?.maxAge).toBe(30 * 24 * 60 * 60);
    expect(authConfig.session?.updateAge).toBe(12 * 60 * 60);

    const authCfgSrc = readProjectFile("auth.config.ts");
    expect(authCfgSrc).not.toContain("process.env.VERCEL_URL");
  });

  it("syncs xauusd_logged_in cookie on GET /api/subscription/status so pre-existing sessions stay recognized", async () => {
    const { auth } = await import("@/auth");
    const { getUserSubscription } = await import("@/lib/subscription");
    const { GET } = await import("@/app/api/subscription/status/route");

    vi.mocked(auth).mockResolvedValueOnce({
      user: { id: "pro_user_1", email: "trader@example.com", role: "USER" },
    } as any);
    vi.mocked(getUserSubscription).mockResolvedValueOnce({
      isSubscribed: true,
      isExpired: false,
      status: "ACTIVE",
      planId: "monthly",
      previousPlanId: "monthly",
      planName: "Monthly Pro",
      currentPeriodEnd: new Date(Date.now() + 20 * 86400 * 1000),
      daysExpired: null,
      daysRemaining: 20,
    });

    const res = await GET();
    expect(res.status).toBe(200);
    const setCookieHeader = res.headers.get("set-cookie") || "";
    expect(setCookieHeader).toContain("xauusd_logged_in=1");

    const body = await res.json();
    expect(body.authenticated).toBe(true);
    expect(body.isSubscribed).toBe(true);
    expect(body.email).toBe("trader@example.com");
  });
});
