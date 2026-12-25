"use client";

import Link from "next/link";
import { AlertTriangle, Lock, Sparkles, ArrowRight } from "lucide-react";

interface PaywallGateOverlayProps {
  heading?: string;
  subtext?: string;
  buttonText?: string;
  pricingHref?: string;
  className?: string;
  compact?: boolean;
  isExpired?: boolean;
  isAuthenticated?: boolean;
}

export function PaywallGateOverlay({
  heading = "Unlock Real-Time Institutional Order Flow",
  subtext = "Subscribe to access zero-delay tick data, depth charts, and automated broker signals.",
  buttonText = "Choose Your Plan",
  pricingHref = "/pricing",
  className = "",
  compact = false,
  isExpired = false,
  isAuthenticated = true,
}: PaywallGateOverlayProps) {
  return (
    <div
      className={`absolute inset-0 z-30 flex items-center justify-center p-4 rounded-xl bg-ink-950/70 backdrop-blur-md transition-all duration-300 ${className}`}
    >
      <div
        className={`w-full text-center space-y-4 rounded-2xl border bg-gradient-to-b from-ink-900/95 to-ink-950/95 p-6 shadow-glow ${
          isExpired ? "border-bear-400/40" : "border-gold-300/30"
        } ${compact ? "max-w-sm py-5" : "max-w-md py-8"}`}
      >
        {/* Glow badge icon */}
        <div
          className={`mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border ${
            isExpired
              ? "bg-gradient-to-br from-bear-500/20 to-gold-500/10 border-bear-400/40 text-bear-300"
              : "bg-gradient-to-br from-gold-300/20 to-gold-500/10 border-gold-300/40 text-gold-300 shadow-gold"
          }`}
        >
          {isExpired ? <AlertTriangle className="h-6 w-6" /> : <Lock className="h-6 w-6" />}
        </div>

        <div className="space-y-2">
          {isExpired ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-bear-400/40 bg-bear-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-bear-300">
              <Lock className="h-3 w-3" />
              SUBSCRIPTION EXPIRED
            </span>
          ) : (
            <span className="badge-pro">
              <Sparkles className="h-3 w-3" />
              PRO FEATURE
            </span>
          )}
          <h3 className="font-display text-lg font-bold text-white tracking-tight leading-snug">
            {heading}
          </h3>
          <p className="text-xs text-slate-300 leading-relaxed max-w-sm mx-auto">
            {subtext}
          </p>
        </div>

        <div className="pt-2 space-y-2.5">
          <Link
            href={pricingHref}
            className="btn-primary w-full py-2.5 text-sm font-semibold shadow-gold"
            id="paywall-choose-plan-btn"
          >
            <span>{buttonText}</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
          {!isAuthenticated && !isExpired && (
            <Link
              href="/login?callbackUrl=/dashboard"
              className="btn-secondary w-full py-2 text-xs font-semibold border-gold-300/30 text-gold-200 hover:text-white"
            >
              Already have Pro? Sign in to unlock
            </Link>
          )}
          <p className="text-[11px] text-slate-400">
            M-Pesa Paybill (985050) &amp; Crypto accepted · Cancel anytime
          </p>
        </div>
      </div>
    </div>
  );
}
