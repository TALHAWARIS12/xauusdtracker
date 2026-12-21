import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { getUserSubscription } from "@/lib/subscription";

export const dynamic = "force-dynamic";

/**
 * Live authenticated subscription verification endpoint.
 * Always queries PostgreSQL and immediately auto-revokes any overdue ACTIVE subscription.
 */
export async function GET() {
  try {
    const session = await auth();
    if (!session?.user?.id) {
    return NextResponse.json(
      {
        authenticated: false,
        userId: null,
        email: null,
        role: null,
        isSubscribed: false,
        isExpired: false,
        status: "INACTIVE",
        planId: null,
        previousPlanId: null,
        planName: null,
        currentPeriodEnd: null,
        daysExpired: null,
        daysRemaining: null,
      },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }

  const sub = await getUserSubscription(session.user.id);

  return NextResponse.json(
    {
      authenticated: true,
      userId: session.user.id,
      email: session.user.email ?? null,
      role: session.user.role ?? "USER",
      isSubscribed: sub.isSubscribed,
        isExpired: sub.isExpired,
        status: sub.status,
        planId: sub.planId,
        previousPlanId: sub.previousPlanId,
        planName: sub.planName,
        currentPeriodEnd: sub.currentPeriodEnd
          ? sub.currentPeriodEnd.toISOString()
          : null,
        daysExpired: sub.daysExpired,
        daysRemaining: sub.daysRemaining,
      },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (error) {
    console.error("[api/subscription/status] Failed to check status:", error);
    return NextResponse.json(
      { error: "Unable to verify subscription status." },
      { status: 500, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }
}
