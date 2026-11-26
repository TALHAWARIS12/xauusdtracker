"use client";

import { useEffect, useState, type MutableRefObject, type ReactNode } from "react";
import { Check, Info, TriangleAlert } from "lucide-react";
import type { OnboardingStepId } from "@/lib/onboarding/steps";
import type { ConnectionMode, WebSocketStatus } from "@/lib/market/types";

export type ChartTimeframe = "1M" | "5M" | "15M";

/**
 * Snapshot of values that are ALREADY displayed on the dashboard, used to
 * reference the user's real current readings inside the guide.
 */
export interface OnboardingLiveSnapshot {
  isSubscribed: boolean;
  timeframe: ChartTimeframe;
  trend: "BULLISH" | "BEARISH" | "NEUTRAL";
  momentum: "OVERSOLD" | "NEUTRAL" | "OVERBOUGHT";
  volatility: "EXPANDING" | "NORMAL" | "COMPRESSED";
  sessionLabel: string;
  sessionPeak: boolean;
  buyPct: number;
  sellPct: number;
  flowFromLiveTrades: boolean;
  wsStatus: WebSocketStatus;
  connectionMode: ConnectionMode;
  lastUpdated: number;
  hasLiveBook: boolean;
  hasSetup: boolean;
}

export type LiveRef = MutableRefObject<OnboardingLiveSnapshot | null>;

/** Re-reads the dashboard snapshot once per second while a step is visible. */
function useLiveSnapshot(liveRef: LiveRef): OnboardingLiveSnapshot | null {
  const [snap, setSnap] = useState<OnboardingLiveSnapshot | null>(() => liveRef.current);
  const [, setTick] = useState(0);
  useEffect(() => {
    setSnap(liveRef.current);
    const id = setInterval(() => {
      setSnap(liveRef.current);
      setTick((t) => (t + 1) % 1_000_000);
    }, 1000);
    return () => clearInterval(id);
  }, [liveRef]);
  return snap;
}

const title = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();

