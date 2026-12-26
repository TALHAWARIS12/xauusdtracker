import Link from "next/link";
import type { Metadata } from "next";
import { Building2, Shield, Lock } from "lucide-react";
import { COMPANY_INFO } from "@/lib/company";
import { buildPublicMetadata, PUBLIC_ROUTE_SEO } from "@/lib/seo";
import { buildLegalPageSchema } from "@/lib/schema";
import { JsonLd } from "@/components/seo/JsonLd";

export const revalidate = 3600;

export const metadata: Metadata = buildPublicMetadata(PUBLIC_ROUTE_SEO.privacy);

const privacySchema = buildLegalPageSchema({
  name: "Privacy Policy — XAUUSD Tracker",
  breadcrumbLabel: "Privacy Policy",
  description: PUBLIC_ROUTE_SEO.privacy.description,
  path: PUBLIC_ROUTE_SEO.privacy.path,
});

export default function PrivacyPage() {
  return (
    <div className="flex-1 bg-terminal-black text-xs font-mono p-4 sm:p-6 lg:p-8 max-w-4xl mx-auto w-full space-y-6">
      <JsonLd id="schema-privacy" data={privacySchema} />
      <div className="bg-terminal-surface border border-terminal-border rounded-lg p-5 flex items-center gap-3.5">
        <div className="p-2.5 bg-terminal-card border border-terminal-gold/40 rounded-lg text-terminal-gold">
          <Shield className="w-6 h-6" />
        </div>
        <div>
          <h1 className="font-extrabold text-white text-base tracking-wider uppercase">
            PRIVACY POLICY // DATA GOVERNANCE
          </h1>
          <p className="text-terminal-subtext text-xs mt-0.5">
            {COMPANY_INFO.legalName} ({COMPANY_INFO.brandName}) Data Protection Standards
          </p>
        </div>
      </div>

      <div className="bg-terminal-surface border border-terminal-border rounded-lg p-6 space-y-6 text-gray-300 leading-relaxed">
        <section className="space-y-2 rounded-lg border border-terminal-gold/30 bg-terminal-card p-4">
          <h2 className="text-white font-bold text-sm flex items-center gap-2">
            <Building2 className="w-4 h-4 text-terminal-gold" />
            DATA CONTROLLER
          </h2>
          <p>
            <strong className="text-white">{COMPANY_INFO.legalName}</strong> ({COMPANY_INFO.entityType}, {COMPANY_INFO.jurisdiction}) is the data controller responsible for personal data collected through {COMPANY_INFO.brandName} ({COMPANY_INFO.websiteHost}).
          </p>
          <p className="text-terminal-subtext">
            Registered Address: <span className="text-white">{COMPANY_INFO.address.full}</span>
            <br />
            Privacy &amp; Support Desk:{" "}
            <a
              href={`mailto:${COMPANY_INFO.supportEmail}`}
              className="text-terminal-gold underline"
            >
              {COMPANY_INFO.supportEmail}
            </a>
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-white font-bold text-sm">1. INFORMATION WE COLLECT</h2>
          <p>
            We adhere to data minimization principles. We only collect information strictly required to operate your account and deliver service clearance:
          </p>
          <ul className="list-disc list-inside space-y-1 text-terminal-subtext">
            <li>Account identifier: Email address provided upon registration.</li>
            <li>Security passkey: Irreversible bcrypt-hashed password (salt rounds 10). Plaintext passwords are never logged or stored.</li>
            <li>Subscription metadata: Payment gateway references (M-Pesa Paybill confirmation references and NOWPayments invoice identifiers), plan tier, start and expiry dates, and confirmation status.</li>
            <li>Google Play purchases: When you subscribe in the Android app, Google Play gives us a purchase confirmation (order ID, product, status and period). We do not receive your card or bank details.</li>
            <li>Community posts: If you post on the Trader Profit wall, the name and profit amount you enter are shown publicly to other users.</li>
            <li>Referral data: Your referral code and the referrals made with it.</li>
            <li>Usage data: The page or screen visited, a hashed (not readable) IP address, browser or device type and referrer, used only for aggregate site statistics.</li>
            <li>On your device: The Android app stores your sign-in session and a few preferences on your device so that you stay signed in.</li>
          </ul>
        </section>

        <section className="space-y-2">
          <h2 className="text-white font-bold text-sm flex items-center gap-2">
            <Lock className="w-4 h-4 text-terminal-gold" />
            2. PAYMENT DATA SECURITY
          </h2>
          <p>
            Cryptocurrency payments are processed through NOWPayments, and M-Pesa Paybill payments are verified using your submitted transaction reference. {COMPANY_INFO.legalName} never receives, stores, or processes private wallet keys, seed phrases, M-Pesa PINs, or raw credit card numbers on our infrastructure.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-white font-bold text-sm">SHARING &amp; SECURITY</h2>
          <p>
            We do not sell your personal data. We share it only with the service providers needed to run the service: our hosting and database providers, and payment providers (Google Play, M-Pesa Paybill and NOWPayments) for the payments you choose to make. Data is sent over encrypted connections (HTTPS).
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-white font-bold text-sm">3. LOGGING &amp; COOKIES</h2>
          <p>
            We use encrypted session cookies strictly for authentication and route authorization (NextAuth JWT session tokens). We do not deploy third-party advertising cookies, cross-site trackers, or behavioral tracking scripts.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-white font-bold text-sm">4. DATA RETENTION, COMPLAINTS &amp; SUPPORT</h2>
          <p>
            Account records are retained for the duration of your active account and as required for billing audit compliance. You may submit complaints, privacy requests, or request account deletion by contacting {COMPANY_INFO.legalName} at{" "}
            <a
              href={`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(COMPANY_INFO.supportEmail)}&su=Support%20%26%20Complaints`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-terminal-gold underline font-mono"
            >
              {COMPANY_INFO.supportEmail}
            </a>{" "}
            or by mail at {COMPANY_INFO.address.full}.
          </p>
          <p>
            You can delete your account yourself in the Android app (Account &gt; Delete account) or by following the instructions at{" "}
            <Link href="/delete-account" className="text-terminal-gold underline font-mono">
              {COMPANY_INFO.websiteHost}/delete-account
            </Link>
            .
          </p>
        </section>

        <div className="pt-4 border-t border-terminal-border flex flex-wrap justify-between items-center gap-3 text-xs">
          <span className="text-terminal-subtext">
            {COMPANY_INFO.legalName} · Effective: December 2026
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
