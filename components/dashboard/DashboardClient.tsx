"use client";

import { useState, useMemo, useEffect, useRef, useCallback } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CandlestickChart,
  Clock,
  CreditCard,
  Crown,
  Lock,
  LogIn,
  RefreshCw,
  Sparkles,
  Shield,
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useMarketData } from "@/hooks/useMarketData";
import {
  getClientSubscriptionSnapshot,
  hasLoggedInCookie,
  hydrateClientSubscription,
  refreshClientSubscription,
  shouldVerifySessionOnClient,
  subscribeClientSubscription,
} from "@/hooks/useClientSubscription";
import { deriveTerminalModel } from "@/lib/market/terminal-model";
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
import { SubscriptionExpiredModal } from "@/components/dashboard/SubscriptionExpiredModal";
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
  initialExpired?: boolean;
  initialPlanId?: string | null;
  initialPlanName?: string | null;
  initialPreviousPlanId?: string | null;
  initialPeriodEnd?: string | null;
  initialDaysExpired?: number | null;
  initialDaysRemaining?: number | null;
  userEmail?: string | null;
  userId?: string | null;
  userRole?: "USER" | "ADMIN" | null;
}

type TimeframeOption = "1M" | "5M" | "15M";

const SESSION_LABELS: Record<"ASIAN" | "LONDON" | "NEW_YORK" | "LONDON_NY_OVERLAP", string> = {
  ASIAN: "Asian Session",
  LONDON: "London Session",
  NEW_YORK: "New York Session",
  LONDON_NY_OVERLAP: "London / New York Overlap",
};

const EXPIRED_MODAL_DISMISS_KEY = "xauusd_expired_modal_dismissed_v1";

