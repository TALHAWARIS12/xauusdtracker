import Link from "next/link";
import type { Metadata } from "next";
import { Trash2 } from "lucide-react";
import { COMPANY_INFO } from "@/lib/company";

export const revalidate = 3600;

export const metadata: Metadata = {
  title: "Delete your account | XAUUSD Tracker",
  description:
    "How to delete your XAUUSD Tracker account and the data linked to it, what is deleted and what we must keep.",
  alternates: { canonical: "/delete-account" },
  robots: { index: true, follow: true },
};

export default function DeleteAccountPage() {
  return (
    <div className="flex-1 bg-terminal-black text-xs font-mono p-4 sm:p-6 lg:p-8 max-w-4xl mx-auto w-full space-y-6">
      <div className="bg-terminal-surface border border-terminal-border rounded-lg p-5 flex items-center gap-3.5">
        <div className="p-2.5 bg-terminal-card border border-terminal-gold/40 rounded-lg text-terminal-gold">
          <Trash2 className="w-6 h-6" />
        </div>
        <div>
          <h1 className="font-extrabold text-white text-base tracking-wider uppercase">
            Delete your {COMPANY_INFO.brandName} account
          </h1>
          <p className="text-terminal-subtext text-xs mt-0.5">
            {COMPANY_INFO.brandName} is operated by {COMPANY_INFO.legalName}.
          </p>
        </div>
      </div>

      <div className="bg-terminal-surface border border-terminal-border rounded-lg p-6 space-y-6 text-gray-300 leading-relaxed">
        <section className="space-y-2">
          <h2 className="text-white font-bold text-sm">HOW TO DELETE YOUR ACCOUNT</h2>
          <ul className="list-disc list-inside space-y-1 text-terminal-subtext">
            <li>
              <span className="text-white">In the Android app:</span> open Account &gt; Delete account and confirm with your password. Your account is deleted immediately.
            </li>
            <li>
              <span className="text-white">By email:</span> write to{" "}
              <a href={`mailto:${COMPANY_INFO.supportEmail}?subject=Delete%20my%20XAUUSD%20Tracker%20account`} className="text-terminal-gold underline">
                {COMPANY_INFO.supportEmail}
              </a>{" "}
              from the email address of your account with the subject &ldquo;Delete my XAUUSD Tracker account&rdquo;. We confirm the request with you and delete the account within 30 days.
            </li>
          </ul>
        </section>

        <section className="space-y-2">
          <h2 className="text-white font-bold text-sm">WHAT WE DELETE</h2>
          <p>
            Your email address, password hash, referral code and referral links, subscription status, onboarding progress and sign-in sessions.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-white font-bold text-sm">WHAT WE MAY KEEP</h2>
          <p>
            Payment confirmation records (amount, date and provider reference) may be kept for the period required by accounting and tax rules. They are no longer linked to your sign-in details. Anything you posted on the Trader Profit wall can be removed on request by email.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-white font-bold text-sm">ACTIVE SUBSCRIPTIONS</h2>
          <p>
            Deleting your account does not cancel a Google Play subscription. Cancel it first in Google Play (Play Store &gt; Profile &gt; Payments &amp; subscriptions &gt; Subscriptions), or Google will keep charging you.
          </p>
        </section>

        <div className="pt-4 border-t border-terminal-border flex flex-wrap justify-between items-center gap-3 text-xs">
          <span className="text-terminal-subtext">{COMPANY_INFO.legalName}</span>
          <div className="flex items-center gap-4">
            <Link href="/privacy" className="text-slate-300 hover:text-white underline">
              Privacy Policy
            </Link>
            <Link href="/terms" className="text-slate-300 hover:text-white underline">
              Terms
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
