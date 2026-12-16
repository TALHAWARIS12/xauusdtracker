import { auth } from "@/auth";
import { getUserSubscription } from "@/lib/subscription";
import { PricingMatrix } from "@/components/pricing/PricingMatrix";
import { buildPublicMetadata, PUBLIC_ROUTE_SEO } from "@/lib/seo";
import { buildPricingPageSchema } from "@/lib/schema";
import { JsonLd } from "@/components/seo/JsonLd";
import { AlertTriangle } from "lucide-react";
import type { Metadata } from "next";

export const dynamic = "force-dynamic";

export const metadata: Metadata = buildPublicMetadata(PUBLIC_ROUTE_SEO.pricing);

const pricingSchema = buildPricingPageSchema();

export default async function PricingPage() {
  const session = await auth();
  const subInfo = await getUserSubscription(session?.user?.id);

  const formattedExpiry = subInfo.currentPeriodEnd
    ? new Date(subInfo.currentPeriodEnd).toLocaleDateString("en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
      })
    : null;

  return (
    <div className="container-app py-12 space-y-10">
      <JsonLd id="schema-pricing" data={pricingSchema} />

      {/* Expired Subscription Renewal Alert */}
      {!subInfo.isSubscribed && subInfo.isExpired && (
        <div
          id="pricing-expired-renewal-banner"
          role="alert"
          className="max-w-4xl mx-auto rounded-2xl border border-bear-400/45 bg-gradient-to-r from-bear-500/15 via-ink-900 to-gold-500/10 p-5 flex items-start gap-3.5"
        >
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-bear-400/40 bg-bear-500/15 text-bear-300">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-bold text-white">
              Your {subInfo.planName || "Pro"} Subscription Expired
              {formattedExpiry ? ` on ${formattedExpiry}` : ""} — Payment Required to Renew
            </p>
            <p className="text-xs text-slate-300 leading-relaxed">
              Pro access was automatically revoked when your billing cycle ended
              {subInfo.daysExpired
                ? ` (${subInfo.daysExpired} day${subInfo.daysExpired === 1 ? "" : "s"} ago)`
                : ""}
              . Select a plan below to pay via M-Pesa Paybill (985050) or Crypto and reactivate full Pro access immediately.
            </p>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="text-center space-y-3 max-w-2xl mx-auto">
        <span className="badge-pro">
          {subInfo.isExpired && !subInfo.isSubscribed
            ? "RENEW PRO ACCESS"
            : "TRANSPARENT PRICING"}
        </span>
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-white tracking-tight">
          Institutional XAU/USD Gold Analytics Plans &amp; Pricing
        </h1>
        <p className="text-sm text-slate-400 leading-relaxed">
          Zero-delay tick data, algorithmic stop-loss hunting pools, dynamic Fibonacci expansions, and confluence trade setups.
        </p>
      </div>

      {/* Pricing Matrix */}
      <PricingMatrix
        isSubscribed={subInfo.isSubscribed}
        isExpired={subInfo.isExpired}
        activePlanId={subInfo.planId}
      />
    </div>
  );
}
