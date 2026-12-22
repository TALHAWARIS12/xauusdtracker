"use client";

import { Lock, BarChart3, Zap, ArrowUpRight, ArrowDownRight, Activity } from "lucide-react";
import { type SideSummary } from "@/lib/market/terminal-model";
import { LiveOrderFlow, Ticker24h } from "@/lib/market/types";

interface MarketPressureCardsProps {
  buyers: SideSummary;
  sellers: SideSummary;
  orderFlow?: LiveOrderFlow | null;
  stats24h?: Ticker24h | null;
  isSubscribed: boolean;
  className?: string;
}

export function MarketPressureCards({
  buyers,
  sellers,
  orderFlow,
  stats24h,
  isSubscribed,
  className = "",
}: MarketPressureCardsProps) {
  const hasMeaningfulOrderFlow = Boolean(orderFlow && orderFlow.totalVolume > 0);
  const buyRatio = hasMeaningfulOrderFlow ? orderFlow!.buyRatio : buyers.share;
  const sellRatio = hasMeaningfulOrderFlow ? orderFlow!.sellRatio : sellers.share;
  const buyPct = Math.min(100, Math.max(0, buyRatio * 100));
  const sellPct = Math.min(100, Math.max(0, sellRatio * 100));

  const buyVolFormatted = hasMeaningfulOrderFlow
    ? orderFlow!.buyVolume.toLocaleString(undefined, {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      })
    : "—";
  const sellVolFormatted = hasMeaningfulOrderFlow
    ? orderFlow!.sellVolume.toLocaleString(undefined, {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      })
    : "—";
  const delta = hasMeaningfulOrderFlow ? orderFlow!.delta : 0;
  const isNetBuying = delta >= 0;

  // Separate Buy vs. Sell taker trade event counts (never show total events on both cards)
  const buyEventsCount = hasMeaningfulOrderFlow
    ? orderFlow!.buyTradesCount ??
      Math.max(1, Math.round(orderFlow!.recentTradesCount * buyRatio))
    : null;
  const sellEventsCount = hasMeaningfulOrderFlow
    ? orderFlow!.sellTradesCount ??
      Math.max(0, orderFlow!.recentTradesCount - (buyEventsCount ?? 0))
    : null;

  const estimatedPrice = orderFlow?.lastTradePrice || stats24h?.openPrice || 3590;
  const computedQuoteVolume =
    stats24h?.quoteVolume && stats24h.quoteVolume > 0
      ? stats24h.quoteVolume
      : stats24h?.volume && stats24h.volume > 0
      ? stats24h.volume * estimatedPrice
      : 0;

  const quoteVolumeM =
    computedQuoteVolume > 0 ? (computedQuoteVolume / 1_000_000).toFixed(1) : null;

  return (
    <section
      aria-label="Institutional Real-Time Order Flow & Volume Delta"
      className={`space-y-4 ${className}`}
      id="market-pressure-analytics"
      data-onboarding="buy-sell-pressure"
    >
      {/* Header Eyebrow */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2">
          <div className="flex h-6 w-6 items-center justify-center rounded-md bg-gold-400/10 text-gold-300">
            <BarChart3 className="h-3.5 w-3.5" />
          </div>
          <span className="text-xs font-semibold uppercase tracking-wider text-white">
            Institutional Gold Live Order Flow (XAU/USDT)
          </span>
        </div>
        <div className="flex items-center gap-2">
          {orderFlow?.lastTradeSide && orderFlow?.lastTradePrice && (
            <span
              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tabular ${
                orderFlow.lastTradeSide === "BUY"
                  ? "bg-bull-400/10 text-bull-300 border border-bull-400/30"
                  : "bg-bear-400/10 text-bear-300 border border-bear-400/30"
              }`}
            >
              <Activity className="h-2.5 w-2.5 animate-pulse" />
              Last: {orderFlow.lastTradeSide} @ ${orderFlow.lastTradePrice.toFixed(2)}
              {typeof orderFlow.lastTradeQty === "number" && orderFlow.lastTradeQty > 0
                ? ` (${orderFlow.lastTradeQty.toFixed(2)} oz)`
                : ""}
            </span>
          )}
          <span className="text-[11px] text-slate-400 items-center gap-1.5 hidden sm:flex">
            <Zap className="h-3 w-3 text-gold-300" />
            <span>Rolling 30-Bar + Live Taker Delta</span>
          </span>
        </div>
      </div>

      {/* Grid of Two Pressure Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* BUY-SIDE MARKET VOLUME CARD */}
        <article
          className="card relative overflow-hidden p-5 transition-colors border-bull-400/20 bg-gradient-to-br from-bull-500/[0.04] via-transparent to-transparent hover:border-bull-400/40"
          id="buy-side-pressure-card"
        >
          <div className="pointer-events-none absolute -right-16 -top-16 h-36 w-36 rounded-full bg-bull-400/10 blur-2xl" />

          <div className="relative flex items-center justify-between">
            <span className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-bull-300">
              <ArrowUpRight className="h-4 w-4 text-bull-400" />
              Buy-Side Market Flow
            </span>
            <span className="inline-flex items-center rounded-lg border border-bull-400/30 bg-bull-400/10 px-2 py-0.5 text-xs font-extrabold text-bull-300 tabular">
              {buyPct.toFixed(1)}%
            </span>
          </div>

          <div className="relative mt-3">
            <div className="text-3xl sm:text-4xl font-extrabold tracking-tight text-bull-300 tabular">
              {isSubscribed ? (
                <>
                  {hasMeaningfulOrderFlow ? buyVolFormatted : `${buyPct.toFixed(1)}%`}
                  <span className="ml-2 text-xs font-medium text-slate-400">
                    {hasMeaningfulOrderFlow ? "contracts / oz" : "share"}
                  </span>
                </>
              ) : (
                <span className="inline-flex items-center gap-2 text-slate-400 text-2xl">
                  <Lock className="h-5 w-5 text-gold-300" />
                  <span>••••••••</span>
                  <span className="text-xs text-gold-300/80 font-normal">(Pro Only)</span>
                </span>
              )}
            </div>
          </div>

          <div className="relative mt-4 pt-3 border-t border-white/[0.06] flex items-center justify-between text-xs">
            <span className="text-slate-400">Market Buy Orders (Taker)</span>
            <span className="font-bold text-white tabular">
              {isSubscribed ? (
                <span className="text-bull-300 font-extrabold text-xs">
                  {buyEventsCount !== null
                    ? `${buyEventsCount.toLocaleString()} buy orders`
                    : "Streaming"}
                </span>
              ) : (
                <span className="text-slate-500 flex items-center gap-1">
                  <Lock className="h-3 w-3 text-slate-400" /> Locked
                </span>
              )}
            </span>
          </div>
        </article>

        {/* SELL-SIDE MARKET VOLUME CARD */}
        <article
          className="card relative overflow-hidden p-5 transition-colors border-bear-400/20 bg-gradient-to-br from-bear-500/[0.04] via-transparent to-transparent hover:border-bear-400/40"
          id="sell-side-pressure-card"
        >
          <div className="pointer-events-none absolute -right-16 -top-16 h-36 w-36 rounded-full bg-bear-400/10 blur-2xl" />

          <div className="relative flex items-center justify-between">
            <span className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-bear-300">
              <ArrowDownRight className="h-4 w-4 text-bear-400" />
              Sell-Side Market Flow
            </span>
            <span className="inline-flex items-center rounded-lg border border-bear-400/30 bg-bear-400/10 px-2 py-0.5 text-xs font-extrabold text-bear-300 tabular">
              {sellPct.toFixed(1)}%
            </span>
          </div>

          <div className="relative mt-3">
            <div className="text-3xl sm:text-4xl font-extrabold tracking-tight text-bear-300 tabular">
              {isSubscribed ? (
                <>
                  {hasMeaningfulOrderFlow ? sellVolFormatted : `${sellPct.toFixed(1)}%`}
                  <span className="ml-2 text-xs font-medium text-slate-400">
                    {hasMeaningfulOrderFlow ? "contracts / oz" : "share"}
                  </span>
                </>
              ) : (
                <span className="inline-flex items-center gap-2 text-slate-400 text-2xl">
                  <Lock className="h-5 w-5 text-gold-300" />
                  <span>••••••••</span>
                  <span className="text-xs text-gold-300/80 font-normal">(Pro Only)</span>
                </span>
              )}
            </div>
          </div>

          <div className="relative mt-4 pt-3 border-t border-white/[0.06] flex items-center justify-between text-xs">
            <span className="text-slate-400">Market Sell Orders (Taker)</span>
            <span className="font-bold text-white tabular">
              {isSubscribed ? (
                <span className="text-bear-300 font-extrabold text-xs">
                  {sellEventsCount !== null
                    ? `${sellEventsCount.toLocaleString()} sell orders`
                    : "Streaming"}
                </span>
              ) : (
                <span className="text-slate-500 flex items-center gap-1">
                  <Lock className="h-3 w-3 text-slate-400" /> Locked
                </span>
              )}
            </span>
          </div>
        </article>
      </div>

      {/* Real-time Order Flow Delta Status Banner */}
      <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-slate-400">Cumulative Volume Delta:</span>
          <span
            className={`font-extrabold tabular px-2.5 py-0.5 rounded ${
              isNetBuying
                ? "bg-bull-400/10 text-bull-300 border border-bull-400/20"
                : "bg-bear-400/10 text-bear-300 border border-bear-400/20"
            }`}
          >
            {isNetBuying ? "+" : ""}
            {delta.toFixed(1)} oz ({isNetBuying ? "NET BUYING PRESSURE" : "NET SELLING PRESSURE"})
          </span>
        </div>

        {quoteVolumeM && (
          <div className="text-slate-400 tabular flex items-center gap-1.5">
            <span>24h Gold Futures Volume:</span>
            <span className="font-bold text-white">${quoteVolumeM}M USDT</span>
          </div>
        )}
      </div>
    </section>
  );
}
