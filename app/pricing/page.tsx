import { auth } from "@/auth";
import { getUserSubscription } from "@/lib/subscription";
import { PricingMatrix } from "@/components/pricing/PricingMatrix";
import { buildPublicMetadata, PUBLIC_ROUTE_SEO } from "@/lib/seo";
import { buildPricingPageSchema } from "@/lib/schema";
import { JsonLd } from "@/components/seo/JsonLd";
import type { Metadata } from "next";

export const metadata: Metadata = buildPublicMetadata(PUBLIC_ROUTE_SEO.pricing);

const pricingSchema = buildPricingPageSchema();

export default async function PricingPage() {
  const session = await auth();
  const subInfo = await getUserSubscription(session?.user?.id);

  return (
    <div className="container-app py-12 space-y-10">
      <JsonLd id="schema-pricing" data={pricingSchema} />
      {/* Header */}
      <div className="text-center space-y-3 max-w-2xl mx-auto">
        <span className="badge-pro">
          TRANSPARENT PRICING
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
        activePlanId={subInfo.planId}
      />
    </div>
  );
}
