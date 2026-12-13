"use client";

import { ExternalLink, TrendingUp } from "lucide-react";
import { COPYTRADE_BROKER_URL, COPYTRADE_CTA_LABEL } from "@/lib/broker";

interface CopytradeButtonProps {
  id?: string;
  size?: "sm" | "md" | "lg";
  fullWidth?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<CopytradeButtonProps["size"]>, string> = {
  sm: "px-3.5 py-2 text-xs rounded-xl gap-1.5",
  md: "px-5 py-2.5 text-sm rounded-xl gap-2",
  lg: "px-6 py-3 text-sm rounded-xl gap-2",
};

/**
 * High-contrast yellow CTA button linking directly to our partner broker (UEXO)
 * registration URL so new and existing users can open a copytrading account.
 */
export function CopytradeButton({
  id = "copytrade-with-tracker-btn",
  size = "md",
  fullWidth = false,
  className = "",
}: CopytradeButtonProps) {
  return (
    <a
      id={id}
      href={COPYTRADE_BROKER_URL}
      target="_blank"
      rel="noopener noreferrer"
      title="Open a trading account with our partner broker to copytrade with Tracker"
      className={`inline-flex items-center justify-center font-bold tracking-tight text-ink-950 bg-yellow-400 hover:bg-yellow-300 active:bg-yellow-500 border border-yellow-300/90 shadow-[0_10px_28px_-8px_rgba(250,204,21,0.6)] hover:shadow-[0_12px_32px_-6px_rgba(250,204,21,0.75)] hover:-translate-y-px active:translate-y-0 transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-300 focus-visible:ring-offset-2 focus-visible:ring-offset-ink-950 cursor-pointer whitespace-nowrap ${
        SIZE_CLASSES[size]
      } ${fullWidth ? "w-full" : ""} ${className}`}
    >
      <TrendingUp className={size === "sm" ? "h-3.5 w-3.5 shrink-0" : "h-4 w-4 shrink-0"} />
      <span>{COPYTRADE_CTA_LABEL}</span>
      <ExternalLink className={size === "sm" ? "h-3.5 w-3.5 shrink-0 opacity-80" : "h-4 w-4 shrink-0 opacity-80"} />
    </a>
  );
}

interface CopytradeBannerProps {
  id?: string;
  buttonId?: string;
  compact?: boolean;
  className?: string;
}

/**
 * Prominent dashboard / account banner presenting the yellow "Copytrade with Tracker"
 * button for both newly registered and existing paid members.
 */
export function CopytradeBanner({
  id = "copytrade-broker-banner",
  buttonId = "dashboard-copytrade-btn",
  compact = false,
  className = "",
}: CopytradeBannerProps) {
  return (
    <section
      id={id}
      aria-label="Copytrade with Tracker Partner Broker"
      className={`relative overflow-hidden rounded-2xl border border-yellow-400/35 bg-gradient-to-r from-yellow-400/[0.10] via-ink-900/95 to-ink-900/95 shadow-[0_14px_38px_-18px_rgba(250,204,21,0.4)] ${
        compact ? "p-4" : "p-4 sm:p-5"
      } ${className}`}
    >
      {/* Subtle warm yellow ambient accent */}
      <div
        aria-hidden
        className="pointer-events-none absolute -left-12 -top-12 h-36 w-36 rounded-full bg-yellow-400/15 blur-3xl"
      />

      <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3.5 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-yellow-400/15 border border-yellow-400/40 text-yellow-300 shadow-[0_0_20px_-6px_rgba(250,204,21,0.5)]">
            <TrendingUp className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center rounded-full border border-yellow-400/40 bg-yellow-400/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-yellow-300">
                Official Partner Broker
              </span>
              <h2 className="font-display text-sm sm:text-base font-bold text-white tracking-tight">
                Copytrade XAU/USD with Tracker
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-300 leading-relaxed">
              Open your trading account with our official broker to automatically copytrade alongside XAUUSD Tracker.
            </p>
          </div>
        </div>

        <div className="shrink-0">
          <CopytradeButton
            id={buttonId}
            size={compact ? "sm" : "md"}
            className="w-full sm:w-auto"
          />
        </div>
      </div>
    </section>
  );
}
