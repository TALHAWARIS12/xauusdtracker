import Link from "next/link";
import type { Metadata } from "next";
import { Building2, FileText, ShieldAlert } from "lucide-react";
import { COMPANY_INFO } from "@/lib/company";
import { buildPublicMetadata, PUBLIC_ROUTE_SEO } from "@/lib/seo";
import { buildLegalPageSchema } from "@/lib/schema";
import { JsonLd } from "@/components/seo/JsonLd";

export const revalidate = 3600;

export const metadata: Metadata = buildPublicMetadata(PUBLIC_ROUTE_SEO.terms);

const termsSchema = buildLegalPageSchema({
  name: "Terms of Service — XAUUSD Tracker",
  breadcrumbLabel: "Terms of Service",
  description: PUBLIC_ROUTE_SEO.terms.description,
  path: PUBLIC_ROUTE_SEO.terms.path,
});

export default function TermsPage() {
  return (
    <div className="flex-1 bg-terminal-black text-xs font-mono p-4 sm:p-6 lg:p-8 max-w-4xl mx-auto w-full space-y-6">
      <JsonLd id="schema-terms" data={termsSchema} />
      <div className="bg-terminal-surface border border-terminal-border rounded-lg p-5 flex items-center gap-3.5">
        <div className="p-2.5 bg-terminal-card border border-terminal-gold/40 rounded-lg text-terminal-gold">
          <FileText className="w-6 h-6" />
        </div>
        <div>
          <h1 className="font-extrabold text-white text-base tracking-wider uppercase">
            TERMS OF SERVICE // OPERATOR AGREEMENT
          </h1>
          <p className="text-terminal-subtext text-xs mt-0.5">
            {COMPANY_INFO.legalName} ({COMPANY_INFO.brandName}) Terms of Access and Use
          </p>
        </div>
      </div>

      <div className="bg-terminal-surface border border-terminal-border rounded-lg p-6 space-y-6 text-gray-300 leading-relaxed">
        <section className="space-y-2 rounded-lg border border-terminal-gold/30 bg-terminal-card p-4">
          <h2 className="text-white font-bold text-sm flex items-center gap-2">
            <Building2 className="w-4 h-4 text-terminal-gold" />
            LEGAL ENTITY &amp; COMPANY DETAILS
          </h2>
          <p>
            This platform (<strong className="text-white">{COMPANY_INFO.brandName}</strong>,{" "}
            {COMPANY_INFO.websiteHost}) is owned and operated by{" "}
            <strong className="text-white">{COMPANY_INFO.legalName}</strong>, a{" "}
            {COMPANY_INFO.entityType} registered in the {COMPANY_INFO.jurisdiction}.
          </p>
          <p className="text-terminal-subtext">
            Registered Business Address: <span className="text-white">{COMPANY_INFO.address.full}</span>
            <br />
            Official Support &amp; Billing Contact:{" "}
            <a
              href={`mailto:${COMPANY_INFO.supportEmail}`}
              className="text-terminal-gold underline"
            >
              {COMPANY_INFO.supportEmail}
            </a>
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-white font-bold text-sm">1. ACCEPTANCE OF TERMS</h2>
          <p>
            By accessing or subscribing to {COMPANY_INFO.brandName} (&ldquo;the Platform&rdquo;), operated by {COMPANY_INFO.legalName}, you agree to be bound by these Terms of Service. If you disagree with any portion of these terms, you must terminate your session and cease using the platform.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-white font-bold text-sm">2. LICENSE &amp; TERMINAL CLEARANCE</h2>
          <p>
            Subscribers are granted a non-exclusive, non-transferable, revocable license to access the terminal interface and proprietary market indicators for personal, non-commercial analytical use. Redistribution, reverse-engineering, scraping, or programmatic reproduction of quantitative signals or concentration data is strictly prohibited.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-white font-bold text-sm flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-terminal-gold" />
            3. SUBSCRIPTIONS, BILLING, EXPIRY &amp; RENEWAL
          </h2>
          <p>
            Subscriptions are prepaid in advance for the selected access period (30 days for Monthly Pro at $48 or 365 days for Yearly Pro at $188). When your prepaid billing period expires, Pro access is automatically revoked and your account reverts to the limited Free Preview until a renewal payment is completed via M-Pesa Paybill or Cryptocurrency (NOWPayments). You may choose not to renew at any time prior to expiry. Refunds are processed at administrative discretion in accordance with applicable consumer laws.
          </p>
          <p>
            <strong className="text-white">Subscriptions bought in the Android app.</strong> If you subscribe through the {COMPANY_INFO.brandName} Android app, the purchase is made and billed through Google Play. It renews automatically each billing period (monthly or yearly) until you cancel. You can cancel at any time in Google Play (Play Store &gt; Profile &gt; Payments &amp; subscriptions &gt; Subscriptions). Cancelling stops the next renewal and you keep access until the end of the period you already paid for. Refunds for Google Play purchases are handled by Google Play under its refund policy. Subscriptions paid on the website by M-Pesa Paybill or cryptocurrency are prepaid for one period and do not renew automatically.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-white font-bold text-sm">4. DISCLAIMER OF WARRANTIES</h2>
          <p>
            The service is provided on an &ldquo;AS IS&rdquo; and &ldquo;AS AVAILABLE&rdquo; basis. {COMPANY_INFO.legalName} disclaims all warranties of any kind, whether express or implied, regarding uptime, data freshness, algorithmic setup profitability, or market outcome accuracy.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-white font-bold text-sm">5. LIMITATION OF LIABILITY &amp; GOVERNING LAW</h2>
          <p>
            Under no circumstances shall {COMPANY_INFO.legalName}, its members, developers, or affiliates be liable for any direct, indirect, incidental, or consequential financial losses arising from trading decisions made by operators using this terminal. These Terms are governed by and construed in accordance with the laws of the {COMPANY_INFO.jurisdiction}, without regard to conflict-of-law principles.
          </p>
        </section>

        <div className="pt-4 border-t border-terminal-border flex flex-wrap justify-between items-center gap-3 text-xs">
          <span className="text-terminal-subtext">
            {COMPANY_INFO.legalName} · Version 1.1 · Updated December 2026
          </span>
          <div className="flex items-center gap-4">
            <Link href="/company" className="text-slate-300 hover:text-white underline">
              Company Details
            </Link>
            <Link href="/dashboard" className="text-terminal-gold hover:underline font-bold">
              Return to Dashboard ›
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
