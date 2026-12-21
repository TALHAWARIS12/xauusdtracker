import Link from "next/link";
import type { Metadata } from "next";
import { ArrowRight, BookOpen, ChevronRight, Clock3 } from "lucide-react";
import { SEO_GUIDES } from "@/lib/guides";
import { buildPublicMetadata, PUBLIC_ROUTE_SEO } from "@/lib/seo";
import { buildGuidesIndexSchema } from "@/lib/schema";
import { JsonLd } from "@/components/seo/JsonLd";

export const revalidate = 3600;

export const metadata: Metadata = buildPublicMetadata(PUBLIC_ROUTE_SEO.guides);

const guidesIndexSchema = buildGuidesIndexSchema(SEO_GUIDES);

export default function GuidesIndexPage() {
  return (
    <div className="container-app max-w-5xl py-12 space-y-10">
      <JsonLd id="schema-guides-index" data={guidesIndexSchema} />

      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-slate-400">
        <Link href="/" className="hover:text-gold-300 transition-colors">
          Home
        </Link>
        <ChevronRight className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
        <span className="text-slate-200 font-medium">Guides</span>
      </nav>

      {/* Header */}
      <header className="space-y-3 max-w-3xl">
        <span className="badge-pro">XAU/USD RESEARCH &amp; EDUCATION</span>
        <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white tracking-tight">
          XAU/USD Order Flow, Liquidity &amp; Risk Management Guides
        </h1>
        <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
          Clear, quantitative guides explaining how to read live gold order book depth, interpret
          buyer vs. seller volume delta, understand modelled liquidity pools, and calculate exact
          XAU/USD lot sizes.
        </p>
      </header>

      {/* Guide cards */}
      <section aria-label="Available guides" className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {SEO_GUIDES.map((guide) => (
          <Link
            key={guide.slug}
            href={guide.path}
            className="card p-6 flex flex-col justify-between gap-4 transition hover:border-gold-300/40 group"
          >
            <div className="space-y-3">
              <span className="eyebrow block">{guide.eyebrow}</span>
              <h2 className="font-display text-lg font-bold text-white leading-snug group-hover:text-gold-200 transition-colors">
                {guide.title}
              </h2>
              <p className="text-xs text-slate-400 leading-relaxed">{guide.description}</p>
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-white/[0.06] text-xs">
              <span className="inline-flex items-center gap-1.5 text-slate-400">
                <Clock3 className="h-3.5 w-3.5 text-gold-300" aria-hidden="true" />
                {guide.readingMinutes} min read
              </span>
              <span className="inline-flex items-center gap-1 font-semibold text-gold-300">
                <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                Read
                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </span>
            </div>
          </Link>
        ))}
      </section>

      {/* Bottom CTA */}
      <section className="card p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-5 border-gold-300/25">
        <div className="space-y-1.5">
          <h2 className="font-display text-lg font-bold text-white">
            Ready to inspect live XAU/USD order flow?
          </h2>
          <p className="text-xs sm:text-sm text-slate-400">
            Explore real-time gold spot telemetry, interactive charts, and the lot sizing calculator.
          </p>
        </div>
        <div className="flex flex-wrap gap-3 shrink-0">
          <Link href="/dashboard" prefetch={false} className="btn-primary px-5 py-2.5 text-xs font-semibold shadow-gold">
            <span>Launch Dashboard</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          <Link href="/pricing" className="btn-secondary px-5 py-2.5 text-xs font-semibold">
            <span>View Pro Plans</span>
          </Link>
        </div>
      </section>
    </div>
  );
}
