import { Suspense } from "react";
import { auth } from "@/auth";
import { getUserSubscription } from "@/lib/subscription";
import { DashboardClient } from "@/components/dashboard/DashboardClient";
import { NOINDEX_ROBOTS } from "@/lib/seo";
import type { Metadata } from "next";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: "Live Gold Market Dashboard",
  description:
    "Real-time XAU/USD gold price telemetry, buyer vs seller volume ratio, live candlestick charts, order book depth, and automated trade signals.",
  robots: NOINDEX_ROBOTS,
};

function DashboardFallback() {
  return (
    <div className="container-app py-8 space-y-6">
      <div className="h-32 rounded-2xl bg-ink-800/40 border border-white/5 animate-pulse" />
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 h-96 rounded-2xl bg-ink-800/40 border border-white/5 animate-pulse" />
        <div className="h-96 rounded-2xl bg-ink-800/40 border border-white/5 animate-pulse" />
      </div>
    </div>
  );
}

export default async function DashboardPage() {
  let session = null;
  try {
    session = await auth();
  } catch (err) {
    console.error("[dashboard] Failed to resolve auth session:", err);
  }

  // Server-side database subscription check (also auto-revokes expired ACTIVE records)
  const subInfo = await getUserSubscription(session?.user?.id, {
    email: session?.user?.email,
  });

  return (
    <Suspense fallback={<DashboardFallback />}>
      <DashboardClient
        initialSubscribed={subInfo.isSubscribed}
        initialExpired={subInfo.isExpired}
        initialPlanId={subInfo.planId}
        initialPlanName={subInfo.planName}
        initialPreviousPlanId={subInfo.previousPlanId}
        initialPeriodEnd={
          subInfo.currentPeriodEnd ? subInfo.currentPeriodEnd.toISOString() : null
        }
        initialDaysExpired={subInfo.daysExpired}
        initialDaysRemaining={subInfo.daysRemaining}
        userEmail={session?.user?.email}
        userId={session?.user?.id ?? null}
        userRole={session?.user?.role ?? null}
      />
    </Suspense>
  );
}
