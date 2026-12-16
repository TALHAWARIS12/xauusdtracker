import { prisma } from "@/lib/prisma";

export interface MarketFeedProbeResult {
  status: "NOMINAL" | "DEGRADED" | "DOWN";
  source: string | null;
  spotPrice: number | null;
  latencyMs: number;
  checkedAt: string;
}

async function probeMarketFeed(): Promise<MarketFeedProbeResult> {
  const startedAt = Date.now();
  const endpoints: Array<{
    name: string;
    url: string;
    parsePrice: (data: any) => number | null;
  }> = [
    {
      name: "Binance Futures (XAUUSDT)",
      url: "https://fapi.binance.com/fapi/v1/ticker/price?symbol=XAUUSDT",
      parsePrice: (d) => {
        const p = Number.parseFloat(d?.price);
        return Number.isFinite(p) && p > 1000 ? p : null;
      },
    },
    {
      name: "Binance Vision (PAXGUSDT)",
      url: "https://data-api.binance.vision/api/v3/ticker/price?symbol=PAXGUSDT",
      parsePrice: (d) => {
        const p = Number.parseFloat(d?.price);
        return Number.isFinite(p) && p > 1000 ? p : null;
      },
    },
    {
      name: "Gold-API Spot (XAU)",
      url: "https://api.gold-api.com/price/XAU",
      parsePrice: (d) => {
        const p = Number.parseFloat(d?.price);
        return Number.isFinite(p) && p > 1000 ? p : null;
      },
    },
  ];

  for (let i = 0; i < endpoints.length; i++) {
    const ep = endpoints[i];
    try {
      const res = await fetch(ep.url, {
        cache: "no-store",
        signal: AbortSignal.timeout(2500),
      });
      if (res.ok) {
        const json = await res.json();
        const price = ep.parsePrice(json);
        if (price !== null) {
          return {
            status: i === 0 ? "NOMINAL" : "DEGRADED",
            source: ep.name,
            spotPrice: Number(price.toFixed(2)),
            latencyMs: Date.now() - startedAt,
            checkedAt: new Date().toISOString(),
          };
        }
      }
    } catch {
      // Try next upstream fallback
    }
  }

  return {
    status: "DOWN",
    source: null,
    spotPrice: null,
    latencyMs: Date.now() - startedAt,
    checkedAt: new Date().toISOString(),
  };
}

