"use client";

import { useState, useMemo, useEffect, useRef } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { CandlestickChart, Crown, Lock, Sparkles, Shield, EyeOff } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useMarketData } from "@/hooks/useMarketData";
import { deriveTerminalModel } from "@/lib/market/terminal-model";
import { aggregateCandles } from "@/lib/market/historical";
import { evaluateTradeSetup } from "@/lib/market/setup-engine";
import { evaluateMarketContext } from "@/lib/market/indicators";
import { GoldSpotCard } from "@/components/market/GoldSpotCard";
import { MarketContextPanel } from "@/components/dashboard/MarketContextPanel";
import { OrderBookDepth } from "@/components/dashboard/OrderBookDepth";
import { TradeSetupCard } from "@/components/dashboard/TradeSetupCard";
import { RiskRewardCalculator } from "@/components/dashboard/RiskRewardCalculator";
import { MarketPressureCards } from "@/components/dashboard/MarketPressureCards";
import { PositionFlowTable } from "@/components/dashboard/PositionFlowTable";
import { PaymentSuccessModal } from "@/components/dashboard/PaymentSuccessModal";
import { PaywallGateOverlay } from "@/components/dashboard/PaywallGateOverlay";
import { CopytradeBanner } from "@/components/broker/CopytradeButton";
import { OnboardingTour } from "@/components/onboarding/OnboardingTour";
import type { OnboardingLiveSnapshot } from "@/components/onboarding/OnboardingStepContent";
import type { ChartPriceLines } from "@/components/dashboard/TradingChart";

const TradingChart = dynamic(() => import("@/components/dashboard/TradingChart"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full min-h-[420px] w-full items-center justify-center text-sm text-slate-400">
      Loading interactive chart engine…
    </div>
  ),
});

interface DashboardClientProps {
  initialSubscribed: boolean;
  userEmail?: string | null;
  userId?: string | null;
}

type TimeframeOption = "1M" | "5M" | "15M";

const SESSION_LABELS: Record<"ASIAN" | "LONDON" | "NEW_YORK" | "LONDON_NY_OVERLAP", string> = {
  ASIAN: "Asian Session",
  LONDON: "London Session",
  NEW_YORK: "New York Session",
  LONDON_NY_OVERLAP: "London / New York Overlap",
};

