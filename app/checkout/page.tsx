import { auth } from "@/auth";
import { getUserSubscription } from "@/lib/subscription";
import { CheckoutClient } from "@/components/checkout/CheckoutClient";
import { ClientSubscriptionSync } from "@/components/layout/ClientSubscriptionSync";
import { NOINDEX_ROBOTS } from "@/lib/seo";
import type { Metadata } from "next";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: "Secure Checkout — M-Pesa Paybill & Crypto",
  description:
    "Subscribe to XAUUSD Tracker using M-Pesa Paybill (985050) or Cryptocurrency via NOWPayments.",
  robots: NOINDEX_ROBOTS,
};

interface CheckoutPageProps {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

export default async function CheckoutPage({ searchParams }: CheckoutPageProps) {
  const session = await auth();
  const subInfo = await getUserSubscription(session?.user?.id, {
    email: session?.user?.email,
  });
  const params = await searchParams;
  const planParam = typeof params.plan === "string" ? params.plan : "monthly";
  const renewParam = params.renew === "1" || params.renew === "true";

  return (
    <>
      {session?.user?.id && (
        <ClientSubscriptionSync
          authenticated
          userId={session.user.id}
          email={session.user.email ?? null}
          role={session.user.role ?? "USER"}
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
      )}
      <CheckoutClient
        initialPlanId={planParam}
        userEmail={session?.user?.email}
        currentPlanId={subInfo.planId}
        isSubscribed={subInfo.isSubscribed}
        isExpired={subInfo.isExpired || (!subInfo.isSubscribed && renewParam)}
        previousPlanName={subInfo.planName}
        expiredAt={subInfo.currentPeriodEnd ? subInfo.currentPeriodEnd.toISOString() : null}
        daysExpired={subInfo.daysExpired}
      />
    </>
  );
}
