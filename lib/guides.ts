import type { FaqEntry } from "@/lib/schema";

export interface GuideTable {
  caption: string;
  headers: readonly string[];
  rows: readonly (readonly string[])[];
}

export interface GuideSection {
  id: string;
  heading: string;
  /** Direct, factual 40–60 word answer immediately following the heading for Featured Snippets & AI Overviews. */
  directAnswer: string;
  bullets?: readonly { label: string; detail: string }[];
  table?: GuideTable;
}

export interface SeoGuide {
  slug: string;
  path: string;
  /** Page title segment (rendered as `<title> | XAUUSD Tracker`, 50–60 chars total). */
  title: string;
  /** Meta description (140–160 chars). */
  description: string;
  eyebrow: string;
  h1: string;
  subtitle: string;
  primaryKeyword: string;
  secondaryKeywords: readonly string[];
  publishedAt: string;
  updatedAt: string;
  readingMinutes: number;
  sections: readonly GuideSection[];
  faqs: readonly FaqEntry[];
  relatedSlugs: readonly string[];
}

export const SEO_GUIDES: readonly SeoGuide[] = [
  {
    slug: "xauusd-order-flow-and-order-book",
    path: "/guides/xauusd-order-flow-and-order-book",
    title: "XAU/USD Order Flow & Order Book Guide",
    description:
      "Learn how to read XAU/USD live order flow, buyer vs. seller pressure, volume delta, and 100ms L2 order book depth for sharper gold market analysis.",
    eyebrow: "ORDER FLOW & MICROSTRUCTURE",
    h1: "How to Read XAU/USD Live Order Flow, Volume Delta & Order Book Depth",
    subtitle:
      "A practical guide to interpreting aggressive buyer vs. seller taker volume, 100ms Binance Futures L2 depth, and bid-ask liquidity on XAU/USD.",
    primaryKeyword: "xauusd live order flow",
    secondaryKeywords: [
      "how to read xauusd order book depth",
      "how to check buyers vs sellers in gold trading",
      "what is volume delta in xauusd futures",
    ],
    publishedAt: "2026-11-27",
    updatedAt: "2026-11-27",
    readingMinutes: 5,
    sections: [
      {
        id: "what-is-xauusd-order-flow",
        heading: "What Is XAU/USD Live Order Flow and Why Does It Matter?",
        directAnswer:
          "XAU/USD live order flow tracks executed market orders in real time, separating aggressive buying volume from aggressive selling volume. Unlike lagging price-only indicators, order flow reveals whether gold price moves are backed by active taker participation or occurring on thin liquidity, helping traders evaluate move conviction before acting.",
        bullets: [
          {
            label: "Aggressive Taker Buys",
            detail: "Market buy orders that lift resting ask offers, classified as buy-side market volume on the live aggTrade feed.",
          },
          {
            label: "Aggressive Taker Sells",
            detail: "Market sell orders that hit resting bid orders, classified as sell-side market volume when the buyer is the passive maker.",
          },
          {
            label: "Candle Fallback Mode",
            detail: "When the WebSocket trade stream is initializing, XAUUSD Tracker estimates directional share from up vs. down volume across the last 30 candles.",
          },
        ],
      },
      {
        id: "how-to-read-order-book-depth",
        heading: "How Do You Read XAU/USD L2 Order Book Depth?",
        directAnswer:
          "XAU/USD L2 order book depth displays resting limit buy orders (bids, shown in green below the mid-price) and resting limit sell orders (asks, shown in red above the mid-price). Traders inspect size at each price level, cumulative total depth, and the bid-ask spread to spot liquidity walls and thin zones.",
        table: {
          caption: "Comparing Live Order Book Depth, Order Flow Delta, and Modelled Liquidity Zones",
          headers: ["Data Layer", "Source in XAUUSD Tracker", "Update Cadence", "What It Measures"],
          rows: [
            [
              "L2 Order Book Depth",
              "Binance Futures XAUUSDT depth10",
              "Every 100 ms (WebSocket)",
              "Resting limit bids, asks, spread, and cumulative size",
            ],
            [
              "Buyer / Seller Order Flow",
              "Binance Futures aggTrade stream",
              "Per executed trade",
              "Aggressive market buys vs. sells and cumulative volume delta",
            ],
            [
              "Liquidity Zones & SL/TP",
              "Swing-high/low & Fibonacci 0.618 model",
              "Per price tick / candle",
              "Estimated stop-loss clusters and take-profit expansion levels",
            ],
          ],
        },
      },
      {
        id: "how-to-check-buyers-vs-sellers",
        heading: "How Do You Check Buyers vs. Sellers in Gold Trading?",
        directAnswer:
          "To check buyers versus sellers in gold trading, compare the real-time buy-side and sell-side volume percentages alongside cumulative volume delta. When buying pressure markedly outweighs selling pressure, bullish participation is dominant; when selling pressure leads, bearish participation prevails. Always confirm pressure against trend, volatility, and price structure.",
        bullets: [
          {
            label: "Percentage Split",
            detail: "Buy-side and sell-side shares sum to 100% and update continuously as live trades execute on the exchange.",
          },
          {
            label: "Cumulative Volume Delta (CVD)",
            detail: "Subtracting sell volume from buy volume produces a positive net-buying delta or negative net-selling delta in troy ounces.",
          },
          {
            label: "No Standalone Signal",
            detail: "One-sided pressure describes current displayed activity, not a guaranteed future price direction or automated entry rule.",
          },
        ],
      },
      {
        id: "what-is-volume-delta",
        heading: "What Is Volume Delta in XAU/USD Futures?",
        directAnswer:
          "Volume delta in XAU/USD futures is the net difference between aggressive market buy volume and aggressive market sell volume over a chosen window. A positive delta signals net buying pressure lifting offers, while a negative delta signals net selling pressure hitting bids. Divergence between price and delta can highlight absorption.",
      },
    ],
    faqs: [
      {
        question: "Where does XAUUSD Tracker source its live order book and order flow data?",
        answer:
          "XAUUSD Tracker streams real-time L2 depth (100ms updates), aggregated trade events, and 1M/5M/15M klines directly from Binance Futures XAUUSDT via WebSocket, with automatic 1.5-second REST polling fallback if the stream reconnects.",
      },
      {
        question: "Can resting orders in the XAU/USD order book disappear before price reaches them?",
        answer:
          "Yes. Limit orders in an electronic order book can be modified or cancelled at any millisecond. Large resting bids or asks show current visible liquidity on one exchange, not guaranteed support or resistance.",
      },
      {
        question: "Does a high buyer percentage guarantee that gold price will rise?",
        answer:
          "No. A high buyer percentage reflects displayed aggressive buying during the measured window, but passive institutional limit sellers can absorb that buying pressure. Always combine order flow with trend, volatility, and risk controls.",
      },
      {
        question: "What is the difference between Free and Pro order flow data on XAUUSD Tracker?",
        answer:
          "The Free tier displays rounded, 60-second delayed sentiment snapshots and the top 3 L2 order book levels per side. Pro members receive zero-delay live aggTrade volume delta, exact ounce counts, and deeper L2 order book visibility.",
      },
      {
        question: "How is a trade classified as Buy-Side or Sell-Side market volume?",
        answer:
          "On Binance Futures aggTrade events, when the buyer is the passive maker (m = true), the aggressor was a seller and the quantity is counted as sell-side market volume. When m = false, the aggressor was a buyer and it is counted as buy-side volume.",
      },
      {
        question: "Should I check 1-minute or 5-minute charts alongside order flow?",
        answer:
          "Many gold traders use the 5-minute chart to filter 1-minute micro-noise while reading live order flow and order book depth to inspect short-term participation near recent swing highs and lows.",
      },
    ],
    relatedSlugs: ["xauusd-liquidity-zones-and-sessions", "xauusd-position-size-and-risk-guide"],
  },
  {
    slug: "xauusd-liquidity-zones-and-sessions",
    path: "/guides/xauusd-liquidity-zones-and-sessions",
    title: "XAU/USD Liquidity Zones & Sessions",
    description:
      "Understand how modelled XAU/USD liquidity zones, Fibonacci 0.618 targets, ATR volatility regimes, and London-New York gold trading sessions work.",
    eyebrow: "LIQUIDITY & SESSION TIMING",
    h1: "How XAU/USD Liquidity Zones, Stop-Loss Pools & Trading Sessions Work",
    subtitle:
      "Learn how algorithmic stop-loss and take-profit clusters are calculated from price structure, and when peak gold liquidity occurs across UTC sessions.",
    primaryKeyword: "xauusd liquidity pools",
    secondaryKeywords: [
      "how do xauusd liquidity zones work",
      "gold stop loss hunt zones",
      "best trading session for xauusd volatility",
    ],
    publishedAt: "2026-11-27",
    updatedAt: "2026-11-27",
    readingMinutes: 5,
    sections: [
      {
        id: "how-liquidity-zones-work",
        heading: "How Do XAU/USD Liquidity Zones Work?",
        directAnswer:
          "XAU/USD liquidity zones are estimated price bands where clustered stop-loss orders and take-profit targets are likely to sit relative to recent market structure. XAUUSD Tracker calculates these zones deterministically from the 15-candle swing high and swing low, projecting buyer and seller stop bands and Fibonacci 0.618 profit targets.",
        bullets: [
          {
            label: "Buyer Stop-Loss Zone",
            detail: "Modelled just beneath the 15-candle swing low (0.2% to 0.5% below swing low), where protective long stops often cluster.",
          },
          {
            label: "Seller Stop-Loss Zone",
            detail: "Modelled just above the 15-candle swing high (0.2% to 0.5% above swing high), where short invalidation stops often sit.",
          },
          {
            label: "Fibonacci 0.618 Take-Profit Targets",
            detail: "Projected by extending the recent swing range by 0.618 above the swing high for buyers and below the swing low for sellers.",
          },
        ],
      },
      {
        id: "best-trading-session-xauusd",
        heading: "What Is the Best Trading Session for XAU/USD Volatility?",
        directAnswer:
          "The highest liquidity and strongest directional volatility in XAU/USD typically occur during the London–New York overlap between 12:00 and 16:00 UTC, when both London Bullion Market (LBMA) and New York COMEX participants are active simultaneously. The Asian session (21:00–07:00 UTC) generally produces tighter ranges and lower volume.",
        table: {
          caption: "XAU/USD Institutional Trading Sessions Matrix (UTC)",
          headers: ["Trading Session", "UTC Window", "Liquidity Profile", "Typical Gold Behavior"],
          rows: [
            ["Asian Session", "21:00 – 07:00 UTC", "Lower liquidity hours", "Range-bound consolidation and overnight base building"],
            ["London Session", "07:00 – 12:00 UTC", "Peak liquidity hours", "Asian range breakouts and initial European institutional flow"],
            ["London / NY Overlap", "12:00 – 16:00 UTC", "Peak liquidity & volatility", "Highest gold volume, US macro releases, and liquidity sweeps"],
            ["New York Session", "16:00 – 21:00 UTC", "Peak liquidity hours", "COMEX continuation moves or late-session mean reversion"],
          ],
        },
      },
      {
        id: "how-atr-volatility-regimes-work",
        heading: "How Should You Interpret XAU/USD Volatility Regimes?",
        directAnswer:
          "XAUUSD Tracker classifies gold volatility using the 14-period Average True Range (ATR) on your active timeframe. Readings below $1.20 per candle indicate a Compressed regime, readings between $1.20 and $3.99 indicate Normal conditions, and readings of $4.00 or higher flag an Expanding volatility regime requiring wider stops and smaller lot sizes.",
        table: {
          caption: "XAUUSD Tracker ATR(14) Volatility Regimes",
          headers: ["Volatility Regime", "ATR(14) Threshold", "Risk Management Implication"],
          rows: [
            ["Compressed", "ATR < $1.20 / candle", "Tight ranges; watch for false breakouts before expansion"],
            ["Normal", "$1.20 <= ATR < $4.00", "Standard intraday movement suitable for baseline stop distances"],
            ["Expanding", "ATR >= $4.00 / candle", "Elevated swing size and slippage risk; reduce lot size proportionally"],
          ],
        },
      },
      {
        id: "modelled-vs-exchange-data",
        heading: "Are Liquidity Zones Real Broker Orders or Mathematical Estimates?",
        directAnswer:
          "Liquidity zones and institutional positioning rows are modelled mathematical estimates, not disclosed broker order books. Because spot gold trades over the counter globally, no single platform observes every retail stop order. Only the L2 Depth tab shows real exchange limit orders; all stop-loss and take-profit clusters are structural model outputs.",
      },
    ],
    faqs: [
      {
        question: "Why does gold price frequently sweep just beyond a recent swing high or low?",
        answer:
          "Traders commonly place protective stop-loss orders just outside obvious recent highs and lows. When price reaches those levels during active London or New York hours, triggered stops create short bursts of liquidity that can either fuel a breakout or reverse back into the range.",
      },
      {
        question: "How does XAUUSD Tracker determine the active trading session?",
        answer:
          "The Market Context engine reads the current UTC clock and maps it automatically to Asian (21:00–07:00 UTC), London (07:00–12:00 UTC), London/New York Overlap (12:00–16:00 UTC), or New York (16:00–21:00 UTC).",
      },
      {
        question: "Do liquidity zones change when I switch between 1M, 5M, and 15M charts?",
        answer:
          "Yes. Swing highs, swing lows, EMA(20/50), RSI(14), and ATR(14) recalculate from the 150 candles of your currently selected chart timeframe, so 5M and 15M views produce wider structural zones than 1M.",
      },
      {
        question: "Does XAUUSD Tracker provide financial advice or guaranteed stop-hunt signals?",
        answer:
          "No. All liquidity zones, positioning tables, and rule-based setups are strictly informational and educational analytics. They are not individualized investment advice or guaranteed trading signals.",
      },
      {
        question: "When is gold volatility usually lowest?",
        answer:
          "Gold volatility is typically lowest during the early Asian session (21:00–05:00 UTC) and around major US or UK bank holidays when institutional bullion desks are closed.",
      },
      {
        question: "Why should session timing be paired with volume and ATR?",
        answer:
          "Session labels describe typical historical activity, not guaranteed volume on a specific day. Confirming the active session with 24h volume and live ATR prevents assuming peak liquidity during quiet holiday sessions.",
      },
    ],
    relatedSlugs: ["xauusd-order-flow-and-order-book", "xauusd-position-size-and-risk-guide"],
  },
  {
    slug: "xauusd-position-size-and-risk-guide",
    path: "/guides/xauusd-position-size-and-risk-guide",
    title: "XAU/USD Position Sizing & Risk Guide",
    description:
      "Calculate XAU/USD gold lot sizes for 100 oz contracts, apply ATR stop-loss distance, evaluate 1.5:1 reward-to-risk setups, and manage gold risk.",
    eyebrow: "RISK & SIGNAL DISCIPLINE",
    h1: "How to Calculate XAU/USD Lot Size, Pip Risk & Reward-to-Risk Ratio",
    subtitle:
      "Step-by-step gold position sizing for standard 100 troy ounce contracts, plus how rule-based EMA/RSI confluence setups enforce 1.5:1 risk discipline.",
    primaryKeyword: "xauusd position size calculator",
    secondaryKeywords: [
      "how to calculate lot size for xauusd gold",
      "xauusd trade signals dashboard",
      "free vs pro xauusd order flow analytics",
    ],
    publishedAt: "2026-11-27",
    updatedAt: "2026-11-27",
    readingMinutes: 5,
    sections: [
      {
        id: "how-to-calculate-xauusd-lot-size",
        heading: "How Do You Calculate Lot Size for XAU/USD Gold?",
        directAnswer:
          "To calculate XAU/USD lot size for a standard 100 troy ounce gold contract, multiply your account balance by your risk percentage to find dollar risk, divide by your stop-loss distance in dollars to get troy ounces, then divide ounces by 100. For example, risking $100 with a $5.00 stop equals 20 ounces, or 0.20 lots.",
        table: {
          caption: "Standard XAU/USD Gold Contract & Lot Size Reference (100 Troy Ounces = 1.00 Lot)",
          headers: ["Lot Size", "Gold Exposure (Troy Oz)", "Value per $0.10 Move (1 Pip)", "Value per $1.00 Move"],
          rows: [
            ["1.00 Standard Lot", "100 oz", "$10.00", "$100.00"],
            ["0.10 Mini Lot", "10 oz", "$1.00", "$10.00"],
            ["0.01 Micro Lot", "1 oz", "$0.10", "$1.00"],
          ],
        },
      },
      {
        id: "how-reward-to-risk-works",
        heading: "Why Does a Minimum 1.5:1 Reward-to-Risk Ratio Matter in Gold?",
        directAnswer:
          "A minimum 1.5:1 reward-to-risk ratio ensures that each potential target distance is at least 1.5 times larger than the stop-loss invalidation distance. In volatile markets like XAU/USD, maintaining positive asymmetry prevents a small string of losing trades from wiping out prior gains and filters out low-conviction entries.",
        bullets: [
          {
            label: "Stop Distance Calculation",
            detail: "Measured in dollars as |Entry Price − Stop-Loss Price| and in gold pips as Stop Distance ($) × 10.",
          },
          {
            label: "Target Distance Calculation",
            detail: "Measured in dollars as |Take-Profit Price − Entry Price| so both long and short setups are validated accurately.",
          },
          {
            label: "Direction Validation",
            detail: "For a Long trade, Take-Profit must sit above Entry and Stop-Loss below; for a Short trade, Stop-Loss must sit above Entry and Take-Profit below.",
          },
        ],
      },
      {
        id: "how-rule-based-signals-work",
        heading: "How Does the XAUUSD Tracker Rule-Based Signal Engine Evaluate Setups?",
        directAnswer:
          "XAUUSD Tracker evaluates every active timeframe with transparent quantitative rules rather than black-box alerts. A directional setup only fires when EMA(20/50) trend alignment, RSI(14) momentum bounds, swing-level invalidation structure, and a minimum 1.5:1 reward-to-risk ratio all align simultaneously; otherwise the dashboard explicitly displays Neutral.",
        bullets: [
          {
            label: "Trend Filter (EMA 20 vs. EMA 50)",
            detail: "Confirms bullish bias when EMA 20 exceeds EMA 50 by more than $0.15, or bearish bias when EMA 20 sits more than $0.15 below EMA 50.",
          },
          {
            label: "Momentum Check (RSI 14)",
            detail: "Flags oversold conditions at or below 35 and overbought conditions at or above 65 to avoid chasing exhausted spikes.",
          },
          {
            label: "Confluence Score & Rationale",
            detail: "Every active setup prints a plain-English rationale and checklist of conditions met so traders verify the logic themselves.",
          },
        ],
      },
      {
        id: "free-vs-pro-comparison",
        heading: "What Is the Difference Between Free and Pro XAU/USD Analytics?",
        directAnswer:
          "The Free plan gives traders access to live XAU/USD spot price, standard 1M/5M/15M candlestick charts, market context labels, the interactive risk/reward lot calculator, top-3 L2 order book levels, and delayed sentiment. Pro unlocks zero-delay aggTrade volume delta, deeper L2 depth, liquidity pools, Fibonacci target lines, and rule-based trade signals.",
      },
    ],
    faqs: [
      {
        question: "How many ounces of gold are in 1 standard lot of XAU/USD?",
        answer:
          "One standard lot (1.00) of XAU/USD represents 100 troy ounces of gold. A $1.00 price move equals $100 per standard lot, $10 per mini lot (0.10), and $1 per micro lot (0.01). Always confirm contract specifications with your broker.",
      },
      {
        question: "How much is 1 pip in XAU/USD gold trading?",
        answer:
          "Under standard institutional convention, a $0.10 move in XAU/USD equals 1 pip ($10 per standard lot, $1 per 0.10 lot, and $0.10 per 0.01 micro lot), while a $0.01 tick is 0.1 pips ($1.00 per standard lot).",
      },
      {
        question: "Why should I adjust my XAU/USD lot size when ATR volatility expands?",
        answer:
          "During high-volatility sessions (ATR >= $4.00), wider stop-loss distances are needed to stay outside normal price noise. Reducing lot size proportionally keeps your dollar risk constant instead of multiplying account drawdown.",
      },
      {
        question: "Is the XAU/USD Risk/Reward & Position Sizing Calculator free to use?",
        answer:
          "Yes. The interactive Risk/Reward and lot sizing calculator on the XAUUSD Tracker dashboard is available to both Free and Pro users without subscription restrictions.",
      },
      {
        question: "Why does the Rule-Based Trade Signals card sometimes show Neutral?",
        answer:
          "When gold is consolidating or indicators conflict, the signal engine intentionally outputs Neutral rather than forcing low-quality setups. A setup only activates when trend, momentum, and at least a 1.5:1 reward-to-risk ratio align.",
      },
      {
        question: "How can I upgrade to Pro on XAUUSD Tracker?",
        answer:
          "Visit the Pricing page to choose Monthly Pro ($48/month) or Yearly Pro ($188/year, saving 67%). Checkout supports M-Pesa Paybill (985050, Account 0900644301) and Cryptocurrency (USDT, BTC, ETH, and 200+ coins via NOWPayments).",
      },
    ],
    relatedSlugs: ["xauusd-order-flow-and-order-book", "xauusd-liquidity-zones-and-sessions"],
  },
] as const;

export function getGuideBySlug(slug: string): SeoGuide | undefined {
  return SEO_GUIDES.find((g) => g.slug === slug);
}

export function getRelatedGuides(guide: SeoGuide): SeoGuide[] {
  return guide.relatedSlugs
    .map((slug) => getGuideBySlug(slug))
    .filter((g): g is SeoGuide => Boolean(g));
}
