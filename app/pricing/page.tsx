import { PricingPageClient } from "@/components/pricing/PricingPageClient";
import { buildPublicMetadata, PUBLIC_ROUTE_SEO } from "@/lib/seo";
import { buildPricingPageSchema } from "@/lib/schema";
import { JsonLd } from "@/components/seo/JsonLd";
import type { Metadata } from "next";

export const revalidate = 60;

export const metadata: Metadata = buildPublicMetadata(PUBLIC_ROUTE_SEO.pricing);

const pricingSchema = buildPricingPageSchema();

export default function PricingPage() {
  return (
    <div className="container-app py-12 space-y-10">
      <JsonLd id="schema-pricing" data={pricingSchema} />
      <PricingPageClient expiredBannerId="pricing-expired-renewal-banner" />
    </div>
  );
}
