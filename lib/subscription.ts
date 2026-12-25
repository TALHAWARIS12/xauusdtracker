import { prisma } from "@/lib/prisma";

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const DEFAULT_MAX_PERIOD_DAYS = 30;
const DEFAULT_MAX_PERIOD_MS = DEFAULT_MAX_PERIOD_DAYS * MS_PER_DAY;

export type EffectiveSubscriptionStatus =
  | "ACTIVE"
  | "EXPIRED"
  | "INACTIVE"
  | "CANCELED"
  | "SUSPENDED";

export interface SubscriptionInfo {
  isSubscribed: boolean;
  planId: string | null;
  previousPlanId: string | null;
  planName: string | null;
  status: EffectiveSubscriptionStatus;
  isExpired: boolean;
  currentPeriodEnd: Date | null;
  daysExpired: number | null;
  daysRemaining: number | null;
}

const INACTIVE_SUBSCRIPTION: SubscriptionInfo = {
  isSubscribed: false,
  planId: null,
  previousPlanId: null,
  planName: null,
  status: "INACTIVE",
  isExpired: false,
  currentPeriodEnd: null,
  daysExpired: null,
  daysRemaining: null,
};

/**
 * Resolves the effective expiration date for a subscription row.
 * If an ACTIVE subscription somehow lacks a `currentPeriodEnd` timestamp,
 * enforces a strict 30-day maximum ceiling from `updatedAt` so no unpaid
 * subscription can remain active past one month.
 */
function resolveEffectivePeriodEnd(sub: {
  status: string;
  currentPeriodEnd: Date | null;
  updatedAt?: Date | null;
}): Date | null {
  if (sub.currentPeriodEnd) {
    return sub.currentPeriodEnd;
  }
  if (sub.status === "ACTIVE" && sub.updatedAt) {
    return new Date(sub.updatedAt.getTime() + DEFAULT_MAX_PERIOD_MS);
  }
  return null;
}

/**
 * Verifies whether a given user holds an active, unexpired subscription in the database
 * AND that the user account itself is ACTIVE (not suspended).
 * Automatically revokes overdue ACTIVE subscriptions in PostgreSQL when detected.
 */
export async function getSubscriptionStatus(
  userId?: string | null,
  userEmail?: string | null
): Promise<boolean> {
  const info = await getUserSubscription(userId, { email: userEmail });
  return info.isSubscribed;
}

export interface GetUserSubscriptionOptions {
  email?: string | null;
  throwOnDbError?: boolean;
}

async function querySubscriptionRow(userId?: string | null, email?: string | null) {
  const selectFields = {
    userId: true,
    planId: true,
    status: true,
    currentPeriodEnd: true,
    updatedAt: true,
    plan: {
      select: {
        name: true,
        billingInterval: true,
      },
    },
    user: {
      select: {
        status: true,
      },
    },
  } as const;

  if (userId) {
    const byId = await prisma.subscription.findUnique({
      where: { userId },
      select: selectFields,
    });
    if (byId) {
      return { resolvedUserId: byId.userId ?? userId, subscription: byId };
    }
  }

  // Resilient email fallback when a session holds a valid email whose subscription
  // could not be resolved by userId alone.
  const normalizedEmail = email?.trim().toLowerCase();
  if (normalizedEmail && typeof prisma.user?.findUnique === "function") {
    const userByEmail = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: {
        id: true,
        status: true,
        subscription: {
          select: {
            userId: true,
            planId: true,
            status: true,
            currentPeriodEnd: true,
            updatedAt: true,
            plan: {
              select: {
                name: true,
                billingInterval: true,
              },
            },
          },
        },
      },
    });

    if (userByEmail?.subscription) {
      return {
        resolvedUserId: userByEmail.id,
        subscription: {
          ...userByEmail.subscription,
          user: { status: userByEmail.status },
        },
      };
    }
  }

  return { resolvedUserId: userId ?? null, subscription: null };
}

/**
 * Returns complete subscription details including expiry state and plan metadata.
 * When a user's `status` is still "ACTIVE" in the database but their `currentPeriodEnd`
 * has elapsed, this function atomically transitions the database record to "INACTIVE"
 * (preserving `currentPeriodEnd` so renewal prompts and audit history remain accurate).
 */
