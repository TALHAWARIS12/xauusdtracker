"use client";

import Link from "next/link";
import { AlertTriangle, ArrowRight, CreditCard, Lock, X } from "lucide-react";

interface SubscriptionExpiredModalProps {
  isOpen: boolean;
  onClose: () => void;
  planName?: string | null;
  expiredDateLabel?: string | null;
  daysExpired?: number | null;
  renewHref: string;
}

export function SubscriptionExpiredModal({
  isOpen,
  onClose,
  planName,
  expiredDateLabel,
  daysExpired,
  renewHref,
}: SubscriptionExpiredModalProps) {
  if (!isOpen) return null;

  const displayPlan = planName || "Pro Membership";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink-950/85 backdrop-blur-md animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="expired-modal-title"
      id="subscription-expired-modal"
    >
      <div className="card relative w-full max-w-md p-7 sm:p-8 text-center space-y-5 shadow-glow border border-bear-400/40 bg-gradient-to-b from-ink-900 to-ink-950 animate-scale-in">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close expired subscription notice"
          className="absolute top-4 right-4 rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white transition cursor-pointer"
          id="expired-modal-close-btn"
        >
          <X className="h-4 w-4" />
        </button>

        {/* Alert Icon */}
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-bear-500/20 to-gold-500/10 border border-bear-400/40 text-bear-300 shadow-[0_0_30px_rgba(248,113,113,0.22)]">
          <AlertTriangle className="h-8 w-8" />
        </div>

        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-bear-400/40 bg-bear-500/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-bear-300">
            <Lock className="h-3 w-3" />
            <span>SUBSCRIPTION EXPIRED · ACCESS REVOKED</span>
          </div>

          <h2
            id="expired-modal-title"
            className="font-display text-2xl font-bold text-white tracking-tight"
          >
            Your Pro Subscription Has Expired
          </h2>

          <p className="text-sm text-slate-300 leading-relaxed">
            Your <strong className="text-white">{displayPlan}</strong> ended
            {expiredDateLabel ? (
              <>
                {" "}
                on <strong className="text-bear-300">{expiredDateLabel}</strong>
                {daysExpired && daysExpired > 0
                  ? ` (${daysExpired} day${daysExpired === 1 ? "" : "s"} ago)`
                  : ""}
              </>
            ) : null}
            . Pro clearance has been automatically revoked until you complete your renewal payment.
          </p>
        </div>

        <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-4 text-left text-xs space-y-2 text-slate-300">
          <p className="font-semibold text-white uppercase tracking-wider text-[10px]">
            Paused Until Renewal Payment:
          </p>
          <div className="flex items-center gap-2">
            <Lock className="h-3.5 w-3.5 text-bear-300 shrink-0" />
            <span>Full 10-level L2 Binance Futures order book depth</span>
          </div>
          <div className="flex items-center gap-2">
            <Lock className="h-3.5 w-3.5 text-bear-300 shrink-0" />
            <span>Algorithmic stop-loss pools &amp; Fibonacci 0.618 targets</span>
          </div>
          <div className="flex items-center gap-2">
            <Lock className="h-3.5 w-3.5 text-bear-300 shrink-0" />
            <span>Real-time rule-based trade signals &amp; volume delta</span>
          </div>
        </div>

        <div className="space-y-2.5 pt-1">
          <Link
            href={renewHref}
            className="btn-primary w-full py-3 text-sm font-bold shadow-gold flex items-center justify-center gap-2"
            id="expired-modal-renew-btn"
          >
            <CreditCard className="h-4 w-4" />
            <span>Pay &amp; Renew Pro Now</span>
            <ArrowRight className="h-4 w-4" />
          </Link>

          <Link
            href="/pricing"
            className="btn-secondary w-full py-2.5 text-xs font-semibold flex items-center justify-center gap-1.5"
            id="expired-modal-pricing-btn"
          >
            <span>Compare Monthly ($48) &amp; Yearly ($188) Plans</span>
          </Link>

          <button
            type="button"
            onClick={onClose}
            className="w-full py-1.5 text-[11px] text-slate-400 hover:text-slate-200 transition cursor-pointer"
            id="expired-modal-dismiss-btn"
          >
            Continue with limited free preview
          </button>

          <p className="text-[11px] text-slate-500">
            M-Pesa Paybill (985050) &amp; Crypto (NOWPayments) accepted
          </p>
        </div>
      </div>
    </div>
  );
}
