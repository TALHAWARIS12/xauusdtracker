import Link from "next/link";
import { ArrowRight, BookOpen, ChevronRight, Clock3, HelpCircle, ShieldAlert } from "lucide-react";
import { getRelatedGuides, type SeoGuide } from "@/lib/guides";

interface GuidePageViewProps {
  guide: SeoGuide;
}

export function GuidePageView({ guide }: GuidePageViewProps) {
  const related = getRelatedGuides(guide);

  return (
    <article className="container-app max-w-4xl py-12 space-y-10">
      {/* Breadcrumb navigation */}
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
        <Link href="/" className="hover:text-gold-300 transition-colors">
          Home
        </Link>
        <ChevronRight className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
        <Link href="/guides" className="hover:text-gold-300 transition-colors">
          Guides
        </Link>
        <ChevronRight className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
        <span className="text-slate-200 font-medium">{guide.title}</span>
      </nav>

      {/* Hero header */}
      <header className="space-y-4 border-b border-white/[0.08] pb-8">
        <div className="flex flex-wrap items-center gap-3">
          <span className="badge-pro">{guide.eyebrow}</span>
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
            <Clock3 className="h-3.5 w-3.5 text-gold-300" aria-hidden="true" />
            {guide.readingMinutes} min read · Updated {guide.updatedAt}
          </span>
        </div>

        <h1 className="font-display text-3xl sm:text-4xl lg:text-[42px] font-extrabold tracking-tight text-white leading-[1.15]">
          {guide.h1}
        </h1>

        <p className="text-base text-slate-300 leading-relaxed max-w-3xl">{guide.subtitle}</p>

        {/* Quick table of contents */}
        <nav aria-label="On this page" className="pt-2">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
            In this guide
          </p>
          <ul className="flex flex-wrap gap-2 text-xs">
            {guide.sections.map((section) => (
              <li key={section.id}>
                <a
                  href={`#${section.id}`}
                  className="inline-flex items-center rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-slate-300 transition hover:border-gold-300/40 hover:text-gold-200"
                >
                  {section.heading}
                </a>
              </li>
            ))}
            <li>
              <a
                href="#faq"
                className="inline-flex items-center rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-slate-300 transition hover:border-gold-300/40 hover:text-gold-200"
              >
                Frequently Asked Questions
              </a>
            </li>
          </ul>
        </nav>
      </header>

      {/* GEO & Featured Snippet optimized sections */}
      <div className="space-y-8">
        {guide.sections.map((section) => (
          <section
            key={section.id}
            id={section.id}
            className="card p-6 sm:p-7 space-y-5 scroll-mt-24"
          >
            <h2 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
              {section.heading}
            </h2>

            {/* Direct 40–60 word factual answer for Featured Snippets & AI Overviews */}
            <p className="text-sm sm:text-[15px] leading-relaxed text-slate-200">
              {section.directAnswer}
            </p>

            {section.bullets && section.bullets.length > 0 && (
              <ul className="space-y-3 pt-1">
                {section.bullets.map((item) => (
                  <li
                    key={item.label}
                    className="card-muted p-4 grid grid-cols-[3px_1fr] gap-3.5"
                  >
                    <span
                      aria-hidden="true"
                      className="rounded-full bg-gradient-to-b from-gold-300 to-gold-500/20"
                    />
                    <div className="space-y-1">
                      <h3 className="text-sm font-semibold text-white">{item.label}</h3>
                      <p className="text-xs sm:text-sm leading-relaxed text-slate-400">
                        {item.detail}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {section.table && (
              <div className="overflow-x-auto rounded-xl border border-white/[0.07] bg-ink-950/60">
                <table className="w-full text-left text-xs sm:text-sm">
                  <caption className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-gold-300 border-b border-white/[0.06] bg-white/[0.02]">
                    {section.table.caption}
                  </caption>
                  <thead>
                    <tr className="border-b border-white/[0.06] text-xs font-semibold text-slate-300 bg-white/[0.02]">
                      {section.table.headers.map((header) => (
                        <th key={header} scope="col" className="px-4 py-3 whitespace-nowrap">
                          {header}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05] text-slate-300">
                    {section.table.rows.map((row, idx) => (
                      <tr key={idx} className="hover:bg-white/[0.02] transition-colors">
                        {row.map((cell, cellIdx) => (
                          <td
                            key={cellIdx}
                            className={`px-4 py-3 leading-relaxed ${
                              cellIdx === 0 ? "font-semibold text-white whitespace-nowrap" : "text-slate-300"
                            }`}
                          >
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        ))}
      </div>

      {/* Educational disclaimer callout */}
      <aside className="card-muted p-4 sm:p-5 flex items-start gap-3 border-gold-400/20 bg-gold-400/[0.04]">
        <ShieldAlert className="h-5 w-5 text-gold-300 shrink-0 mt-0.5" aria-hidden="true" />
        <p className="text-xs leading-relaxed text-slate-300">
          <strong className="text-white">Analytical Information Only:</strong> XAUUSD Tracker provides
          real-time market data normalization and model-based analytics strictly for educational and
          research purposes. Nothing on this page is financial advice. Read our full{" "}
          <Link href="/disclaimer" className="text-gold-300 underline hover:text-gold-200">
            Risk Disclosure &amp; Disclaimer
          </Link>
          .
        </p>
      </aside>

      {/* On-Page FAQ section synced with FAQPage JSON-LD */}
      <section id="faq" className="space-y-4 scroll-mt-24">
        <div className="flex items-center gap-2 border-b border-white/[0.08] pb-3">
          <HelpCircle className="h-5 w-5 text-gold-300" aria-hidden="true" />
          <h2 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
            Frequently Asked Questions
          </h2>
        </div>

        <div className="grid gap-3">
          {guide.faqs.map((faq) => (
            <div key={faq.question} className="card p-5 space-y-2">
              <h3 className="font-display text-sm sm:text-base font-semibold text-white">
                {faq.question}
              </h3>
              <p className="text-xs sm:text-sm leading-relaxed text-slate-300">{faq.answer}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Related Guides — contextual internal linking */}
      <section aria-labelledby="related-guides-heading" className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 id="related-guides-heading" className="font-display text-lg font-bold text-white">
            Related XAU/USD Trading Guides
          </h2>
          <Link href="/guides" className="text-xs font-semibold text-gold-300 hover:text-gold-200">
            All Guides →
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {related.map((item) => (
            <Link
              key={item.slug}
              href={item.path}
              className="card p-5 space-y-2 transition hover:border-gold-300/40 group"
            >
              <span className="eyebrow block">{item.eyebrow}</span>
              <h3 className="font-display text-base font-semibold text-white group-hover:text-gold-200 transition-colors">
                {item.title}
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">{item.description}</p>
              <span className="inline-flex items-center gap-1 pt-1 text-xs font-semibold text-gold-300">
                <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                Read guide
                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* Conversion CTA */}
      <section className="card p-6 sm:p-8 text-center space-y-4 border-gold-300/30 bg-gradient-to-b from-ink-900 to-ink-950 shadow-glow">
        <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
          Apply These Concepts on the Live XAU/USD Dashboard
        </h2>
        <p className="text-xs sm:text-sm text-slate-300 max-w-xl mx-auto leading-relaxed">
          Inspect live 100ms Binance Futures order book depth, real-time buyer vs. seller volume
          delta, and automated risk/reward lot sizing in one clean workspace.
        </p>
        <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-1">
          <Link href="/dashboard" className="btn-primary w-full sm:w-auto px-6 py-3 text-xs font-semibold shadow-gold">
            <span>Open Live Dashboard</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          <Link href="/pricing" className="btn-secondary w-full sm:w-auto px-6 py-3 text-xs font-semibold">
            <span>Compare Free vs. Pro Plans</span>
          </Link>
        </div>
      </section>
    </article>
  );
}
