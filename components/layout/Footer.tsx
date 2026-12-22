import Link from "next/link";
import { Building2, MapPin } from "lucide-react";
import { BrandLogo } from "@/components/layout/BrandLogo";
import { COMPANY_INFO } from "@/lib/company";

export function Footer() {
  const supportGmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(
    COMPANY_INFO.supportEmail
  )}&su=${encodeURIComponent("Support & Complaints - XAUUSD Tracker")}`;

  return (
    <footer className="mt-16 border-t border-white/[0.06] bg-ink-950/60">
      <div className="container-app grid gap-10 py-12 md:grid-cols-5">
        <div className="space-y-4 md:col-span-2">
          <div className="flex items-center gap-2.5">
            <BrandLogo className="h-7 w-7" />
            <span className="font-display text-sm font-bold text-white">
              XAUUSD<span className="text-gold-300"> Tracker</span>
            </span>
          </div>
          <p className="max-w-md text-sm leading-relaxed text-slate-400">
            Real-time gold market analytics for traders — live spot price, buyer and seller
            sentiment, order flow and trade signals in one clean dashboard.
          </p>

          {/* Official Legal Entity & Registered Address */}
          <div
            id="footer-company-details"
            className="max-w-md rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5 space-y-1.5 text-xs"
          >
            <div className="flex items-center gap-2 font-semibold text-white">
              <Building2 className="h-3.5 w-3.5 text-gold-300 shrink-0" />
              <span>{COMPANY_INFO.legalName}</span>
              <span className="text-[10px] font-medium text-slate-400">
                ({COMPANY_INFO.jurisdiction})
              </span>
            </div>
            <address className="not-italic flex items-start gap-2 text-slate-400 leading-relaxed">
              <MapPin className="h-3.5 w-3.5 text-gold-300/80 shrink-0 mt-0.5" />
              <span>{COMPANY_INFO.address.full}</span>
            </address>
          </div>
        </div>

        <nav aria-label="Product">
          <p className="mb-3 font-display text-xs font-semibold uppercase tracking-wider text-slate-500">Product</p>
          <ul className="space-y-2 text-sm">
            <li><Link href="/dashboard" prefetch={false} className="text-slate-300 transition hover:text-white">Live Dashboard</Link></li>
            <li><Link href="/pricing" className="text-slate-300 transition hover:text-white">Pricing</Link></li>
            <li><Link href="/guides" className="text-slate-300 transition hover:text-white">Trading Guides</Link></li>
            <li><Link href="/account" prefetch={false} className="text-slate-300 transition hover:text-white">My Account</Link></li>
          </ul>
        </nav>

        <nav aria-label="Guides">
          <p className="mb-3 font-display text-xs font-semibold uppercase tracking-wider text-slate-500">Guides</p>
          <ul className="space-y-2 text-sm">
            <li><Link href="/guides/xauusd-order-flow-and-order-book" className="text-slate-300 transition hover:text-white">Order Flow &amp; Depth</Link></li>
            <li><Link href="/guides/xauusd-liquidity-zones-and-sessions" className="text-slate-300 transition hover:text-white">Liquidity &amp; Sessions</Link></li>
            <li><Link href="/guides/xauusd-position-size-and-risk-guide" className="text-slate-300 transition hover:text-white">Lot Sizing &amp; Risk</Link></li>
          </ul>
        </nav>

        <nav aria-label="Legal">
          <p className="mb-3 font-display text-xs font-semibold uppercase tracking-wider text-slate-500">Company &amp; Legal</p>
          <ul className="space-y-2 text-sm">
            <li><Link href="/company" className="text-gold-300 font-medium transition hover:text-gold-200">Company Details</Link></li>
            <li><Link href="/disclaimer" className="text-slate-300 transition hover:text-white">Risk Disclaimer</Link></li>
            <li><Link href="/privacy" className="text-slate-300 transition hover:text-white">Privacy Policy</Link></li>
            <li><Link href="/terms" className="text-slate-300 transition hover:text-white">Terms of Service</Link></li>
          </ul>
        </nav>
      </div>

      <div className="border-t border-white/[0.06] bg-ink-950/80">
        <div className="container-app flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between text-xs">
          <div className="flex flex-wrap items-center gap-2 text-slate-400">
            <span className="font-semibold text-gold-300">Got complaints or inquiries?</span>
            <span>Support Desk:</span>
            <a
              href={supportGmailUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono text-white underline hover:text-gold-300 transition"
              title={`Open Gmail to email ${COMPANY_INFO.supportEmail}`}
            >
              {COMPANY_INFO.supportEmail}
            </a>
          </div>
          <a
            href={supportGmailUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-gold-400/30 bg-gold-400/10 px-3 py-1 text-gold-300 hover:bg-gold-400/20 hover:text-white transition w-fit"
          >
            Send Complaint via Gmail →
          </a>
        </div>
      </div>

      <div className="border-t border-white/[0.04]">
        <div className="container-app flex flex-col gap-3 pt-6 pb-20 sm:pb-8 text-xs text-slate-500 md:flex-row md:items-start md:justify-between">
          <div className="space-y-1">
            <p className="text-slate-400 font-medium">
              © {new Date().getUTCFullYear()} {COMPANY_INFO.legalName} ({COMPANY_INFO.brandName}). All rights reserved.
            </p>
            <p className="text-[11px] text-slate-500">
              {COMPANY_INFO.legalName} · {COMPANY_INFO.address.full}
            </p>
          </div>
          <p className="max-w-2xl leading-relaxed md:text-right">
            Market data and analytics are provided for informational and educational purposes only and
            do not constitute financial advice. Liquidity zones and signals are model-based estimates.
            Trading gold involves substantial risk.
          </p>
        </div>
      </div>
    </footer>
  );
}