export async function getSystemHealthStatus(options?: {
  probeUpstreamFeed?: boolean;
}) {
  const checkedAt = new Date();
  const oneDayAgo = new Date(checkedAt.getTime() - 24 * 60 * 60 * 1000);

  // 1. Live Database Health & Latency Probe
  const dbStart = Date.now();
  let dbStatus: "NOMINAL" | "DEGRADED" | "DOWN" = "NOMINAL";
  let dbLatencyMs = 0;
  let overdueActiveSubs = 0;
  let pendingManualPayments = 0;
  let failedPaymentsLast24h = 0;
  let activeTradeSetups = 0;
  let suspendedUsersCount = 0;

  try {
    await prisma.$queryRaw`SELECT 1`;
    dbLatencyMs = Date.now() - dbStart;
    if (dbLatencyMs > 1500) {
      dbStatus = "DEGRADED";
    }

    const [overdue, pendingPaybill, failed24h, activeSetups, suspended] =
      await Promise.all([
        prisma.subscription.count({
          where: { status: "ACTIVE", currentPeriodEnd: { lte: checkedAt } },
        }),
        prisma.payment.count({
          where: { status: "PENDING", provider: { in: ["PAYBILL", "MANUAL"] } },
        }),
        prisma.payment.count({
          where: { status: "FAILED", createdAt: { gte: oneDayAgo } },
        }),
        prisma.tradeSetup.count({
          where: { symbol: "XAUUSD", status: "ACTIVE" },
        }),
        prisma.user.count({
          where: { status: "SUSPENDED" },
        }),
      ]);

    overdueActiveSubs = overdue;
    pendingManualPayments = pendingPaybill;
    failedPaymentsLast24h = failed24h;
    activeTradeSetups = activeSetups;
    suspendedUsersCount = suspended;
  } catch (err) {
    console.error("[admin-health] Database probe error:", err);
    dbStatus = "DOWN";
    dbLatencyMs = Date.now() - dbStart;
  }

  // 2. Live Market Data Feed Probe
  const marketFeed =
    options?.probeUpstreamFeed === false
      ? {
          status: "DEGRADED" as const,
          source: "Probe skipped",
          spotPrice: null,
          latencyMs: 0,
          checkedAt: checkedAt.toISOString(),
        }
      : await probeMarketFeed();

  // 3. Integration Configuration Audit (boolean presence checks ONLY — never exposes secret values)
  const integrations = {
    authSecretConfigured: Boolean(
      process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET
    ),
    nowpayments: {
      apiKeyConfigured: Boolean(process.env.NOWPAYMENTS_API_KEY?.trim()),
      ipnSecretConfigured: Boolean(process.env.NOWPAYMENTS_IPN_SECRET?.trim()),
    },
    intasend: {
      publishableKeyConfigured: Boolean(
        process.env.INTASEND_PUBLISHABLE_KEY?.trim() ||
          process.env.NEXT_PUBLIC_INTASEND_PUBLISHABLE_KEY?.trim()
      ),
      secretKeyConfigured: Boolean(process.env.INTASEND_SECRET_KEY?.trim()),
      challengeConfigured: Boolean(process.env.INTASEND_CHALLENGE?.trim()),
    },
    paystack: {
      secretKeyConfigured: Boolean(process.env.PAYSTACK_SECRET_KEY?.trim()),
      publicKeyConfigured: Boolean(
        process.env.NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY?.trim()
      ),
    },
    paybillManual: {
      enabled: true,
    },
  };

  // 4. Actionable Operational Alerts
  const alerts: Array<{
    severity: "INFO" | "WARNING" | "CRITICAL";
    code: string;
    message: string;
  }> = [];

  if (dbStatus === "DOWN") {
    alerts.push({
      severity: "CRITICAL",
      code: "DATABASE_UNREACHABLE",
      message: "PostgreSQL database health check failed.",
    });
  } else if (dbStatus === "DEGRADED") {
    alerts.push({
      severity: "WARNING",
      code: "DATABASE_HIGH_LATENCY",
      message: `Database ping latency is elevated (${dbLatencyMs}ms).`,
    });
  }

  if (marketFeed.status === "DOWN") {
    alerts.push({
      severity: "CRITICAL",
      code: "MARKET_FEED_DOWN",
      message: "All upstream XAUUSD market data feeds failed to respond.",
    });
  } else if (marketFeed.status === "DEGRADED") {
    alerts.push({
      severity: "WARNING",
      code: "MARKET_FEED_FALLBACK",
      message: `Primary market feed unavailable; serving via fallback (${marketFeed.source}).`,
    });
  }

  if (pendingManualPayments > 0) {
    alerts.push({
      severity: "WARNING",
      code: "PENDING_MANUAL_PAYMENTS",
      message: `${pendingManualPayments} manual Paybill payment(s) awaiting admin verification.`,
    });
  }

  if (overdueActiveSubs > 0) {
    alerts.push({
      severity: "WARNING",
      code: "OVERDUE_ACTIVE_SUBSCRIPTIONS",
      message: `${overdueActiveSubs} subscription(s) are still marked ACTIVE past their expiry date. Run subscription reconciliation.`,
    });
  }

  if (!integrations.authSecretConfigured) {
    alerts.push({
      severity: "CRITICAL",
      code: "AUTH_SECRET_MISSING",
      message: "AUTH_SECRET / NEXTAUTH_SECRET environment variable is not set.",
    });
  }

  const overallStatus: "NOMINAL" | "DEGRADED" | "DOWN" =
    dbStatus === "DOWN"
      ? "DOWN"
      : dbStatus === "DEGRADED" || marketFeed.status !== "NOMINAL"
      ? "DEGRADED"
      : "NOMINAL";

  return {
    overallStatus,
    checkedAt: checkedAt.toISOString(),
    database: {
      status: dbStatus,
      latencyMs: dbLatencyMs,
    },
    marketFeed,
    integrations,
    operationalCounters: {
      overdueActiveSubscriptions: overdueActiveSubs,
      pendingManualPayments,
      failedPaymentsLast24h,
      activeTradeSetups,
      suspendedUsers: suspendedUsersCount,
    },
    alerts,
  };
}
