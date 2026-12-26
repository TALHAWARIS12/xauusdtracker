import { prisma } from "@/lib/prisma";
import { ensurePlanExists } from "@/lib/ensure-plans";
import { getPlanById } from "@/lib/plan-config";
import {
  GOOGLE_PLAY_PRODUCT_ID,
  acknowledgeSubscription,
  fetchSubscriptionPurchase,
  resolveEntitlement,
  type GoogleEntitlement,
} from "@/lib/google-play";

export class GooglePlayVerifyError extends Error {
  constructor(
    message: string,
    public readonly status: number = 400
  ) {
    super(message);
  }
}

export interface GoogleSyncResult {
  entitlement: GoogleEntitlement;
  currentPeriodEnd: Date | null;
}

/**
 * Asks Google for the latest state of a purchase token and writes the result into the
 * user's Subscription row. Used by the app (right after a purchase) and by the Google
 * real-time notifications (renewals, cancellations, refunds).
 *
 * Never trusts anything sent by the app except the purchase token itself.
 */
export async function syncGooglePurchase(
  userId: string,
  purchaseToken: string
): Promise<GoogleSyncResult> {
  const purchase = await fetchSubscriptionPurchase(purchaseToken);
  const entitlement = resolveEntitlement(purchase);

  if (entitlement.productId !== GOOGLE_PLAY_PRODUCT_ID) {
    throw new GooglePlayVerifyError("This purchase is not an XAUUSD Tracker Pro subscription.");
  }

  // The app tags every purchase with the signed-in user's id. If Google says it belongs to a
  // different account, someone is replaying another person's token.
  const taggedUser = purchase.externalAccountIdentifiers?.obfuscatedExternalAccountId;
  if (taggedUser && taggedUser !== userId) {
    throw new GooglePlayVerifyError("This purchase belongs to a different account.", 403);
  }

  const holder = await prisma.subscription.findUnique({
    where: { googlePurchaseToken: purchaseToken },
    select: { userId: true },
  });
  if (holder && holder.userId !== userId) {
    throw new GooglePlayVerifyError("This purchase is already linked to another account.", 409);
  }

  const existing = await prisma.subscription.findUnique({ where: { userId } });
  const existingActive =
    existing?.status === "ACTIVE" &&
    !!existing.currentPeriodEnd &&
    existing.currentPeriodEnd.getTime() > Date.now();
  const existingIsOtherSource = existing?.source !== "GOOGLE_PLAY";

  if (entitlement.hasAccess && entitlement.expiresAt && entitlement.planId) {
    // Do not cut short a user who also paid through the website for a longer period.
    const currentPeriodEnd =
      existingActive && existingIsOtherSource && existing!.currentPeriodEnd! > entitlement.expiresAt
        ? existing!.currentPeriodEnd!
        : entitlement.expiresAt;

    const planId = await ensurePlanExists(entitlement.planId);
    await prisma.subscription.upsert({
      where: { userId },
      create: {
        userId,
        planId,
        status: "ACTIVE",
        source: "GOOGLE_PLAY",
        currentPeriodEnd,
        googlePurchaseToken: purchaseToken,
      },
      update: {
        planId,
        status: "ACTIVE",
        source: "GOOGLE_PLAY",
        currentPeriodEnd,
        googlePurchaseToken: purchaseToken,
      },
    });

    if (purchase.latestOrderId) {
      const price = getPlanById(entitlement.planId).priceUsd;
      await prisma.payment.upsert({
        where: { providerReference: purchase.latestOrderId },
        create: {
          userId,
          provider: "GOOGLE_PLAY",
          providerReference: purchase.latestOrderId,
          amount: price,
          currency: "USD",
          status: "COMPLETED",
          confirmedAt: new Date(),
        },
        update: {},
      });
    }

    if (purchase.acknowledgementState === "ACKNOWLEDGEMENT_STATE_PENDING") {
      try {
        await acknowledgeSubscription(GOOGLE_PLAY_PRODUCT_ID, purchaseToken);
      } catch (err) {
        // Not fatal: Google keeps the purchase open for 3 days and the next sync retries.
        console.error("Google Play acknowledge failed:", err);
      }
    }

    return { entitlement, currentPeriodEnd };
  }

  // No access (expired, on hold, refunded, pending). Only touch rows that Google created,
  // so a user who also paid through the website keeps that access.
  if (existing && existing.source === "GOOGLE_PLAY") {
    await prisma.subscription.update({
      where: { userId },
      data: {
        status: entitlement.state === "SUBSCRIPTION_STATE_CANCELED" ? "CANCELED" : "INACTIVE",
        currentPeriodEnd: entitlement.expiresAt ?? existing.currentPeriodEnd,
        googlePurchaseToken: purchaseToken,
      },
    });
  }

  return { entitlement, currentPeriodEnd: existing?.currentPeriodEnd ?? null };
}
