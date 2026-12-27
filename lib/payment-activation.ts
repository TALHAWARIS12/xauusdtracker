import { Prisma, SubscriptionSource } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ensurePlanExists } from "@/lib/ensure-plans";
import { withDbRetry } from "@/lib/db-retry";

const REFERRAL_COMMISSION_PERCENT = 0.2;
const REFERRAL_REWARD_DAYS = 7;

export function mapProviderToSubscriptionSource(
  provider?: string | null
): SubscriptionSource {
  switch ((provider || "").trim().toUpperCase()) {
    case "PAYBILL":
      return "PAYBILL";
    case "NOWPAYMENTS":
      return "NOWPAYMENTS";
    case "INTASEND":
      return "INTASEND";
    case "PAYSTACK":
      return "PAYSTACK";
    case "MANUAL":
    case "MANUAL_OVERRIDE":
      return "MANUAL_OVERRIDE";
    case "REFERRAL":
      return "REFERRAL";
    case "GOOGLE_PLAY":
      return "GOOGLE_PLAY";
    default:
      return "STRIPE";
  }
}

export function resolvePlanDurationFromAmount(amount: number): {
  durationDays: number;
  targetPlanId: "daily" | "weekly" | "monthly" | "yearly";
} {
  if (amount >= 100) {
    return { durationDays: 365, targetPlanId: "yearly" };
  }
  if (amount <= 5) {
    return { durationDays: 1, targetPlanId: "daily" };
  }
  if (amount >= 8 && amount <= 15) {
    return { durationDays: 7, targetPlanId: "weekly" };
  }
  return { durationDays: 30, targetPlanId: "monthly" };
}

