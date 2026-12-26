import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { syncGooglePurchase } from "@/lib/google-play-sync";

export const dynamic = "force-dynamic";

function secretMatches(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Google Play real-time developer notifications (Pub/Sub push subscription).
 * Push endpoint to configure in Google Cloud:
 *   https://www.xauusdtracker.com/api/webhooks/google-play?secret=<GOOGLE_PLAY_RTDN_SECRET>
 *
 * The notification only carries a purchase token. We never trust its content: we look the
 * token up in our database and ask Google for the real, current state.
 */
export async function POST(req: NextRequest) {
  const expected = process.env.GOOGLE_PLAY_RTDN_SECRET?.trim();
  const provided = req.nextUrl.searchParams.get("secret") || "";
  if (!expected || !secretMatches(provided, expected)) {
    return new Response("Unauthorized", { status: 401 });
  }

  let envelope: any;
  try {
    envelope = await req.json();
  } catch {
    return new Response("Malformed JSON", { status: 400 });
  }

  let message: any;
  try {
    const data = envelope?.message?.data;
    message = JSON.parse(Buffer.from(String(data || ""), "base64").toString("utf8"));
  } catch {
    // Acknowledge (200) so Pub/Sub does not retry a message we can never read.
    return NextResponse.json({ received: true, skipped: "unreadable" });
  }

  const notification = message?.subscriptionNotification;
  const purchaseToken: string | undefined = notification?.purchaseToken;
  if (!purchaseToken) {
    // testNotification and other types (one-time products, voided purchases) are ignored.
    return NextResponse.json({ received: true, skipped: "not_a_subscription_event" });
  }

  const row = await prisma.subscription.findUnique({
    where: { googlePurchaseToken: purchaseToken },
    select: { userId: true },
  });
  if (!row) {
    // Purchase not linked to an account yet (the app will verify it after purchase).
    return NextResponse.json({ received: true, skipped: "unknown_token" });
  }

  try {
    await syncGooglePurchase(row.userId, purchaseToken);
    return NextResponse.json({ received: true });
  } catch (err) {
    console.error("Google Play RTDN sync error:", err);
    // Non-2xx makes Pub/Sub retry later.
    return NextResponse.json({ error: "sync_failed" }, { status: 500 });
  }
}
