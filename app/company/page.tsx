import Link from "next/link";
import type { Metadata } from "next";
import {
  Building2,
  MapPin,
  Mail,
  Globe,
  ShieldCheck,
  FileText,
  Scale,
  ArrowRight,
  ExternalLink,
} from "lucide-react";
import { COMPANY_INFO } from "@/lib/company";
import { buildPublicMetadata, PUBLIC_ROUTE_SEO } from "@/lib/seo";
import { buildLegalPageSchema } from "@/lib/schema";
import { JsonLd } from "@/components/seo/JsonLd";

export const revalidate = 3600;

export const metadata: Metadata = buildPublicMetadata(PUBLIC_ROUTE_SEO.company);

const companySchema = buildLegalPageSchema({
  name: `${COMPANY_INFO.legalName} — Company Details & Legal Notice`,
  breadcrumbLabel: "Company Details",
  description: PUBLIC_ROUTE_SEO.company.description,
  path: PUBLIC_ROUTE_SEO.company.path,
});

export default function CompanyPage() {
  const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(
    COMPANY_INFO.supportEmail
  )}&su=${encodeURIComponent(
    `Official Inquiry - ${COMPANY_INFO.legalName} (${COMPANY_INFO.brandName})`
  )}`;

  return (
    <div className="container-app py-12 max-w-4xl space-y-8">
      <JsonLd id="schema-company" data={companySchema} />

      {/* Page Header */}
      <div className="card p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center gap-4 border-gold-300/25">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gold-400/10 border border-gold-300/30 text-gold-300 shadow-gold">
          <Building2 className="h-6 w-6" />
        </div>
        <div className="space-y-1">
          <span className="eyebrow">CORPORATE IMPRINT &amp; LEGAL ENTITY</span>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
            {COMPANY_INFO.legalName}
          </h1>
          <p className="text-xs sm:text-sm text-slate-400">
            Official operator of {COMPANY_INFO.brandName} ({COMPANY_INFO.websiteHost})
          </p>
        </div>
      </div>

      {/* Registered Entity Details Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section
          aria-labelledby="corporate-registration-heading"
          className="card p-6 space-y-4"
        >
          <div className="flex items-center gap-2 border-b border-white/[0.06] pb-3">
            <ShieldCheck className="h-4 w-4 text-gold-300" />
            <h2
              id="corporate-registration-heading"
              className="text-xs font-bold uppercase tracking-wider text-white"
            >
              Legal Entity Information
            </h2>
          </div>

          <dl className="space-y-3.5 text-xs">
            <div className="flex flex-col gap-0.5 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5">
              <dt className="text-[11px] uppercase tracking-wider text-slate-400">
                Registered Legal Entity
              </dt>
              <dd className="font-display text-sm font-bold text-white">
                {COMPANY_INFO.legalName}
              </dd>
            </div>

            <div className="flex flex-col gap-0.5 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5">
              <dt className="text-[11px] uppercase tracking-wider text-slate-400">
                Brand / Platform Name
              </dt>
              <dd className="text-sm font-semibold text-gold-300">
                {COMPANY_INFO.brandName}
              </dd>
            </div>

            <div className="flex flex-col gap-0.5 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5">
              <dt className="text-[11px] uppercase tracking-wider text-slate-400">
                Entity Structure
              </dt>
              <dd className="text-sm font-medium text-slate-200">
                {COMPANY_INFO.entityType}
              </dd>
            </div>

            <div className="flex flex-col gap-0.5 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5">
              <dt className="text-[11px] uppercase tracking-wider text-slate-400">
                Jurisdiction of Registration
              </dt>
              <dd className="text-sm font-medium text-slate-200">
                {COMPANY_INFO.jurisdiction}
              </dd>
            </div>
          </dl>
        </section>

        <section
          aria-labelledby="registered-address-heading"
          className="card p-6 space-y-4"
        >
          <div className="flex items-center gap-2 border-b border-white/[0.06] pb-3">
            <MapPin className="h-4 w-4 text-gold-300" />
            <h2
              id="registered-address-heading"
              className="text-xs font-bold uppercase tracking-wider text-white"
            >
              Registered Office &amp; Contact
            </h2>
          </div>

          <div className="space-y-3.5 text-xs">
            <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4 space-y-1">
              <span className="text-[11px] uppercase tracking-wider text-slate-400 block">
                Registered Business Address
              </span>
              <address className="not-italic text-sm font-medium text-white leading-relaxed">
                {COMPANY_INFO.legalName}
                <br />
                {COMPANY_INFO.address.street}
                <br />
                {COMPANY_INFO.address.city}, {COMPANY_INFO.address.state}{" "}
                {COMPANY_INFO.address.postalCode}
                <br />
                {COMPANY_INFO.address.country}
              </address>
            </div>

            <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4 space-y-1.5">
              <span className="text-[11px] uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Mail className="h-3.5 w-3.5 text-gold-300" />
                Official Support, Billing &amp; Compliance Email
              </span>
              <a
                href={gmailUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono text-sm font-semibold text-gold-300 hover:text-gold-200 underline inline-flex items-center gap-1.5"
              >
                <span>{COMPANY_INFO.supportEmail}</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>

            <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4 space-y-1">
              <span className="text-[11px] uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Globe className="h-3.5 w-3.5 text-gold-300" />
                Official Website
              </span>
              <a
                href={COMPANY_INFO.websiteUrl}
                className="font-mono text-sm text-white hover:text-gold-300 transition"
              >
                {COMPANY_INFO.websiteUrl}
              </a>
            </div>
          </div>
        </section>
      </div>

      {/* Business Scope & Regulatory Notice */}
      <section className="card p-6 space-y-4">
        <div className="flex items-center gap-2 border-b border-white/[0.06] pb-3">
          <Scale className="h-4 w-4 text-gold-300" />
          <h2 className="text-xs font-bold uppercase tracking-wider text-white">
            Business Operations &amp; Regulatory Status
          </h2>
        </div>

        <div className="space-y-3 text-xs sm:text-sm text-slate-300 leading-relaxed">
          <p>
            <strong className="text-white">{COMPANY_INFO.legalName}</strong> is a U.S.-registered
            software and market analytics company operating{" "}
            <strong className="text-white">{COMPANY_INFO.brandName}</strong>. We provide real-time
            XAU/USD gold market telemetry, algorithmic liquidity estimation, candlestick charting,
            and educational risk-management tools on a prepaid SaaS subscription basis.
          </p>
          <p>
            {COMPANY_INFO.legalName} is <strong className="text-white">not</strong> a registered
            broker-dealer, investment adviser, futures commission merchant, or financial
            institution. We do not hold customer trading funds, execute trades, or offer
            personalized financial advice. All market data and trade setups are provided strictly
            for informational and educational purposes.
          </p>
        </div>
      </section>

      {/* Related Legal Documents */}
      <section className="card p-6 space-y-4">
        <div className="flex items-center gap-2 border-b border-white/[0.06] pb-3">
          <FileText className="h-4 w-4 text-gold-300" />
          <h2 className="text-xs font-bold uppercase tracking-wider text-white">
            Governance &amp; Legal Policies
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Link
            href="/terms"
            className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-4 hover:border-gold-300/40 transition flex items-center justify-between text-xs font-semibold text-white"
          >
            <span>Terms of Service</span>
            <ArrowRight className="h-4 w-4 text-gold-300" />
          </Link>
          <Link
            href="/privacy"
            className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-4 hover:border-gold-300/40 transition flex items-center justify-between text-xs font-semibold text-white"
          >
            <span>Privacy Policy</span>
            <ArrowRight className="h-4 w-4 text-gold-300" />
          </Link>
          <Link
            href="/disclaimer"
            className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-4 hover:border-gold-300/40 transition flex items-center justify-between text-xs font-semibold text-white"
          >
            <span>Risk Disclaimer</span>
            <ArrowRight className="h-4 w-4 text-gold-300" />
          </Link>
        </div>
      </section>
    </div>
  );
}