function formatUtcTime(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())} UTC`;
}

/* ------------------------------ Primitives ------------------------------ */

function Lead({ children }: { children: ReactNode }) {
  return <p className="text-[13.5px] leading-relaxed text-slate-300">{children}</p>;
}

function Points({ items }: { items: { label: string; text: ReactNode }[] }) {
  return (
    <dl className="space-y-2.5">
      {items.map((it) => (
        <div key={it.label} className="grid grid-cols-[3px_1fr] gap-3">
          <span aria-hidden className="mt-1 h-[calc(100%-6px)] rounded-full bg-gradient-to-b from-gold-300/70 to-gold-500/10" />
          <div>
            <dt className="text-[12px] font-semibold text-white">{it.label}</dt>
            <dd className="mt-0.5 text-[12.5px] leading-relaxed text-slate-400">{it.text}</dd>
          </div>
        </div>
      ))}
    </dl>
  );
}

function Caution({ children }: { children: ReactNode }) {
  return (
    <div className="flex gap-2.5 rounded-xl border border-gold-400/20 bg-gold-400/[0.05] p-3 text-[12px] leading-relaxed text-gold-100/90">
      <TriangleAlert className="mt-0.5 h-3.5 w-3.5 flex-none text-gold-300" aria-hidden />
      <p>{children}</p>
    </div>
  );
}

function PlanNote({ children }: { children: ReactNode }) {
  return (
    <div className="flex gap-2.5 rounded-xl border border-white/[0.07] bg-white/[0.025] p-3 text-[12px] leading-relaxed text-slate-400">
      <Info className="mt-0.5 h-3.5 w-3.5 flex-none text-slate-400" aria-hidden />
      <p>{children}</p>
    </div>
  );
}

function LiveReading({ label, children, tone = "neutral" }: { label: string; children: ReactNode; tone?: "bull" | "bear" | "gold" | "neutral" }) {
  const toneCls =
    tone === "bull" ? "text-bull-300" : tone === "bear" ? "text-bear-300" : tone === "gold" ? "text-gold-300" : "text-white";
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-ink-950/50 px-3 py-2 text-[12px]">
      <span className="flex items-center gap-2 text-slate-400">
        <span className="relative flex h-1.5 w-1.5">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-bull-400 opacity-60 motion-reduce:hidden" />
          <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-bull-400" />
        </span>
        {label}
      </span>
      <span className={`font-semibold tabular ${toneCls}`}>{children}</span>
    </div>
  );
}

/* -------------------------------- Content ------------------------------- */

export interface StepContentProps {
  id: OnboardingStepId;
  liveRef: LiveRef;
  isSubscribed: boolean;
  timeframe: ChartTimeframe;
  onSetTimeframe: (tf: ChartTimeframe) => void;
  targetMissing: boolean;
}

const WORKFLOW = [
  "Check Momentum.",
  "Identify the current Trend.",
  "Evaluate Volatility.",
  "Check the active Trading Session.",
  "Compare Buy/Sell Pressure.",
  "Switch to the 5-minute chart for short-term analysis.",
  "Review Order Book Depth.",
  "Examine available Long and Short positioning information.",
  "Review Entry Range, Stop Loss and Take Profit information where available.",
  "Evaluate Estimated Volume.",
  "Refresh and verify data freshness before making decisions.",
];

export function StepContent(props: StepContentProps) {
  const { id, liveRef, isSubscribed, timeframe, onSetTimeframe, targetMissing } = props;
  const live = useLiveSnapshot(liveRef);

  const missing = targetMissing ? (
    <PlanNote>This section is not visible in your current view, so it cannot be highlighted. The explanation still applies when it is available.</PlanNote>
  ) : null;

  switch (id) {
    case "welcome":
      return (
        <div className="space-y-4">
          <Lead>
            Your dashboard brings together market momentum, trends, volatility, order book activity, institutional positioning
            and volume insights to help you understand current market conditions.
          </Lead>
          <Points
            items={[
              {
                label: "Analytical information, not advice",
                text: "Figures describe current or modelled market conditions. None of them is an instruction to buy or sell.",
              },
              {
                label: "Look for agreement across indicators",
                text: "Any single metric can mislead. Evaluate several indicators together rather than relying on one.",
              },
              {
                label: "A short guided walkthrough",
                text: "Each step highlights a real section of your dashboard. Use ← and → to move between steps, and Esc to close.",
              },
            ]}
          />
        </div>
      );

    case "momentum":
      return (
        <div className="space-y-4">
          {missing}
          <Lead>
            Momentum measures how forcefully price has been moving. This card uses the 14-period Relative Strength Index (RSI),
            calculated from the candles of your active chart timeframe.
          </Lead>
          <Points
            items={[
              {
                label: "Positive and negative momentum",
                text: "RSI above 50 means recent gains outweigh losses (positive momentum); below 50, losses dominate (negative momentum).",
              },
              {
                label: "Card labels",
                text: "Overbought at 65 or above, Oversold at 35 or below, Neutral in between. These flag stretched moves, not reversals.",
              },
              {
                label: "Gauging market strength",
                text: "Momentum rising with price suggests the move has participation. Fading momentum while price still rises can warn the move is tiring.",
              },
            ]}
          />
          {live && <LiveReading label="Currently displayed">{title(live.momentum)}</LiveReading>}
          <Caution>Momentum alone does not confirm a trading opportunity. Overbought markets can keep rising and oversold markets can keep falling.</Caution>
          {!isSubscribed && <PlanNote>The exact RSI value is shown to Pro members; the free plan shows the label only.</PlanNote>}
        </div>
      );

    case "trend":
      return (
        <div className="space-y-4">
          {missing}
          <Lead>The Trend card compares the 20- and 50-period exponential moving averages (EMA) of the active timeframe.</Lead>
          <Points
            items={[
              {
                label: "Bullish and bearish conditions",
                text: "Bullish when EMA 20 is above EMA 50, bearish when it is below, and Neutral when the two are within $0.15 of each other.",
              },
              {
                label: "Recognising direction",
                text: "Higher highs and higher lows on the chart support a bullish reading; lower highs and lower lows support a bearish one.",
              },
              {
                label: "Trend vs. a short-term move",
                text: "One large candle is a short-term price movement. Trend reflects the average path over many candles, so it changes more slowly.",
              },
            ]}
          />
          {live && (
            <LiveReading label="Currently displayed" tone={live.trend === "BULLISH" ? "bull" : live.trend === "BEARISH" ? "bear" : "gold"}>
              {title(live.trend)}
            </LiveReading>
          )}
          <Caution>Moving averages lag and can flip in choppy markets. Confirm the trend with momentum, volume and order flow.</Caution>
        </div>
      );

    case "volatility":
      return (
        <div className="space-y-4">
          {missing}
          <Lead>
            Volatility describes how far price typically travels. This card uses the 14-period Average True Range (ATR) of the
            active timeframe.
          </Lead>
          <Points
            items={[
              {
                label: "Regimes shown",
                text: "Expanding (ATR of $4.00 or more per candle), Normal, or Compressed (ATR below $1.20).",
              },
              {
                label: "High vs. low volatility",
                text: "High volatility means larger, faster swings. Low volatility often means ranging conditions, which can precede a breakout.",
              },
              {
                label: "Stop distance and position size",
                text: "Stops placed inside normal noise are hit easily. A wider stop for higher volatility usually needs a smaller position to keep the same risk. The Risk/Reward calculator on this page can help.",
              },
            ]}
          />
          {live && <LiveReading label="Currently displayed" tone="gold">{title(live.volatility)}</LiveReading>}
          <Caution>Sudden volatility, around news or session opens for example, can cause slippage and price gaps through stop levels.</Caution>
          {!isSubscribed && <PlanNote>Pro members also see the exact average range in dollars per candle.</PlanNote>}
        </div>
      );

    case "session":
      return (
        <div className="space-y-4">
          {missing}
          <Lead>
            A trading session is the window when a major regional market is open. Gold trades almost around the clock, but
            activity clusters in these windows. The card works out the session from the current UTC time.
          </Lead>
          <Points
            items={[
              {
                label: "Session hours (UTC)",
                text: "Asian 21:00–07:00 · London 07:00–12:00 · London/New York overlap 12:00–16:00 · New York 16:00–21:00.",
              },
              {
                label: "How sessions influence activity",
                text: "London, New York and especially their overlap usually bring the most liquidity and larger moves. The Asian session is typically quieter.",
              },
              {
                label: "Reading the card",
                text: "It shows the active session and whether these are typically peak or lower liquidity hours.",
              },
            ]}
          />
          {live && (
            <LiveReading label="Currently displayed">
              {live.sessionLabel} · {live.sessionPeak ? "Peak hours" : "Lower liquidity"}
            </LiveReading>
          )}
          <Caution>Session labels describe typical behaviour, not today&apos;s actual activity. Consider them alongside volume and volatility.</Caution>
        </div>
      );

    case "buy-sell":
      return (
        <div className="space-y-4">
          {missing}
          <Lead>These cards split aggressive (taker) trading on Binance Futures XAUUSDT into buy-side and sell-side flow.</Lead>
          <Points
            items={[
              { label: "Buying pressure", text: "The percentage badge on the green Buy-Side card is the share of taker volume that bought." },
              { label: "Selling pressure", text: "The badge on the red Sell-Side card is the share that sold. The two add up to 100%." },
              {
                label: "Where the numbers come from",
                text: "While the live trade stream is connected, they add up the trades since you opened this page. Otherwise they are estimated from up and down candle volume over the last 30 candles. The same ratio feeds the Buyers vs. Sellers bar at the top of the dashboard.",
              },
              {
                label: "Interpreting the relationship",
                text: "If buying pressure appears significantly stronger than selling pressure, the market may be showing bullish participation. If selling pressure dominates, bearish participation may be present.",
              },
            ]}
          />
          {live && (
            <LiveReading label={live.flowFromLiveTrades ? "Live trade flow" : "Candle-based estimate"}>
              <span className="text-bull-300">Buy {live.buyPct.toFixed(1)}%</span>
              <span className="mx-1.5 text-slate-600">·</span>
              <span className="text-bear-300">Sell {live.sellPct.toFixed(1)}%</span>
            </LiveReading>
          )}
          <Caution>
            These percentages describe the market activity shown, not where price will go next. A one-sided reading, such as
            far more buying than selling, is only an example of how to read the data. It is not a tested entry strategy.
          </Caution>
        </div>
      );

    case "chart": {
      const on5m = timeframe === "5M";
      return (
        <div className="space-y-4">
          {missing}
          <Lead>The candlestick chart shows XAU/USD price action for the timeframe selected in its header.</Lead>
          <Points
            items={[
              {
                label: "Change the timeframe to 5 minutes",
                text: "Select 5M in the highlighted timeframe selector. It stays clickable during this step, or use the button below.",
              },
              {
                label: "What each candle represents",
                text: "On 5M every candle covers five minutes: its open, high, low and close. A green body closed higher than it opened; a red body closed lower.",
              },
              {
                label: "Examining short-term moves",
                text: "Watch candle size, wicks (price rejection), and whether recent highs or lows are being broken.",
              },
              {
                label: "Combine with other indicators",
                text: "Momentum, Trend and Volatility recalculate from the selected timeframe's candles. Compare them after switching, together with volume.",
              },
            ]}
          />
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onSetTimeframe("5M")}
              disabled={on5m}
              className="btn-secondary px-3.5 py-2 text-xs disabled:opacity-100"
              data-onboarding-action="set-5m"
            >
              {on5m ? (
                <>
                  <Check className="h-3.5 w-3.5 text-bull-300" /> Chart is on 5M
                </>
              ) : (
                "Switch chart to 5M"
              )}
            </button>
            <span className="text-[11px] text-slate-500">Current: {timeframe}</span>
          </div>
          <PlanNote>
            The timeframe only changes when you choose it. It is not saved to your account and returns to 1M when the page reloads.
          </PlanNote>
          {!isSubscribed && <PlanNote>Calculated target lines on the chart are a Pro feature.</PlanNote>}
        </div>
      );
    }

    case "order-book":
      return (
        <div className="space-y-4">
          {missing}
          <Lead>
            Order Book Depth streams the top levels of the Binance Futures XAUUSDT limit order book, updated every 100 ms.
          </Lead>
          <Points
            items={[
              {
                label: "Bids and asks",
                text: "Bids (green, below the price line) are resting buy orders. Asks (red, above) are resting sell orders. The gap between the best bid and best ask is the spread.",
              },
              {
                label: "Buy-side and sell-side liquidity",
                text: "Size is the quantity at each price. Total Depth is the running total moving away from the price, and the shaded bars show that depth.",
              },
              {
                label: "Liquidity concentration",
                text: "Unusually large size at one level shows where liquidity is concentrated. Price may pause there, or move quickly through thin areas.",
              },
              {
                label: "Liquidity Zones tab",
                text: "The second tab shows calculated stop-loss and take-profit clusters. These come from a model, not from the order book.",
              },
            ]}
          />
          {live && (
            <LiveReading label="Order book stream" tone={live.hasLiveBook ? "bull" : "gold"}>
              {live.hasLiveBook ? "Receiving levels" : "Awaiting data"}
            </LiveReading>
          )}
          <Caution>
            Visible orders can be changed or cancelled at any moment, so displayed liquidity can disappear. This is one
            exchange&apos;s book, not the whole gold market.
          </Caution>
          {!isSubscribed && <PlanNote>The free plan shows the top 3 levels per side; Pro shows 7.</PlanNote>}
        </div>
      );

    case "trade-levels":
      return (
        <div className="space-y-4">
          {missing}
          <Lead>
            Stop-loss and take-profit levels appear in the Rule-Based Trade Signals card (highlighted), in the Institutional
            Position Flow table and, for Pro members, as lines on the chart.
          </Lead>
          <Points
            items={[
              { label: "Stop-loss", text: "The price where a position is closed to limit a loss, at the point where the trade idea is proven wrong." },
              { label: "Take-profit", text: "A target price where a position would be closed to lock in gains." },
              {
                label: "Calculated, not observed",
                text: "The platform's rules work these levels out from recent swing highs and lows, EMA and RSI conditions, and a Fibonacci 0.618 extension. They are not orders read from the order book.",
              },
              {
                label: "Telling the two apart",
                text: "Only the L2 Depth tab of Order Book Depth shows actual exchange orders (price and size). Anything labelled entry zone, stop-loss, take-profit or liquidity zone is an estimated level.",
              },
            ]}
          />
          {live && (
            <LiveReading label="Signal card" tone={live.hasSetup ? "gold" : "neutral"}>
              {live.hasSetup ? "Rule-based setup active" : "Neutral (no setup)"}
            </LiveReading>
          )}
          <Caution>
            A setup appears only when all its rules are met, including at least 1.5:1 reward-to-risk. Otherwise the card stays
            Neutral. These are rule outputs, not recommendations.
          </Caution>
          {!isSubscribed && <PlanNote>On the free plan this card is blurred and locked.</PlanNote>}
        </div>
      );

    case "position-flow":
      return (
        <div className="space-y-4">
          {missing}
          <Lead>Institutional Position Flow summarises modelled positioning on each side of the market.</Lead>
          <Points
            items={[
              { label: "Long and short positions", text: "Buyers (Long) profit if price rises; Sellers (Short) profit if price falls." },
              {
                label: "Trader Count",
                text: "An estimated headcount scaled from the current buy/sell ratio. It is not a count of real accounts.",
              },
              {
                label: "Entry Range",
                text: "For longs, from the recent swing low up to the current price. For shorts, from the current price up to the recent swing high.",
              },
              {
                label: "Stop-Loss and Take-Profit",
                text: "Calculated zones just beyond the recent swing low and high, plus targets from a Fibonacci 0.618 extension.",
              },
              {
                label: "Interpreting positioning",
                text: "Groups of stops can draw price toward them. If one side is crowded, a move against it can speed up as its stops are triggered.",
              },
            ]}
          />
          <Caution>
            This table shows positioning worked out from a model across all traders. It is not verified institutional
            transactions or disclosed positions.
          </Caution>
          {!isSubscribed && (
            <PlanNote>
              On the free plan this table is blurred. The rows behind the blur only show the layout and are not live figures.
            </PlanNote>
          )}
        </div>
      );

    case "volume":
      return (
        <div className="space-y-4">
          {missing}
          <Lead>
            24h Traded Volume is the last 24 hours of trading in the Binance Futures XAUUSDT contract, converted to US
            dollars at the current price.
          </Lead>
          <Points
            items={[
              {
                label: "Market participation",
                text: "Higher volume means more trading activity. Moves on rising volume are generally more meaningful than moves on thin volume.",
              },
              {
                label: "Supporting trend analysis",
                text: "A trend that advances on increasing volume and pulls back on lighter volume is generally considered healthier.",
              },
              {
                label: "An estimate, not exchange-wide volume",
                text: "This is one exchange's contract, not total global gold volume. The Estimated Volume column in Position Flow is a model output, not traded volume.",
              },
            ]}
          />
          {!isSubscribed && (
            <PlanNote>The free plan shows a rounded estimate refreshed about once a minute. Pro shows the exact live figure.</PlanNote>
          )}
        </div>
      );

    case "refresh": {
      const ageSec = live ? Math.max(0, Math.round((Date.now() - live.lastUpdated) / 1000)) : null;
      const stale = ageSec !== null && ageSec > 30;
      return (
        <div className="space-y-4">
          {missing}
          <Lead>
            Market conditions change continuously. Refresh the dashboard or use its automatic update mechanism to obtain the
            latest available figures.
          </Lead>
          <Points
            items={[
              {
                label: "Automatic updates",
                text: "When this badge reads Live Connected, prices, trades and order book depth stream continuously (depth every 100 ms).",
              },
              {
                label: "When the stream drops",
                text: "The badge shows Reconnecting or Offline. Prices are then checked about every 1.5 s and the stream retries every 3 s. 24h statistics refresh every 20 s.",
              },
              {
                label: "Manual refresh",
                text: "There is no separate refresh button. Reloading the page restarts every data feed.",
              },
              {
                label: "Recognising stale data",
                text: "The clock below the price shows the current time, not the last update. Check the last price update below. If it stops advancing, do not treat the figures as current.",
              },
            ]}
          />
          {live && (
            <div className="space-y-2">
              <LiveReading
                label="Connection"
                tone={live.wsStatus === "Live Connected" ? "bull" : live.wsStatus === "Offline" ? "bear" : "gold"}
              >
                {live.wsStatus}
                {live.connectionMode === "polling" ? " · polling" : ""}
              </LiveReading>
              <LiveReading label="Last price update" tone={stale ? "bear" : "neutral"}>
                {formatUtcTime(live.lastUpdated)}
                <span className="ml-1.5 font-normal text-slate-500">({ageSec}s ago)</span>
              </LiveReading>
            </div>
          )}
        </div>
      );
    }

    case "workflow":
      return (
        <div className="space-y-4">
          <Lead>A consistent order helps you avoid acting on a single indicator. A practical sequence:</Lead>
          <ol className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
            {WORKFLOW.map((step, i) => (
              <li key={step} className="flex items-start gap-2.5 text-[12.5px] leading-snug text-slate-300">
                <span className="mt-px flex h-5 w-5 flex-none items-center justify-center rounded-md border border-gold-300/25 bg-gold-400/10 font-mono text-[10px] font-semibold text-gold-200">
                  {i + 1}
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
          <Caution>This is a sequence for learning to analyse the market, not a strategy that guarantees profit.</Caution>
        </div>
      );

    case "complete":
      return (
        <div className="space-y-4">
          <Lead>
            You now understand the key sections of your trading dashboard. Explore the available analytics, compare market
            conditions and build your understanding step by step.
          </Lead>
          <p className="text-[12px] text-slate-500">
            You can reopen this guide at any time from the help (?) button in the top navigation.
          </p>
        </div>
      );

    default:
      return null;
  }
}