function formatShortDate(iso?: string | null): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function DashboardClient({
  initialSubscribed,
  initialExpired = false,
  initialPlanId = null,
  initialPlanName = null,
  initialPreviousPlanId = null,
  initialPeriodEnd = null,
  initialDaysExpired = null,
  initialDaysRemaining = null,
  userEmail,
  userId = null,
  userRole = null,
}: DashboardClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const paymentParam = searchParams.get("payment");

  // Auth & subscription state initialized strictly from database and kept fresh in real time
  const [currentUserId, setCurrentUserId] = useState<string | null>(userId);
  const [currentUserEmail, setCurrentUserEmail] = useState<string | null>(
    userEmail ?? null
  );
  const [isSubscribed, setIsSubscribed] = useState<boolean>(initialSubscribed);
  const [isExpired, setIsExpired] = useState<boolean>(initialExpired);
  const [planName, setPlanName] = useState<string | null>(initialPlanName);
  const [previousPlanId, setPreviousPlanId] = useState<string | null>(
    initialPreviousPlanId
  );
  const [periodEndIso, setPeriodEndIso] = useState<string | null>(initialPeriodEnd);
  const [daysExpired, setDaysExpired] = useState<number | null>(initialDaysExpired);
  const [daysRemaining, setDaysRemaining] = useState<number | null>(
    initialDaysRemaining
  );
  const [isSyncingAccess, setIsSyncingAccess] = useState<boolean>(false);
  const [syncNotice, setSyncNotice] = useState<{
    tone: "info" | "success";
    text: string;
  } | null>(null);

  const [showSuccessModal, setShowSuccessModal] = useState<boolean>(false);
  const [showExpiredModal, setShowExpiredModal] = useState<boolean>(false);
  const [timeframe, setTimeframe] = useState<TimeframeOption>("1M");

  const market = useMarketData(timeframe);

  const expiredDateLabel = useMemo(() => formatShortDate(periodEndIso), [periodEndIso]);
  const renewPlanKey = previousPlanId === "yearly" ? "yearly" : "monthly";
  const renewHref = `/checkout?plan=${renewPlanKey}&renew=1`;

  const isSubscribedRef = useRef<boolean>(isSubscribed);
  isSubscribedRef.current = isSubscribed;

  // Keep local state synchronized whenever Server Component props update (e.g. router.refresh())
  useEffect(() => {
    setCurrentUserId(userId ?? null);
    setCurrentUserEmail(userEmail ?? null);
    setIsSubscribed(initialSubscribed);
    setIsExpired(initialExpired);
    setPlanName(initialPlanName);
    setPreviousPlanId(initialPreviousPlanId);
    setPeriodEndIso(initialPeriodEnd);
    setDaysExpired(initialDaysExpired);
    setDaysRemaining(initialDaysRemaining);
  }, [
    userId,
    userEmail,
    initialSubscribed,
    initialExpired,
    initialPlanName,
    initialPreviousPlanId,
    initialPeriodEnd,
    initialDaysExpired,
    initialDaysRemaining,
  ]);

  // Seed shared client subscription store from Server Component props (0 extra API calls)
  useEffect(() => {
    hydrateClientSubscription({
      authenticated: Boolean(userId || userEmail),
      userId: userId ?? null,
      email: userEmail ?? null,
      role: userRole ?? (userId ? "USER" : null),
      isSubscribed: initialSubscribed,
      isExpired: initialExpired,
      status: initialSubscribed ? "ACTIVE" : initialExpired ? "EXPIRED" : "INACTIVE",
      planId: initialPlanId,
      planName: initialPlanName,
      previousPlanId: initialPreviousPlanId,
      currentPeriodEnd: initialPeriodEnd,
      daysExpired: initialDaysExpired,
      daysRemaining: initialDaysRemaining,
    });
  }, [
    userId,
    userEmail,
    userRole,
    initialSubscribed,
    initialExpired,
    initialPlanId,
    initialPlanName,
    initialPreviousPlanId,
    initialPeriodEnd,
    initialDaysExpired,
    initialDaysRemaining,
  ]);

  // Stay in lockstep with the shared client subscription store across all components
  useEffect(() => {
    return subscribeClientSubscription(() => {
      const snap = getClientSubscriptionSnapshot();
      if (!snap.loaded) return;
      const wasSubscribed = isSubscribedRef.current;
      setCurrentUserId(snap.authenticated ? snap.userId : null);
      setCurrentUserEmail(snap.authenticated ? snap.email : null);
      setIsSubscribed(Boolean(snap.authenticated && snap.isSubscribed));
      setIsExpired(Boolean(snap.authenticated && snap.isExpired));
      setPlanName(snap.planName ?? null);
      setPreviousPlanId(snap.previousPlanId ?? null);
      setPeriodEndIso(snap.currentPeriodEnd ?? null);
      setDaysExpired(snap.daysExpired ?? null);
      setDaysRemaining(snap.daysRemaining ?? null);

      if (wasSubscribed && !snap.isSubscribed && snap.isExpired) {
        setShowExpiredModal(true);
      }
    });
  }, []);

  // Sync live subscription status via shared deduplicated store (visibility-aware)
  const refreshSubscriptionStatus = useCallback(
    async (force = false) => {
      if (
        !force &&
        typeof document !== "undefined" &&
        document.visibilityState !== "visible"
      ) {
        return null;
      }

      const data = await refreshClientSubscription({ force });
      const wasSubscribed = isSubscribedRef.current;

      setCurrentUserId(data.authenticated ? data.userId : null);
      setCurrentUserEmail(data.authenticated ? data.email : null);
      setIsSubscribed(Boolean(data.authenticated && data.isSubscribed));
      setIsExpired(Boolean(data.authenticated && data.isExpired));
      setPlanName(data.planName ?? null);
      setPreviousPlanId(data.previousPlanId ?? null);
      setPeriodEndIso(data.currentPeriodEnd ?? null);
      setDaysExpired(data.daysExpired ?? null);
      setDaysRemaining(data.daysRemaining ?? null);

      if (wasSubscribed && !data.isSubscribed && data.isExpired) {
        setShowExpiredModal(true);
      }

      return data;
    },
    []
  );

  // If SSR rendered unauthenticated but browser holds a live session cookie, verify immediately once
  useEffect(() => {
    if (!userId && (hasLoggedInCookie() || shouldVerifySessionOnClient())) {
      void refreshSubscriptionStatus(true);
    }
  }, [userId, refreshSubscriptionStatus]);

  // One-click live database re-check for signed-in users waiting on activation
  const handleSyncAccess = async () => {
    setIsSyncingAccess(true);
    setSyncNotice(null);
    try {
      const data = await refreshSubscriptionStatus(true);
      router.refresh();
      if (data?.authenticated && data.isSubscribed) {
        setSyncNotice({
          tone: "success",
          text: `Pro clearance verified for ${data.email || "your account"}. All features are unlocked.`,
        });
      } else if (data?.authenticated && data.isExpired) {
        setSyncNotice({
          tone: "info",
          text: `Subscription for ${data.email || "this account"} has expired. Please renew to restore Pro access.`,
        });
      } else if (data?.authenticated) {
        setSyncNotice({
          tone: "info",
          text: `No active Pro subscription found on ${data.email || "this account"}. If you paid under a different email, sign out and sign in with that email.`,
        });
      } else {
        setSyncNotice({
          tone: "info",
          text: "You are not currently signed in. Please sign in with your Pro account email.",
        });
      }
    } finally {
      setIsSyncingAccess(false);
    }
  };

  // Show expired modal once per browser session when landing on dashboard with an expired subscription
  useEffect(() => {
    if (!isSubscribed && isExpired && paymentParam !== "success") {
      try {
        const dismissedKey = `${EXPIRED_MODAL_DISMISS_KEY}:${currentUserId || "anon"}:${periodEndIso || ""}`;
        const alreadyDismissed =
          typeof window !== "undefined" &&
          window.sessionStorage.getItem(dismissedKey) === "1";
        if (!alreadyDismissed) {
          setShowExpiredModal(true);
        }
      } catch {
        setShowExpiredModal(true);
      }
    }
  }, [isSubscribed, isExpired, paymentParam, currentUserId, periodEndIso]);

  const handleDismissExpiredModal = () => {
    setShowExpiredModal(false);
    try {
      const dismissedKey = `${EXPIRED_MODAL_DISMISS_KEY}:${currentUserId || "anon"}:${periodEndIso || ""}`;
      if (typeof window !== "undefined") {
        window.sessionStorage.setItem(dismissedKey, "1");
      }
    } catch {}
  };

  // Re-verify subscription when tab regains focus, periodically while visible, and right at expiry timestamp
  useEffect(() => {
    if (!currentUserId) return;

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void refreshSubscriptionStatus(false);
      }
    };
    const handleFocus = () => {
      if (!isSubscribedRef.current) {
        void refreshSubscriptionStatus(false);
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("focus", handleFocus);

    const pollInterval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refreshSubscriptionStatus(false);
      }
    }, isSubscribed ? 5 * 60 * 1000 : 60 * 1000);

    let expiryTimeout: number | undefined;
    if (isSubscribed && periodEndIso) {
      const msUntilExpiry = new Date(periodEndIso).getTime() - Date.now();
      if (msUntilExpiry > 0 && msUntilExpiry < 24 * 60 * 60 * 1000) {
        expiryTimeout = window.setTimeout(
          () => void refreshSubscriptionStatus(true),
          msUntilExpiry + 1500
        );
      }
    }

    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("focus", handleFocus);
      window.clearInterval(pollInterval);
      if (expiryTimeout) window.clearTimeout(expiryTimeout);
    };
  }, [currentUserId, isSubscribed, periodEndIso, refreshSubscriptionStatus]);

  // Clean up any stale test cookies/storage and handle payment success redirect modal
  useEffect(() => {
    if (typeof window !== "undefined") {
      localStorage.removeItem("sandbox_pro");
      document.cookie = "sandbox_pro=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
      document.cookie = "pro_access=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
    }

    if (paymentParam === "success") {
      void (async () => {
        const fresh = isSubscribed ? null : await refreshSubscriptionStatus(true);
        if (isSubscribed || fresh?.isSubscribed) {
          setShowSuccessModal(true);
        }
        if (typeof window !== "undefined") {
          window.history.replaceState({}, "", "/dashboard");
        }
      })();
    }
  }, [paymentParam, isSubscribed, refreshSubscriptionStatus]);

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

      {/* Subscription Status / Expired Renewal Banner */}
      {!isSubscribed && isExpired ? (
        <div
          id="dashboard-subscription-expired-banner"
          role="alert"
          className="rounded-2xl border border-bear-400/45 bg-gradient-to-r from-bear-500/15 via-ink-900/95 to-gold-500/10 p-5 shadow-[0_0_30px_rgba(248,113,113,0.12)] flex flex-col lg:flex-row lg:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-bear-400/40 bg-bear-500/15 text-bear-300">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-bear-400/40 bg-bear-500/20 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-bear-200">
                  <Lock className="h-3 w-3" />
                  SUBSCRIPTION EXPIRED · ACCESS REVOKED
                </span>
                {expiredDateLabel && (
                  <span className="text-[11px] font-mono text-bear-300">
                    Expired on {expiredDateLabel}
                    {daysExpired ? ` (${daysExpired}d ago)` : ""}
                  </span>
                )}
              </div>
              <p className="text-sm font-semibold text-white">
                Your {planName || "Pro"} subscription has ended. Please pay to renew and restore full Pro access.
              </p>
              <p className="text-xs text-slate-300 leading-relaxed">
                Real-time L2 order book depth, algorithmic liquidity pools, Fibonacci targets, and trade signals are locked until renewal payment is completed via M-Pesa Paybill (985050) or Crypto.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Link
              href={renewHref}
              className="btn-primary text-xs py-2.5 px-4 font-bold shadow-gold flex items-center gap-1.5"
              id="dashboard-renew-now-btn"
            >
              <CreditCard className="h-4 w-4" />
              <span>Pay &amp; Renew Pro Now</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <Link
              href="/pricing"
              className="btn-secondary text-xs py-2.5 px-3.5 font-semibold"
              id="dashboard-expired-view-plans-btn"
            >
              View Plans
            </Link>
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4">
            <div className="flex flex-wrap items-center gap-3">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                  isSubscribed
                    ? "bg-gradient-to-r from-gold-300/20 to-gold-500/10 text-gold-200 border border-gold-300/30"
                    : "bg-bear-400/10 text-bear-300 border border-bear-400/30"
                }`}
              >
                {isSubscribed ? (
                  <Crown className="h-3.5 w-3.5 text-gold-300" />
                ) : (
                  <Lock className="h-3.5 w-3.5 text-bear-300" />
                )}
                {isSubscribed
                  ? "PRO ACTIVE (ALL FEATURES UNLOCKED)"
                  : !currentUserId
                  ? "FREEMIUM PREVIEW · NOT SIGNED IN"
                  : "FREEMIUM PREVIEW (GATED VIEW)"}
              </span>
              {isSubscribed && daysRemaining !== null && daysRemaining <= 3 ? (
                <span className="inline-flex items-center gap-1.5 text-xs text-gold-300 font-medium">
                  <Clock className="h-3.5 w-3.5" />
                  Expires in {daysRemaining} day{daysRemaining === 1 ? "" : "s"}
                  {expiredDateLabel ? ` (${expiredDateLabel})` : ""} — renew early to avoid interruption.
                </span>
              ) : isSubscribed ? (
                <span className="text-xs text-slate-400 hidden md:inline">
                  Viewing unthrottled real-time order books, signals &amp; depth charts
                  {currentUserEmail ? ` · ${currentUserEmail}` : ""}.
                </span>
              ) : !currentUserId ? (
                <span className="text-xs text-slate-300">
                  Already have a Pro subscription? Sign in with your account email to unlock full access immediately.
                </span>
              ) : (
                <span className="text-xs text-slate-400">
                  Signed in as <strong className="text-slate-200">{currentUserEmail}</strong> · Order book depth, liquidity pools &amp; signals require Pro clearance.
                </span>
              )}
            </div>

            {/* Action buttons */}
            {isSubscribed ? (
              <div className="flex items-center gap-2 self-start sm:self-auto">
                {daysRemaining !== null && daysRemaining <= 3 && (
                  <Link
                    href={renewHref}
                    className="btn-primary text-xs py-1.5 px-3 shadow-gold flex items-center gap-1.5"
                    id="dashboard-renew-early-btn"
                  >
                    <CreditCard className="h-3.5 w-3.5" />
                    <span>Renew Early</span>
                  </Link>
                )}
                <Link
                  href="/account"
                  className="btn-secondary text-xs py-1.5 px-3 flex items-center gap-1.5"
                  title="Manage your subscription and billing details"
                  id="manage-sub-btn"
                >
                  <Shield className="h-3.5 w-3.5 text-gold-300" />
                  <span>Manage Clearance</span>
                </Link>
              </div>
            ) : !currentUserId ? (
              <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
                <Link
                  href="/login?callbackUrl=/dashboard"
                  className="btn-secondary text-xs py-1.5 px-3.5 border-gold-300/40 text-gold-200 hover:text-white flex items-center gap-1.5"
                  id="dashboard-signin-pro-btn"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  <span>Sign In (Pro)</span>
                </Link>
                <Link
                  href="/pricing"
                  className="btn-primary text-xs py-1.5 px-3.5 shadow-gold flex items-center gap-1.5"
                  title="Unlock unthrottled market intelligence and signals"
                  id="dashboard-unlock-pro-btn"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Unlock Pro Clearance</span>
                </Link>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
                <button
                  type="button"
                  onClick={handleSyncAccess}
                  disabled={isSyncingAccess}
                  className="btn-secondary text-xs py-1.5 px-3 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  title="Re-check your live Pro subscription status from the database"
                  id="dashboard-sync-access-btn"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 text-gold-300 ${
                      isSyncingAccess ? "animate-spin" : ""
                    }`}
                  />
                  <span>{isSyncingAccess ? "Checking..." : "Sync Pro Access"}</span>
                </button>
                <Link
                  href="/pricing"
                  className="btn-primary text-xs py-1.5 px-3.5 shadow-gold flex items-center gap-1.5"
                  title="Unlock unthrottled market intelligence and signals"
                  id="dashboard-unlock-pro-btn"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Unlock Pro Clearance</span>
                </Link>
              </div>
            )}
          </div>

          {syncNotice && (
            <div
              role="status"
              className={`rounded-xl border px-4 py-2.5 text-xs flex items-center justify-between gap-3 ${
                syncNotice.tone === "success"
                  ? "border-bull-400/35 bg-bull-500/10 text-bull-200"
                  : "border-gold-400/35 bg-gold-500/10 text-gold-100"
              }`}
              id="dashboard-sync-notice"
            >
              <span>{syncNotice.text}</span>
              <button
                type="button"
                onClick={() => setSyncNotice(null)}
                className="text-[11px] opacity-75 hover:opacity-100 cursor-pointer shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}
        </div>
      )}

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
            {/* Free / Expired Mode Subtle Micro-Chart Paywall overlay */}
            {!isSubscribed && (
              <div className="absolute bottom-4 right-4 z-20">
                <div
                  className={`rounded-xl border bg-ink-950/85 p-3.5 backdrop-blur-md shadow-glow max-w-xs space-y-1.5 text-xs ${
                    isExpired ? "border-bear-400/40" : "border-gold-300/30"
                  }`}
                >
                  <span
                    className={`font-semibold flex items-center gap-1.5 ${
                      isExpired ? "text-bear-300" : "text-gold-300"
                    }`}
                  >
                    {isExpired ? (
                      <AlertTriangle className="h-3.5 w-3.5" />
                    ) : (
                      <Crown className="h-3.5 w-3.5" />
                    )}
                    {isExpired ? "Target Lines Paused (Expired)" : "Proprietary Target Lines"}
                  </span>
                  <p className="text-slate-400 text-[11px] leading-relaxed">
                    {isExpired
                      ? "Your Pro plan expired. Renew payment to restore Fibonacci 0.618 expansions and stop-hunt lines."
                      : "Fibonacci 0.618 expansions & institutional stop hunts are hidden on the free plan."}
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
            isAuthenticated={Boolean(currentUserId)}
            isExpired={isExpired}
            expiredDateLabel={expiredDateLabel}
            renewHref={renewHref}
            orderBook={market.orderBook}
          />
        </div>
      </div>

      {/* Rule-Based Trade Setup Signals */}
      <TradeSetupCard
        evaluation={setupEvaluation}
        isSubscribed={isSubscribed}
        isAuthenticated={Boolean(currentUserId)}
        isExpired={isExpired}
        expiredDateLabel={expiredDateLabel}
        renewHref={renewHref}
      />

      {/* Risk / Reward & Position Sizing Calculator */}
      <RiskRewardCalculator currentPrice={market.currentPrice} />

      {/* Institutional Position Flow Breakdown Table */}
      <PositionFlowTable
        rows={model.positions}
        isSubscribed={isSubscribed}
        isExpired={isExpired}
        renewHref={renewHref}
        currentPrice={market.currentPrice}
      />

      {/* Payment Success Modal */}
      <PaymentSuccessModal
        isOpen={showSuccessModal}
        onClose={() => setShowSuccessModal(false)}
      />

      {/* Subscription Expired Renewal Prompt Modal */}
      <SubscriptionExpiredModal
        isOpen={showExpiredModal && !isSubscribed && isExpired}
        onClose={handleDismissExpiredModal}
        planName={planName}
        expiredDateLabel={expiredDateLabel}
        daysExpired={daysExpired}
        renewHref={renewHref}
      />

      {/* Interactive Dashboard Onboarding Tour */}
      <OnboardingTour
        userId={currentUserId}
        ready={model.ready}
        blocked={showSuccessModal || showExpiredModal}
        isSubscribed={isSubscribed}
        timeframe={timeframe}
        onSetTimeframe={setTimeframe}
        liveRef={onboardingLiveRef}
      />
    </div>
  );
}