export async function getUserSubscription(
  userId?: string | null,
  options?: GetUserSubscriptionOptions
): Promise<SubscriptionInfo> {
  if (!userId && !options?.email) {
    return { ...INACTIVE_SUBSCRIPTION };
  }

  let queryResult: Awaited<ReturnType<typeof querySubscriptionRow>>;
  try {
    queryResult = await querySubscriptionRow(userId, options?.email);
  } catch (firstErr) {
    // Retry once after a brief delay to absorb transient serverless Postgres cold starts
    await new Promise((r) => setTimeout(r, 200));
    try {
      queryResult = await querySubscriptionRow(userId, options?.email);
    } catch (retryErr) {
      console.error("Error fetching user subscription details:", retryErr ?? firstErr);
      if (options?.throwOnDbError) {
        throw retryErr ?? firstErr;
      }
      return { ...INACTIVE_SUBSCRIPTION };
    }
  }

  try {
    const { resolvedUserId, subscription } = queryResult;

    if (!subscription) {
      return { ...INACTIVE_SUBSCRIPTION };
    }

    // Suspended accounts cannot access protected premium features
    if (subscription.user && subscription.user.status !== "ACTIVE") {
      return {
        isSubscribed: false,
        planId: null,
        previousPlanId: subscription.planId ?? null,
        planName: subscription.plan?.name ?? null,
        status: "SUSPENDED",
        isExpired: false,
        currentPeriodEnd: subscription.currentPeriodEnd,
        daysExpired: null,
        daysRemaining: null,
      };
    }

    const now = new Date();
    const effectivePeriodEnd = resolveEffectivePeriodEnd(subscription);
    const hasExpired = Boolean(
      effectivePeriodEnd && effectivePeriodEnd.getTime() <= now.getTime()
    );

    // AUTOMATIC REVOCATION: Immediately revoke overdue ACTIVE subscriptions in PostgreSQL.
    // Conditional WHERE clause guarantees race-safety if a renewal payment concurrently extends expiry.
    if (subscription.status === "ACTIVE" && hasExpired && resolvedUserId) {
      if (typeof prisma.subscription?.updateMany === "function") {
        await prisma.subscription
          .updateMany({
            where: {
              userId: resolvedUserId,
              status: "ACTIVE",
              ...(subscription.currentPeriodEnd
                ? { currentPeriodEnd: { lte: now } }
                : { currentPeriodEnd: null }),
            },
            data: {
              status: "INACTIVE",
              ...(!subscription.currentPeriodEnd && effectivePeriodEnd
                ? { currentPeriodEnd: effectivePeriodEnd }
                : {}),
            },
          })
          .catch((err) => {
            console.error(
              `[subscription] Auto-revocation write failed for userId=${resolvedUserId}:`,
              err
            );
          });
      }
    }

    const planName = subscription.plan?.name ?? null;
    const previousPlanId = subscription.planId ?? null;

    if (subscription.status === "CANCELED") {
      const daysExpired =
        hasExpired && effectivePeriodEnd
          ? Math.max(1, Math.ceil((now.getTime() - effectivePeriodEnd.getTime()) / MS_PER_DAY))
          : null;
      return {
        isSubscribed: false,
        planId: null,
        previousPlanId,
        planName,
        status: "CANCELED",
        isExpired: hasExpired,
        currentPeriodEnd: effectivePeriodEnd,
        daysExpired,
        daysRemaining: null,
      };
    }

    // Any subscription with an elapsed currentPeriodEnd (whether just auto-revoked
    // from ACTIVE or already reconciled to INACTIVE) is explicitly EXPIRED so the UI
    // notifies the user that their subscription ended and prompts them to pay/renew.
    if (hasExpired && effectivePeriodEnd) {
      const daysExpired = Math.max(
        1,
        Math.ceil((now.getTime() - effectivePeriodEnd.getTime()) / MS_PER_DAY)
      );
      return {
        isSubscribed: false,
        planId: null,
        previousPlanId,
        planName,
        status: "EXPIRED",
        isExpired: true,
        currentPeriodEnd: effectivePeriodEnd,
        daysExpired,
        daysRemaining: null,
      };
    }

    if (subscription.status === "ACTIVE") {
      const daysRemaining = effectivePeriodEnd
        ? Math.max(
            1,
            Math.ceil((effectivePeriodEnd.getTime() - now.getTime()) / MS_PER_DAY)
          )
        : null;
      return {
        isSubscribed: true,
        planId: subscription.planId ?? null,
        previousPlanId,
        planName,
        status: "ACTIVE",
        isExpired: false,
        currentPeriodEnd: effectivePeriodEnd,
        daysExpired: null,
        daysRemaining,
      };
    }

    return {
      isSubscribed: false,
      planId: null,
      previousPlanId,
      planName,
      status: "INACTIVE",
      isExpired: false,
      currentPeriodEnd: effectivePeriodEnd,
      daysExpired: null,
      daysRemaining: null,
    };
  } catch (error) {
    console.error("Error fetching user subscription details:", error);
    return { ...INACTIVE_SUBSCRIPTION };
  }
}

