import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { getUserSubscription } from "@/lib/subscription";
import { prisma } from "@/lib/prisma";
import { fetchHistoricalCandles } from "@/lib/market/historical";
import { evaluateTradeSetup } from "@/lib/market/setup-engine";
import { checkRateLimit, extractClientIp } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

let cachedAnalysisEval: {
  evaluation: ReturnType<typeof evaluateTradeSetup>;
  expiresAt: number;
} | null = null;

export async function GET(req: NextRequest) {
  try {
    if (req?.headers) {
      const ip = extractClientIp(req.headers);
      const rl = checkRateLimit(`api:terminal-analysis:${ip}`, {
        limit: 12,
        windowMs: 60_000,
      });
      if (!rl.allowed) {
        return NextResponse.json(
          { error: "Rate limit exceeded. Please wait before retrying." },
          {
            status: 429,
            headers: {
              "Cache-Control": "no-store, max-age=0",
              "Retry-After": String(rl.retryAfterSeconds),
            },
          }
        );
      }
    }

    const session = await auth();
    const subInfo = await getUserSubscription(session?.user?.id, {
      email: session?.user?.email,
    });
    const isSubscribed = subInfo.isSubscribed;

    let evaluation: ReturnType<typeof evaluateTradeSetup>;
    if (cachedAnalysisEval && cachedAnalysisEval.expiresAt > Date.now()) {
      evaluation = cachedAnalysisEval.evaluation;
    } else {
      const candles = await fetchHistoricalCandles();
      evaluation = evaluateTradeSetup(candles, "1M");
      cachedAnalysisEval = {
        evaluation,
        expiresAt: Date.now() + 60_000,
      };
    }

    // Retrieve recent stored setups from database
    const recentSetups = await prisma.tradeSetup.findMany({
      orderBy: { createdAt: "desc" },
      take: 5,
    });

    // If active setup detected, optionally persist snapshot if none active
    if (evaluation.hasSetup && evaluation.setup) {
      const s = evaluation.setup;
      const latestDbSetup = recentSetups[0];
      const isRecent =
        latestDbSetup &&
        Date.now() - latestDbSetup.createdAt.getTime() < 300_000; // 5 min debounce

      if (!isRecent) {
        await prisma.tradeSetup.create({
          data: {
            symbol: s.symbol,
            timeframe: s.timeframe,
            direction: s.direction,
            entryMin: s.entryMin,
            entryMax: s.entryMax,
            stopLoss: s.stopLoss,
            takeProfit: s.takeProfit,
            riskReward: s.riskReward,
            score: s.score,
            rationale: s.rationale,
            status: "ACTIVE",
          },
        }).catch((err) => console.warn("Failed to persist trade setup snapshot:", err));
      }
    }

    // SERVER-ENFORCED PAYWALL SANITIZATION:
    // If not subscribed, mask exact trade setup numerical parameters
    if (!isSubscribed) {
      const gatedRationale = subInfo.isExpired
        ? "Your Pro subscription has expired and access has been paused. Please renew your plan to restore full trade setup boundaries, dynamic invalidation triggers, and 0.618 Fib targets."
        : "Upgrade to Institutional Clearance to unlock full trade setup boundaries, dynamic invalidation triggers, and 0.618 Fib targets.";

      return NextResponse.json(
        {
          isSubscribed: false,
          isExpired: subInfo.isExpired,
          subscriptionStatus: subInfo.status,
          currentPeriodEnd: subInfo.currentPeriodEnd
            ? subInfo.currentPeriodEnd.toISOString()
            : null,
          evaluation: {
            hasSetup: evaluation.hasSetup,
            neutralReason: evaluation.neutralReason,
            context: {
              trend: evaluation.context.trend,
              momentum: evaluation.context.momentum,
              volatilityRegime: evaluation.context.volatilityRegime,
              session: evaluation.context.session,
              // Conceal precise indicator parameters
              ema20: null,
              ema50: null,
              rsi: null,
              atr: null,
            },
            setup: evaluation.setup
              ? {
                  symbol: evaluation.setup.symbol,
                  timeframe: evaluation.setup.timeframe,
                  direction: evaluation.setup.direction,
                  score: evaluation.setup.score,
                  // Mask proprietary trade boundaries
                  entryMin: null,
                  entryMax: null,
                  stopLoss: null,
                  takeProfit: null,
                  riskReward: null,
                  rationale: gatedRationale,
                  conditionsMet: evaluation.setup.conditionsMet,
                  timestamp: evaluation.setup.timestamp,
                }
              : undefined,
          },
          recentSetups: recentSetups.map((s) => ({
            id: s.id,
            symbol: s.symbol,
            timeframe: s.timeframe,
            direction: s.direction,
            score: s.score,
            createdAt: s.createdAt,
            entryMin: null,
            entryMax: null,
            stopLoss: null,
            takeProfit: null,
          })),
        },
        { headers: { "Cache-Control": "no-store, max-age=0" } }
      );
    }

    // Full unmasked payload for verified subscribers
    return NextResponse.json(
      {
        isSubscribed: true,
        isExpired: false,
        subscriptionStatus: subInfo.status,
        currentPeriodEnd: subInfo.currentPeriodEnd
          ? subInfo.currentPeriodEnd.toISOString()
          : null,
        evaluation,
        recentSetups,
      },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (error) {
    console.error("Terminal analysis endpoint failure:", error);
    return NextResponse.json(
      { error: "Internal server error analyzing market telemetry." },
      { status: 500 }
    );
  }
}