export async function activateSuccessfulPayment(
  paymentId: string,
  providerReference?: string,
  options?: { tx?: Prisma.TransactionClient }
) {
  const db = options?.tx ?? prisma;

  const transaction = await withDbRetry(() =>
    db.payment.findUnique({
      where: { id: paymentId },
      include: {
        user: {
          include: { subscription: true },
        },
      },
    })
  );

  if (!transaction) {
    return { success: false, error: "Payment not found" };
  }

  if (transaction.status === "COMPLETED") {
    return { success: true, alreadyCompleted: true, isSubscribed: true };
  }

  const { durationDays, targetPlanId } = resolvePlanDurationFromAmount(
    transaction.amount
  );

  const durationMs = durationDays * 24 * 60 * 60 * 1000;
  const existingSub = transaction.user?.subscription;
  const isCurrentlyActive =
    existingSub?.status === "ACTIVE" &&
    existingSub?.currentPeriodEnd &&
    existingSub.currentPeriodEnd.getTime() > Date.now();

  const baseTime = isCurrentlyActive
    ? existingSub!.currentPeriodEnd!.getTime()
    : Date.now();
  const currentPeriodEnd = new Date(baseTime + durationMs);

  const activePlanId = await ensurePlanExists(targetPlanId);
  const finalReference =
    providerReference || transaction.providerReference || paymentId;
  const resolvedSource = mapProviderToSubscriptionSource(transaction.provider);
  const confirmedAt = new Date();

  const paymentUpdateData = {
    status: "COMPLETED" as const,
    providerReference: finalReference,
    confirmedAt,
  };

  // Primary activation (either inside caller's tx or in its own atomic transaction with resilient fallback)
  if (options?.tx) {
    await options.tx.payment.update({
      where: { id: transaction.id },
      data: paymentUpdateData,
    });
    await options.tx.subscription.upsert({
      where: { userId: transaction.userId },
      create: {
        userId: transaction.userId,
        planId: activePlanId,
        status: "ACTIVE",
        source: resolvedSource,
        currentPeriodEnd,
      },
      update: {
        planId: activePlanId,
        status: "ACTIVE",
        source: resolvedSource,
        currentPeriodEnd,
      },
    });
  } else {
    try {
      await withDbRetry(() =>
        prisma.$transaction([
          prisma.payment.update({
            where: { id: transaction.id },
            data: paymentUpdateData,
          }),
          prisma.subscription.upsert({
            where: { userId: transaction.userId },
            create: {
              userId: transaction.userId,
              planId: activePlanId,
              status: "ACTIVE",
              source: resolvedSource,
              currentPeriodEnd,
            },
            update: {
              planId: activePlanId,
              status: "ACTIVE",
              source: resolvedSource,
              currentPeriodEnd,
            },
          }),
        ])
      );
    } catch (txError) {
      console.warn(
        "[payment-activation] Primary transaction failed; attempting resilient sequential activation:",
        txError
      );

      // Resilient fallback: activate subscription first (dropping planId only if FK fails), then mark payment COMPLETED
      try {
        await withDbRetry(() =>
          prisma.subscription.upsert({
            where: { userId: transaction.userId },
            create: {
              userId: transaction.userId,
              planId: activePlanId,
              status: "ACTIVE",
              source: resolvedSource,
              currentPeriodEnd,
            },
            update: {
              planId: activePlanId,
              status: "ACTIVE",
              source: resolvedSource,
              currentPeriodEnd,
            },
          })
        );
      } catch (subFkErr) {
        console.warn(
          "[payment-activation] Subscription upsert with planId failed; retrying without planId:",
          subFkErr
        );
        await withDbRetry(() =>
          prisma.subscription.upsert({
            where: { userId: transaction.userId },
            create: {
              userId: transaction.userId,
              status: "ACTIVE",
              source: resolvedSource,
              currentPeriodEnd,
            },
            update: {
              status: "ACTIVE",
              source: resolvedSource,
              currentPeriodEnd,
            },
          })
        );
      }

      try {
        await withDbRetry(() =>
          prisma.payment.update({
            where: { id: transaction.id },
            data: paymentUpdateData,
          })
        );
      } catch (payRefErr) {
        const payCode =
          typeof payRefErr === "object" && payRefErr !== null && "code" in payRefErr
            ? String((payRefErr as { code?: unknown }).code)
            : "";
        if (payCode === "P2002") {
          // Reference collided with another payment row; preserve existing reference while marking COMPLETED
          await withDbRetry(() =>
            prisma.payment.update({
              where: { id: transaction.id },
              data: {
                status: "COMPLETED",
                confirmedAt,
              },
            })
          );
        } else {
          throw payRefErr;
        }
      }
    }
  }

  // Non-blocking referral reward grant
  try {
    let referredByCode: string | null | undefined = transaction.user?.referredByCode;
    if (referredByCode === undefined && prisma.user?.findUnique) {
      const payingUser = await prisma.user.findUnique({
        where: { id: transaction.userId },
        select: { referredByCode: true },
      });
      referredByCode = payingUser?.referredByCode;
    }

    if (referredByCode && prisma.user?.findUnique) {
      const referrer = await prisma.user.findUnique({
        where: { referralCode: referredByCode },
        include: { subscription: true },
      });

      if (referrer && prisma.referralEarning?.findFirst) {
        const existingEarning = await prisma.referralEarning.findFirst({
          where: {
            referrerId: referrer.id,
            referredUserId: transaction.userId,
            status: { in: ["GRANTED", "PAID_OUT"] },
          },
        });

        if (!existingEarning) {
          const commissionUsd = parseFloat(
            (transaction.amount * REFERRAL_COMMISSION_PERCENT).toFixed(2)
          );

          const referrerSub = referrer.subscription;
          const referrerIsActive =
            referrerSub?.status === "ACTIVE" &&
            referrerSub?.currentPeriodEnd &&
            referrerSub.currentPeriodEnd.getTime() > Date.now();

          const referrerBaseTime = referrerIsActive
            ? referrerSub!.currentPeriodEnd!.getTime()
            : Date.now();

          const referrerNewEnd = new Date(
            referrerBaseTime + REFERRAL_REWARD_DAYS * 24 * 60 * 60 * 1000
          );

          await prisma.$transaction([
            prisma.referralEarning.create({
              data: {
                referrerId: referrer.id,
                referredUserId: transaction.userId,
                paymentId: transaction.id,
                commissionUsd,
                rewardDays: REFERRAL_REWARD_DAYS,
                status: "GRANTED",
                grantedAt: new Date(),
              },
            }),
            prisma.subscription.upsert({
              where: { userId: referrer.id },
              create: {
                userId: referrer.id,
                status: "ACTIVE",
                source: "REFERRAL",
                currentPeriodEnd: referrerNewEnd,
              },
              update: {
                status: "ACTIVE",
                currentPeriodEnd: referrerNewEnd,
              },
            }),
          ]);

          console.log(
            `Referral reward granted: referrer=${referrer.id} earned $${commissionUsd} commission + ${REFERRAL_REWARD_DAYS} free days for user ${transaction.userId}`
          );
        }
      }
    }
  } catch (referralError) {
    console.error("Referral reward error (non-critical):", referralError);
  }

  console.log(
    `Subscription activated for userId=${transaction.userId}, plan=${targetPlanId}, durationDays=${durationDays}, source=${resolvedSource}`
  );

  return {
    success: true,
    alreadyCompleted: false,
    isSubscribed: true,
    currentPeriodEnd,
    planId: activePlanId,
    durationDays,
    source: resolvedSource,
  };
}
