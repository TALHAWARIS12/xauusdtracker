/**
 * Onboarding step metadata (pure data – no React).
 * `target` values map to stable `data-onboarding="…"` attributes on real
 * dashboard components. A step without a target renders as a centred panel.
 */
import type { PanelSide } from "./placement";

export type OnboardingStepId =
  | "welcome"
  | "momentum"
  | "trend"
  | "volatility"
  | "session"
  | "buy-sell"
  | "chart"
  | "order-book"
  | "trade-levels"
  | "position-flow"
  | "volume"
  | "refresh"
  | "workflow"
  | "complete";

export interface OnboardingStepMeta {
  id: OnboardingStepId;
  title: string;
  /** Short section label shown above the title. */
  section: string;
  /** data-onboarding attribute of the element to spotlight. */
  target?: string;
  /** Secondary element to accent (e.g. the timeframe selector inside the chart). */
  accentTarget?: string;
  /** Allow the user to interact with the highlighted element during this step. */
  interactive?: boolean;
  preferredSide?: PanelSide;
  /** Wider centred panel for overview-style steps. */
  wide?: boolean;
}

export const ONBOARDING_STEPS: readonly OnboardingStepMeta[] = [
  { id: "welcome", title: "Welcome to Your Trading Intelligence Dashboard", section: "Introduction" },
  { id: "momentum", title: "Understand Market Momentum", section: "Market Conditions", target: "momentum" },
  { id: "trend", title: "Identify the Market Trend", section: "Market Conditions", target: "trend" },
  { id: "volatility", title: "Understand Market Volatility", section: "Market Conditions", target: "volatility" },
  { id: "session", title: "Understand Market Sessions", section: "Market Conditions", target: "session" },
  { id: "buy-sell", title: "Understand Buying and Selling Pressure", section: "Order Flow", target: "buy-sell-pressure" },
  {
    id: "chart",
    title: "Analyze Price Action",
    section: "Price Chart",
    target: "price-chart",
    accentTarget: "chart-timeframe",
    interactive: true,
    preferredSide: "right",
  },
  { id: "order-book", title: "Explore Order Book Depth", section: "Liquidity", target: "order-book", preferredSide: "left" },
  { id: "trade-levels", title: "Understand Trade Levels", section: "Trade Levels", target: "trade-levels" },
  { id: "position-flow", title: "Understand Institutional Positioning", section: "Positioning", target: "position-flow" },
  { id: "volume", title: "Monitor Estimated Market Volume", section: "Volume", target: "estimated-volume" },
  { id: "refresh", title: "Keep Your Market Data Updated", section: "Data Freshness", target: "data-freshness" },
  { id: "workflow", title: "Build a Structured Analysis Routine", section: "Your Workflow", wide: true },
  { id: "complete", title: "You're Ready to Explore!", section: "Complete" },
] as const;

export const ONBOARDING_TOTAL_STEPS = ONBOARDING_STEPS.length;
