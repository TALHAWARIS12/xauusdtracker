import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { getUserSubscription } from "@/lib/subscription";
import { syncGooglePurchase, GooglePlayVerifyError } from "@/lib/google-play-sync";
import { GooglePlayConfigError } from "@/lib/google-play";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;

/**
 * Called by the Android app right after a Google Play purchase (and on "Restore purchases").
 * Body: { purchaseToken: string }
 * Signed-in user only (same session cookie as the rest of the app).
 */
export async function POST(req: Request) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ ok: false, error: "Please sign in first." }, { status: 401, headers: NO_STORE });
  }

  const body = await req.json().catch(() => ({}));
  const purchaseToken = typeof body?.purchaseToken === "string" ? body.purchaseToken.trim() : "";
  if (!purchaseToken || purchaseToken.length > 2048) {
    return NextResponse.json({ ok: false, error: "purchaseToken is required." }, { status: 400, headers: NO_STORE });
  }

  try {
    const result = await syncGooglePurchase(userId, purchaseToken);
    const info = await getUserSubscription(userId);
    return NextResponse.json(
      {
        ok: true,
        isSubscribed: info.isSubscribed,
        planId: info.planId,
        currentPeriodEnd: info.currentPeriodEnd,
        googleState: result.entitlement.state,
      },
      { headers: NO_STORE }
    );
  } catch (err) {
    if (err instanceof GooglePlayVerifyError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: err.status, headers: NO_STORE });
    }
    if (err instanceof GooglePlayConfigError) {
      console.error("Google Play is not configured:", err.message);
      return NextResponse.json(
        { ok: false, error: "Google Play billing is not available right now." },
        { status: 503, headers: NO_STORE }
      );
    }
    console.error("Google Play verify error:", err);
    return NextResponse.json(
      { ok: false, error: "Could not verify the purchase. Please try again." },
      { status: 502, headers: NO_STORE }
    );
  }
}
