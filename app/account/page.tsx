import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  User,
  Shield,
  CreditCard,
  LayoutDashboard,
  Zap,
  CheckCircle2,
  XCircle,
} from "lucide-react";
import { getUserSubscription } from "@/lib/subscription";
import { isApplePrivateRelayEmail } from "@/lib/auth/oauth-account";
import { ChangePasswordForm } from "@/components/account/ChangePasswordForm";
import { ReferralPanel } from "@/components/account/ReferralPanel";
import { ClientSubscriptionSync } from "@/components/layout/ClientSubscriptionSync";
import { getReferralStats } from "@/actions/referral-actions";
import { NOINDEX_ROBOTS } from "@/lib/seo";
import type { Metadata } from "next";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: "Account Overview",
  description: "Manage your XAUUSD Tracker profile, subscription clearance, password, and referral rewards.",
  robots: NOINDEX_ROBOTS,
};

export default async function AccountPage() {
  const session = await auth();

  if (!session?.user?.id) {
    redirect("/login?callbackUrl=/account");
  }

  // Enforces live expiry check and immediately revokes overdue ACTIVE rows in PostgreSQL
  const subInfo = await getUserSubscription(session.user.id, {
    email: session.user.email,
  });

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    include: {
      accounts: {
        select: { provider: true },
      },
      subscription: {
        include: { plan: true },
      },
      payments: {
        orderBy: { createdAt: "desc" },
        take: 5,
      },
    },
  });

  if (!user) {
    redirect("/login");
  }

  const linkedProviders = Array.from(
    new Set(user.accounts.map((a) => a.provider))
  );
  const hasPassword = Boolean(user.passwordHash);
  const isPrivateRelay = isApplePrivateRelayEmail(user.email);

  const sub = user.subscription;
  const isSubscribed = subInfo.isSubscribed;
  const isExpired = subInfo.isExpired;
  const referralStats = await getReferralStats();

  const renewPlanId = subInfo.previousPlanId === "yearly" ? "yearly" : "monthly";
  const renewHref = `/checkout?plan=${renewPlanId}&renew=1`;
  const formattedExpiry = subInfo.currentPeriodEnd
    ? new Date(subInfo.currentPeriodEnd).toLocaleDateString("en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
      })
    : null;

  const appUrl =
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXTAUTH_URL ||
    "https://xauusdtracker.com";

  return (
    <div className="container-app py-10 max-w-4xl space-y-8">
      <ClientSubscriptionSync
        authenticated
        userId={user.id}
        email={user.email}
        role={user.role}
        isSubscribed={subInfo.isSubscribed}
        isExpired={subInfo.isExpired}
        status={subInfo.status}
        planId={subInfo.planId}
        previousPlanId={subInfo.previousPlanId}
        planName={subInfo.planName}
        currentPeriodEnd={
          subInfo.currentPeriodEnd ? subInfo.currentPeriodEnd.toISOString() : null
        }
        daysExpired={subInfo.daysExpired}
        daysRemaining={subInfo.daysRemaining}
      />
      {/* Header Banner */}
      <div className="card p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gold-400/10 border border-gold-300/30 text-gold-300 shadow-gold">
            <User className="h-6 w-6" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold text-white tracking-tight">
              Account Overview
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">
              Email: <span className="text-white font-medium">{user.email}</span>
            </p>
          </div>
        </div>

        <Link
          href="/dashboard"
          className="btn-primary px-5 py-2.5 text-xs font-semibold shadow-gold self-start md:self-auto"
        >
          <LayoutDashboard className="h-4 w-4" />
          <span>Open Dashboard</span>
        </Link>
      </div>

      {/* Prominent Expired Subscription Payment Notice */}
      {!isSubscribed && isExpired && (
        <div
          id="account-subscription-expired-alert"
          role="alert"
          className="rounded-2xl border border-bear-400/45 bg-gradient-to-r from-bear-500/15 via-ink-900 to-gold-500/10 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-bear-400/40 bg-bear-500/15 text-bear-300">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <h2 className="text-sm font-bold text-white">
                Your {subInfo.planName || "Pro"} Subscription Expired
                {formattedExpiry ? ` on ${formattedExpiry}` : ""}
              </h2>
              <p className="text-xs text-slate-300 leading-relaxed">
                Your Pro clearance has been automatically revoked because your billing period ended
                {subInfo.daysExpired ? ` (${subInfo.daysExpired} day${subInfo.daysExpired === 1 ? "" : "s"} ago)` : ""}.
                Complete payment via M-Pesa Paybill (985050) or Crypto to reactivate immediately.
              </p>
            </div>
          </div>

          <Link
            href={renewHref}
            className="btn-primary px-4 py-2.5 text-xs font-bold shadow-gold shrink-0 flex items-center gap-1.5 self-start sm:self-auto"
            id="account-renew-banner-btn"
          >
            <CreditCard className="h-4 w-4" />
            <span>Pay &amp; Renew Now</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Credentials Profile */}
        <div className="card p-6 space-y-4">
          <div className="flex items-center gap-2 text-white font-bold text-xs uppercase border-b border-white/[0.06] pb-3">
            <Shield className="h-4 w-4 text-gold-300" />
            <span>Profile Details</span>
          </div>

          <div className="space-y-3 rounded-xl border border-white/[0.06] bg-white/[0.02] p-4 text-xs">
            {user.name && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">Name:</span>
                <span className="text-white font-medium text-right">{user.name}</span>
              </div>
            )}
            <div className="flex justify-between gap-2 items-center">
              <span className="text-slate-400">Email Address:</span>
              <span className="text-white font-medium text-right flex items-center gap-1.5 flex-wrap justify-end">
                <span>{user.email}</span>
                {isPrivateRelay && (
                  <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-slate-300">
                    Hide My Email
                  </span>
                )}
              </span>
            </div>
            <div className="flex justify-between gap-2 items-center">
              <span className="text-slate-400">Sign-in Methods:</span>
              <div className="flex items-center gap-1.5 flex-wrap justify-end">
                {hasPassword && (
                  <span className="rounded bg-white/[0.06] border border-white/10 px-2 py-0.5 text-[10px] font-semibold text-slate-200">
                    Password
                  </span>
                )}
                {linkedProviders.includes("google") && (
                  <span className="rounded bg-white/[0.06] border border-white/10 px-2 py-0.5 text-[10px] font-semibold text-slate-200">
                    Google
                  </span>
                )}
                {linkedProviders.includes("apple") && (
                  <span className="rounded bg-white/[0.06] border border-white/10 px-2 py-0.5 text-[10px] font-semibold text-slate-200">
                    Apple
                  </span>
                )}
              </div>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Account ID:</span>
              <span className="text-slate-300 font-mono text-[11px]">{user.id}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-slate-400">Role:</span>
              <span
                className={`badge text-[10px] uppercase font-bold ${
                  user.role === "ADMIN"
                    ? "bg-gold-400/10 text-gold-300 border border-gold-400/30"
                    : "bg-bull-400/10 text-bull-300 border border-bull-400/30"
                }`}
              >
                {user.role}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Member Since:</span>
              <span className="text-slate-300">
                {new Date(user.createdAt).toLocaleDateString("en-US", {
                  year: "numeric",
                  month: "short",
                  day: "numeric",
                })}
              </span>
            </div>
          </div>
        </div>

        {/* Subscription Status */}
        <div className="card p-6 space-y-4">
          <div className="flex items-center gap-2 text-white font-bold text-xs uppercase border-b border-white/[0.06] pb-3">
            <CreditCard className="h-4 w-4 text-gold-300" />
            <span>Subscription Status</span>
          </div>

          <div className="space-y-3 rounded-xl border border-white/[0.06] bg-white/[0.02] p-4 text-xs">
            <div className="flex justify-between items-center">
              <span className="text-slate-400">Clearance Status:</span>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase border ${
                  isSubscribed
                    ? "bg-bull-400/10 text-bull-300 border-bull-400/30"
                    : "bg-bear-400/10 text-bear-300 border-bear-400/30"
                }`}
              >
                {isSubscribed ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Pro Active</span>
                  </>
                ) : isExpired ? (
                  <>
                    <AlertTriangle className="h-3.5 w-3.5" />
                    <span>Expired · Revoked</span>
                  </>
                ) : (
                  <>
                    <XCircle className="h-3.5 w-3.5" />
                    <span>Free Plan</span>
                  </>
                )}
              </span>
            </div>

            <div className="flex justify-between gap-2">
              <span className="text-slate-400">Active Tier:</span>
              <span className="text-white font-medium text-right">
                {isSubscribed
                  ? sub?.plan?.name || "Pro Membership"
                  : isExpired
                  ? `Freemium (Expired: ${sub?.plan?.name || "Pro"})`
                  : "Freemium"}
              </span>
            </div>

            <div className="flex justify-between gap-2">
              <span className="text-slate-400">
                {isExpired && !isSubscribed ? "Expired On:" : "Period Expiry:"}
              </span>
              <span
                className={
                  isExpired && !isSubscribed
                    ? "text-bear-300 font-semibold"
                    : "text-slate-300"
                }
              >
                {formattedExpiry ? (
                  formattedExpiry
                ) : isSubscribed ? (
                  "Active"
                ) : (
                  "—"
                )}
              </span>
            </div>
          </div>

          <div className="pt-2">
            {!isSubscribed ? (
              <Link
                href={isExpired ? renewHref : "/pricing"}
                className="btn-primary w-full py-2.5 text-xs font-semibold shadow-gold"
                id="account-subscription-cta-btn"
              >
                {isExpired ? (
                  <>
                    <CreditCard className="h-4 w-4" />
                    <span>Pay &amp; Renew Pro Subscription</span>
                  </>
                ) : (
                  <>
                    <Zap className="h-4 w-4" />
                    <span>Upgrade to Pro</span>
                  </>
                )}
              </Link>
            ) : (
              <p className="text-[11px] text-slate-400 text-center">
                Your subscription is active
                {subInfo.daysRemaining
                  ? ` (${subInfo.daysRemaining} day${subInfo.daysRemaining === 1 ? "" : "s"} remaining)`
                  : ""}
                . All institutional data is unlocked.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Security & Passkey Management */}
      <ChangePasswordForm
        hasPassword={hasPassword}
        linkedProviders={linkedProviders}
      />

      {/* Refer & Earn Panel */}
      <ReferralPanel
        initialCode={referralStats.referralCode}
        totalReferrals={referralStats.totalReferrals}
        activeReferrals={referralStats.activeReferrals}
        totalRewardDays={referralStats.totalRewardDays}
        totalCommissionUsd={referralStats.totalCommissionUsd}
        earnings={referralStats.earnings}
        appUrl={appUrl}
      />

      {/* Payment History */}
      {user.payments && user.payments.length > 0 && (
        <div className="card overflow-hidden">
          <div className="border-b border-white/[0.06] bg-white/[0.02] px-6 py-4">
            <h2 className="text-sm font-semibold text-white">Recent Transactions</h2>
          </div>
          <div className="overflow-x-auto p-2">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/[0.06] text-slate-400">
                  <th className="px-4 py-2.5">Reference</th>
                  <th className="px-4 py-2.5">Amount</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.04] text-slate-300">
                {user.payments.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-3 font-mono text-slate-400">{p.providerReference || p.id}</td>
                    <td className="px-4 py-3 font-bold text-white tabular">
                      ${p.amount.toFixed(2)} {p.currency}
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded bg-bull-400/10 px-2 py-0.5 text-[10px] font-semibold text-bull-300 border border-bull-400/20">
                        {p.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-400">
                      {new Date(p.createdAt).toLocaleDateString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