/**
 * Batch-revokes ALL overdue ACTIVE subscriptions across the database:
 * - Any ACTIVE subscription with `currentPeriodEnd <= now`
 * - Any ACTIVE subscription with `currentPeriodEnd = null` whose `updatedAt` is older than 30 days
 *
 * Preserves `currentPeriodEnd` so expired users see their exact expiry date and
 * receive clear pay-to-renew prompts across the Dashboard, Account, Pricing, and Checkout pages.
 * Records an AdminAuditEvent when one or more subscriptions are revoked.
 */
export async function revokeAllExpiredSubscriptions(options?: {
  reason?: string;
  actorEmail?: string;
  adminUserId?: string | null;
}) {
  const now = new Date();
  const nullFallbackCutoff = new Date(now.getTime() - DEFAULT_MAX_PERIOD_MS);

  const overdue = await prisma.subscription.findMany({
    where: {
      status: "ACTIVE",
      OR: [
        { currentPeriodEnd: { lte: now } },
        {
          currentPeriodEnd: null,
          updatedAt: { lte: nullFallbackCutoff },
        },
      ],
    },
    select: {
      id: true,
      userId: true,
      currentPeriodEnd: true,
      updatedAt: true,
    },
  });

  if (overdue.length === 0) {
    return {
      revokedCount: 0,
      revokedUserIds: [] as string[],
      checkedAt: now.toISOString(),
    };
  }

  const withPeriodEndIds = overdue
    .filter((s) => s.currentPeriodEnd !== null)
    .map((s) => s.id);
  const withoutPeriodEndIds = overdue
    .filter((s) => s.currentPeriodEnd === null)
    .map((s) => s.id);

  const actorEmail = options?.actorEmail || "system-cron@xauusdtracker.com";
  const auditReason =
    options?.reason ||
    `Automated expiry sweep revoked ${overdue.length} overdue subscription(s) past currentPeriodEnd.`;

  const revokedCount = await prisma.$transaction(async (tx) => {
    let count = 0;

    if (withPeriodEndIds.length > 0) {
      const res = await tx.subscription.updateMany({
        where: {
          id: { in: withPeriodEndIds },
          status: "ACTIVE",
          currentPeriodEnd: { lte: now },
        },
        data: { status: "INACTIVE" },
      });
      count += res.count;
    }

    if (withoutPeriodEndIds.length > 0) {
      const res = await tx.subscription.updateMany({
        where: {
          id: { in: withoutPeriodEndIds },
          status: "ACTIVE",
          currentPeriodEnd: null,
        },
        data: {
          status: "INACTIVE",
          currentPeriodEnd: now,
        },
      });
      count += res.count;
    }

    if (count > 0 && tx.adminAuditEvent?.create) {
      await tx.adminAuditEvent.create({
        data: {
          adminUserId: options?.adminUserId ?? null,
          actorEmail,
          targetUserId: null,
          action: "AUTO_REVOKE_EXPIRED_SUBSCRIPTIONS",
          reason: auditReason,
          entityType: "SUBSCRIPTION",
          entityId: `auto-sweep:${count}`,
          metadata: {
            revokedCount: count,
            checkedAt: now.toISOString(),
            sampleSubscriptionIds: overdue.slice(0, 25).map((s) => s.id),
          },
        },
      });
    }

    return count;
  });

  return {
    revokedCount,
    revokedUserIds: overdue.map((s) => s.userId),
    checkedAt: now.toISOString(),
  };
}