export function DashboardClient({ initialSubscribed, userEmail, userId = null }: DashboardClientProps) {
  const searchParams = useSearchParams();
  const paymentParam = searchParams.get("payment");

  // Subscription state strictly initialized from database
  const isSubscribed = initialSubscribed;
  const [showSuccessModal, setShowSuccessModal] = useState<boolean>(false);
  const [timeframe, setTimeframe] = useState<TimeframeOption>("1M");

  const market = useMarketData(timeframe);

  // Clean up any stale test cookies/storage and handle payment success redirect modal
  useEffect(() => {
    if (typeof window !== "undefined") {
      localStorage.removeItem("sandbox_pro");
      document.cookie = "sandbox_pro=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
      document.cookie = "pro_access=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
    }

    if (paymentParam === "success") {
      // STRICT GATE: Never show Payment Confirmed modal unless user holds active database subscription
      if (isSubscribed) {
        setShowSuccessModal(true);
      }
      if (typeof window !== "undefined") {
        window.history.replaceState({}, "", "/dashboard");
      }
    }
  }, [paymentParam, isSubscribed]);

  // Active candles for selected timeframe (150 candles loaded directly per timeframe)
  const activeCandles = market.candles;

  // Derive model with data gating
  const model = useMemo(
    () => deriveTerminalModel(market, isSubscribed),
    [market, isSubscribed]
  );

  // Rule-based trade setup evaluation & market context
  const setupEvaluation = useMemo(
    () => evaluateTradeSetup(activeCandles, timeframe),
    [activeCandles, timeframe]
  );

  const marketContext = useMemo(
    () => evaluateMarketContext(activeCandles),
    [activeCandles]
  );

  const l = model.lines;
  const lines = useMemo<ChartPriceLines | null>(
    () =>
      isSubscribed && l
        ? {
            buyerTP: l.buyerTP,
            sellerSL: l.sellerSL,
            buyerSL: l.buyerSL,
            sellerTP: l.sellerTP,
          }
        : null,
    [isSubscribed, l]
  );

  // Live snapshot ref read by the onboarding tour without triggering tour re-renders on every tick.
  const onboardingLiveRef = useRef<OnboardingLiveSnapshot | null>(null);
  const buyRatio = market.orderFlow ? market.orderFlow.buyRatio : model.buyers.share;
  const sellRatio = market.orderFlow ? market.orderFlow.sellRatio : model.sellers.share;
  onboardingLiveRef.current = {
    isSubscribed,
    timeframe,
    trend: marketContext.trend,
    momentum: marketContext.momentum,
    volatility: marketContext.volatilityRegime,
    sessionLabel: SESSION_LABELS[marketContext.session.sessionName],
    sessionPeak: marketContext.session.isPeakVolume,
    buyPct: Math.min(100, Math.max(0, buyRatio * 100)),
    sellPct: Math.min(100, Math.max(0, sellRatio * 100)),
    flowFromLiveTrades: Boolean(market.orderFlow),
    wsStatus: market.wsStatus,
    connectionMode: market.connectionMode,
    lastUpdated: market.lastUpdated,
    hasLiveBook: Boolean(market.orderBook?.bids?.length && market.orderBook?.asks?.length),
    hasSetup: Boolean(setupEvaluation?.hasSetup),
  };

  return (
    <div className="container-app py-8 space-y-8">
      <h1 className="sr-only">Live XAU/USD Gold Market Dashboard</h1>
      {/* Paywall status & upgrade banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4">
        <div className="flex items-center gap-3">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
              isSubscribed
                ? "bg-gradient-to-r from-gold-300/20 to-gold-500/10 text-gold-200 border border-gold-300/30"
                : "bg-bear-400/10 text-bear-300 border border-bear-400/30"
            }`}
          >
            {isSubscribed ? <Crown className="h-3.5 w-3.5 text-gold-300" /> : <Lock className="h-3.5 w-3.5 text-bear-300" />}
            {isSubscribed ? "PRO ACTIVE (ALL FEATURES UNLOCKED)" : "FREEMIUM PREVIEW (GATED VIEW)"}
          </span>
          <span className="text-xs text-slate-400 hidden md:inline">
            {isSubscribed
              ? "Viewing unthrottled real-time order books, signals & depth charts."
              : "Detailed order book depth, liquidation pools and signals are locked. Subscribe to unlock full clearance."}
          </span>
        </div>

        {/* Action button */}
        {isSubscribed ? (
          <Link
            href="/account"
            className="btn-secondary text-xs py-1.5 px-3 self-start sm:self-auto flex items-center gap-1.5"
            title="Manage your subscription and billing details"
            id="manage-sub-btn"
          >
            <Shield className="h-3.5 w-3.5 text-gold-300" />
            <span>Manage Clearance</span>
          </Link>
        ) : (
          <Link
            href="/pricing"
            className="btn-primary text-xs py-1.5 px-3.5 self-start sm:self-auto shadow-gold flex items-center gap-1.5"
            title="Unlock unthrottled market intelligence and signals"
            id="dashboard-unlock-pro-btn"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Unlock Pro Clearance</span>
          </Link>
        )}
      </div>

      {/* Official Partner Broker Copytrade Banner (visible to all users, including paid Pro members) */}
      <CopytradeBanner
        id="dashboard-copytrade-banner"
        buttonId="dashboard-copytrade-btn"
      />

      {/* Prominent Gold Spot Widget */}
      <GoldSpotCard market={market} isPro={isSubscribed} />

      {/* Restored Institutional Participant & Volume Flow Pressure Analytics */}
      <MarketPressureCards
        buyers={model.buyers}
        sellers={model.sellers}
        orderFlow={market.orderFlow}
        stats24h={market.stats24h}
        isSubscribed={isSubscribed}
      />

      {/* Market Context Panel */}
      <MarketContextPanel context={marketContext} isSubscribed={isSubscribed} />

      {/* Chart (2/3) + Order Book Depth (1/3) Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Candlestick Chart */}
        <section
          aria-label="Gold Price Action Chart"
          className="card relative lg:col-span-2 flex flex-col overflow-hidden"
          id="candlestick-chart-section"
          data-onboarding="price-chart"
        >
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] bg-white/[0.02] px-5 py-3.5">
            <div className="flex items-center gap-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gold-400/10 text-gold-300">
                <CandlestickChart className="h-4 w-4" />
              </div>
              <h2 className="text-sm font-semibold text-white">XAU/USD Candlestick Chart</h2>

              {/* Timeframe selector */}
              <div
                className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.02] p-1"
                data-onboarding="chart-timeframe"
              >
                {(["1M", "5M", "15M"] as TimeframeOption[]).map((tf) => (
                  <button
                    key={tf}
                    type="button"
                    onClick={() => setTimeframe(tf)}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                      timeframe === tf
                        ? "bg-gold-400 text-ink-950 shadow-gold"
                        : "text-slate-400 hover:text-white"
                    }`}
                  >
                    {tf}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-3 text-xs text-slate-400">
              {isSubscribed ? (
                <span className="flex items-center gap-1.5 text-bull-300">
                  <span className="h-2 w-2 rounded-full bg-bull-400" />
                  Real-Time Targets Active
                </span>
              ) : (
                <span className="text-slate-400">Standard Candles</span>
              )}
            </div>
          </header>

          <div className="relative h-[420px] lg:h-[480px] p-2">
            <TradingChart candles={activeCandles} lines={lines} timeframe={timeframe} />
            {/* Free Mode Subtle Micro-Chart Paywall overlay */}
            {!isSubscribed && (
              <div className="absolute bottom-4 right-4 z-20">
                <div className="rounded-xl border border-gold-300/30 bg-ink-950/85 p-3.5 backdrop-blur-md shadow-glow max-w-xs space-y-1.5 text-xs">
                  <span className="font-semibold text-gold-300 flex items-center gap-1.5">
                    <Crown className="h-3.5 w-3.5" />
                    Proprietary Target Lines
                  </span>
                  <p className="text-slate-400 text-[11px] leading-relaxed">
                    Fibonacci 0.618 expansions & institutional stop hunts are hidden on the free plan.
                  </p>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Order Book Depth Panel (1/3) */}
        <div className="lg:col-span-1 min-h-[420px]">
          <OrderBookDepth
            rows={model.depth}
            currentPrice={market.currentPrice}
            isSubscribed={isSubscribed}
            orderBook={market.orderBook}
          />
        </div>
      </div>

      {/* Rule-Based Trade Setup Signals */}
      <TradeSetupCard evaluation={setupEvaluation} isSubscribed={isSubscribed} />

      {/* Risk / Reward & Position Sizing Calculator */}
      <RiskRewardCalculator currentPrice={market.currentPrice} />

      {/* Institutional Position Flow Breakdown Table */}
      <PositionFlowTable
        rows={model.positions}
        isSubscribed={isSubscribed}
        currentPrice={market.currentPrice}
      />

      {/* Payment Success Modal */}
      <PaymentSuccessModal
        isOpen={showSuccessModal}
        onClose={() => setShowSuccessModal(false)}
      />

      {/* Interactive Dashboard Onboarding Tour */}
      <OnboardingTour
        userId={userId}
        ready={model.ready}
        blocked={showSuccessModal}
        isSubscribed={isSubscribed}
        timeframe={timeframe}
        onSetTimeframe={setTimeframe}
        liveRef={onboardingLiveRef}
      />
    </div>
  );
}
