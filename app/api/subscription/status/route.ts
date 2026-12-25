import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { getUserSubscription } from "@/lib/subscription";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
  Pragma: "no-cache",
  Vary: "Cookie",
} as const;

/**
 * Live authenticated subscription verification endpoint.
 * Always queries PostgreSQL and immediately auto-revokes any overdue ACTIVE subscription.
 */
export async function GET() {
  try {
    const session = await auth();
    if (!session?.user?.id && !session?.user?.email) {
      const unauthRes = NextResponse.json(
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
        { headers: NO_STORE_HEADERS }
      );
      unauthRes.cookies.delete("xauusd_logged_in");
      return unauthRes;
    }

    const sub = await getUserSubscription(session.user.id, {
      email: session.user.email,
      throwOnDbError: true,
    });

    const res = NextResponse.json(
      {
        authenticated: true,
        userId: session.user.id ?? null,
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
      { headers: NO_STORE_HEADERS }
    );

    // Sync client indicator cookie so pre-existing logged-in users with HttpOnly JWTs stay recognized on static/ISR pages
    res.cookies.set("xauusd_logged_in", "1", {
      path: "/",
      maxAge: 30 * 24 * 60 * 60,
      sameSite: "lax",
      httpOnly: false,
    });

    return res;
  } catch (error) {
    console.error("[api/subscription/status] Failed to check status:", error);
    return NextResponse.json(
      { error: "Unable to verify subscription status." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
