import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withDbRetry } from "@/lib/db-retry";
import { AdminServiceError } from "@/lib/admin/http";
import { recordAuditEvent } from "@/lib/admin/audit";
import { ensurePlanExists } from "@/lib/ensure-plans";
import {
  AdminActor,
  deriveEffectiveSubscriptionStatus,
} from "@/lib/admin/users-service";

export interface ListSubscriptionsParams {
  page: number;
  pageSize: number;
  search?: string;
  status?: "ALL" | "ACTIVE" | "EXPIRED" | "INACTIVE" | "CANCELED";
  source?: string;
  planId?: string;
}

export async function listSubscriptions(params: ListSubscriptionsParams) {
  const now = new Date();
  const where: Prisma.SubscriptionWhereInput = {};

  if (params.status && params.status !== "ALL") {
    if (params.status === "ACTIVE") {
      where.status = "ACTIVE";
      where.OR = [{ currentPeriodEnd: null }, { currentPeriodEnd: { gt: now } }];
    } else if (params.status === "EXPIRED") {
      where.status = { in: ["ACTIVE", "INACTIVE"] };
      where.currentPeriodEnd = { lte: now };
    } else if (params.status === "INACTIVE") {
      where.status = "INACTIVE";
      where.currentPeriodEnd = null;
    } else {
      where.status = params.status;
    }
  }

  if (params.source && params.source !== "ALL") {
    where.source = params.source as any;
  }

  if (params.planId && params.planId !== "ALL") {
    where.planId = params.planId;
  }

  if (params.search && params.search.trim()) {
    const q = params.search.trim();
    where.user = {
      OR: [
        { email: { contains: q, mode: "insensitive" } },
        { id: { contains: q, mode: "insensitive" } },
      ],
    };
  }

  const skip = (params.page - 1) * params.pageSize;

  const [total, rows] = await Promise.all([
    prisma.subscription.count({ where }),
    prisma.subscription.findMany({
      where,
      orderBy: [{ updatedAt: "desc" }],
      skip,
      take: params.pageSize,
      include: {
        plan: {
          select: { id: true, name: true, priceUsd: true, billingInterval: true },
        },
        user: {
          select: {
            id: true,
            email: true,
            role: true,
            status: true,
            payments: {
              orderBy: { createdAt: "desc" },
              take: 1,
              select: {
                id: true,
                provider: true,
                providerReference: true,
                amount: true,
                status: true,
                createdAt: true,
              },
            },
          },
        },
      },
    }),
  ]);

  return {
    items: rows.map((sub) => {
      const latestPayment = sub.user.payments[0] ?? null;
      return {
        id: sub.id,
        userId: sub.userId,
        userEmail: sub.user.email,
        userStatus: sub.user.status,
        planId: sub.planId,
        planName: sub.plan?.name ?? null,
        planPriceUsd: sub.plan?.priceUsd ?? null,
        billingInterval: sub.plan?.billingInterval ?? null,
        rawStatus: sub.status,
        effectiveStatus: deriveEffectiveSubscriptionStatus(
          sub,
          now,
          sub.user.status
        ),
        source: sub.source,
        currentPeriodEnd: sub.currentPeriodEnd?.toISOString() ?? null,
        createdAt: sub.createdAt.toISOString(),
        updatedAt: sub.updatedAt.toISOString(),
        latestPayment: latestPayment
          ? {
              id: latestPayment.id,
              provider: latestPayment.provider,
              providerReference: latestPayment.providerReference,
              amount: latestPayment.amount,
              status: latestPayment.status,
              createdAt: latestPayment.createdAt.toISOString(),
            }
          : null,
      };
    }),
    pagination: {
      page: params.page,
      pageSize: params.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / params.pageSize)),
    },
  };
}

export async function manageUserSubscription(
  actor: AdminActor,
  targetUserId: string,
  input: {
    action: "GRANT" | "EXTEND" | "SET_EXPIRY" | "REVOKE" | "CANCEL";
    planId?: string;
    durationDays?: number;
    expiresAt?: string;
    reason?: string;
  }
) {
  const targetUser = await withDbRetry(() =>
    prisma.user.findUnique({
      where: { id: targetUserId },
      select: {
        id: true,
        email: true,
        subscription: true,
      },
    })
  );

  if (!targetUser) {
    throw new AdminServiceError("Target user not found.", 404, "USER_NOT_FOUND");
  }

  const now = new Date();
  const existingSub = targetUser.subscription;

  if (input.action === "REVOKE") {
    const auditReason =
      (input.reason && input.reason.trim()) ||
      "Manual VIP clearance revoked by administrator.";

    const updated = await prisma.$transaction(async (tx) => {
      const sub = await tx.subscription.upsert({
        where: { userId: targetUser.id },
        create: {
          userId: targetUser.id,
          status: "INACTIVE",
          source: "MANUAL_OVERRIDE",
          currentPeriodEnd: null,
        },
        update: {
          status: "INACTIVE",
          source: "MANUAL_OVERRIDE",
          currentPeriodEnd: null,
        },
      });

      await recordAuditEvent(tx, {
        adminUserId: actor.id,
        actorEmail: actor.email,
        targetUserId: targetUser.id,
        action: "REVOKE_VIP",
        reason: auditReason,
        entityType: "SUBSCRIPTION",
        entityId: sub.id,
        metadata: {
          previousStatus: existingSub?.status ?? null,
          previousPeriodEnd: existingSub?.currentPeriodEnd?.toISOString() ?? null,
        },
        ipAddress: actor.ipAddress,
      });

      return sub;
    }, { maxWait: 10_000, timeout: 20_000 });

    return {
      success: true,
      subscription: {
        id: updated.id,
        userId: updated.userId,
        status: updated.status,
        source: updated.source,
        currentPeriodEnd: null,
      },
    };
  }

  if (input.action === "CANCEL") {
    const auditReason =
      (input.reason && input.reason.trim()) ||
      "Subscription canceled by administrator.";

    const updated = await prisma.$transaction(async (tx) => {
      const sub = await tx.subscription.upsert({
        where: { userId: targetUser.id },
        create: {
          userId: targetUser.id,
          status: "CANCELED",
          source: "MANUAL_OVERRIDE",
          currentPeriodEnd: existingSub?.currentPeriodEnd ?? null,
        },
        update: {
          status: "CANCELED",
        },
      });

      await recordAuditEvent(tx, {
        adminUserId: actor.id,
        actorEmail: actor.email,
        targetUserId: targetUser.id,
        action: "CANCEL_SUBSCRIPTION",
        reason: auditReason,
        entityType: "SUBSCRIPTION",
        entityId: sub.id,
        metadata: {
          previousStatus: existingSub?.status ?? null,
        },
        ipAddress: actor.ipAddress,
      });

      return sub;
    }, { maxWait: 10_000, timeout: 20_000 });

    return {
      success: true,
      subscription: {
        id: updated.id,
        userId: updated.userId,
        status: updated.status,
        source: updated.source,
        currentPeriodEnd: updated.currentPeriodEnd?.toISOString() ?? null,
      },
    };
  }

  // GRANT, EXTEND, or SET_EXPIRY
  const durationDays = input.durationDays ?? 30;
  let nextExpiry: Date;

  if (input.action === "SET_EXPIRY") {
    if (!input.expiresAt) {
      throw new AdminServiceError(
        "'expiresAt' ISO datetime is required for SET_EXPIRY action.",
        400,
        "MISSING_EXPIRES_AT"
      );
    }
    const parsedExpiry = new Date(input.expiresAt);
    if (Number.isNaN(parsedExpiry.getTime()) || parsedExpiry.getTime() <= now.getTime()) {
      throw new AdminServiceError(
        "'expiresAt' must be a valid future date.",
        400,
        "INVALID_EXPIRES_AT"
      );
    }
    nextExpiry = parsedExpiry;
  } else {
    // GRANT or EXTEND: if user ALREADY holds an active unexpired subscription,
    // extend from their existing currentPeriodEnd instead of shrinking their remaining time!
    const hasUnexpiredActive =
      existingSub?.status === "ACTIVE" &&
      existingSub?.currentPeriodEnd &&
      existingSub.currentPeriodEnd.getTime() > now.getTime();

    const baseTime = hasUnexpiredActive
      ? existingSub!.currentPeriodEnd!.getTime()
      : now.getTime();
    nextExpiry = new Date(baseTime + durationDays * 24 * 60 * 60 * 1000);
  }

  const targetPlanId = await ensurePlanExists(
    input.planId || existingSub?.planId || "monthly"
  );

  const auditAction =
    input.action === "EXTEND"
      ? "EXTEND_SUBSCRIPTION"
      : input.action === "SET_EXPIRY"
      ? "SET_SUBSCRIPTION_EXPIRY"
      : "GRANT_MANUAL_VIP";

  const auditReason =
    (input.reason && input.reason.trim()) ||
    `Manual VIP clearance (${input.action}, ${durationDays}d) granted by administrator.`;

  const updated = await prisma.$transaction(async (tx) => {
    const sub = await tx.subscription.upsert({
      where: { userId: targetUser.id },
      create: {
        userId: targetUser.id,
        planId: targetPlanId,
        status: "ACTIVE",
        source: "MANUAL_OVERRIDE",
        currentPeriodEnd: nextExpiry,
      },
      update: {
        planId: targetPlanId,
        status: "ACTIVE",
        source: "MANUAL_OVERRIDE",
        currentPeriodEnd: nextExpiry,
      },
    });

    await recordAuditEvent(tx, {
      adminUserId: actor.id,
      actorEmail: actor.email,
      targetUserId: targetUser.id,
      action: auditAction,
      reason: auditReason,
      entityType: "SUBSCRIPTION",
      entityId: sub.id,
      metadata: {
        planId: targetPlanId,
        durationDays: input.action === "SET_EXPIRY" ? null : durationDays,
        previousPeriodEnd: existingSub?.currentPeriodEnd?.toISOString() ?? null,
        nextPeriodEnd: nextExpiry.toISOString(),
      },
      ipAddress: actor.ipAddress,
    });

    return sub;
  }, { maxWait: 10_000, timeout: 20_000 });

  return {
    success: true,
    subscription: {
      id: updated.id,
      userId: updated.userId,
      planId: updated.planId,
      status: updated.status,
      source: updated.source,
      currentPeriodEnd: updated.currentPeriodEnd?.toISOString() ?? null,
    },
  };
}

/**
 * Transitions all overdue subscriptions (status=ACTIVE & currentPeriodEnd <= now)
 * to status=INACTIVE while preserving currentPeriodEnd for historical reference.
 */
export async function reconcileExpiredSubscriptions(
  actor: AdminActor,
  reason?: string
) {
  const now = new Date();

  const overdue = await prisma.subscription.findMany({
    where: {
      status: "ACTIVE",
      currentPeriodEnd: { lte: now },
    },
    select: { id: true, userId: true },
  });

  if (overdue.length === 0) {
    return { reconciledCount: 0 };
  }

  const overdueIds = overdue.map((s) => s.id);
  const auditReason =
    (reason && reason.trim()) ||
    `Reconciled ${overdue.length} expired subscription(s) past currentPeriodEnd.`;

  const result = await prisma.$transaction(async (tx) => {
    const updateRes = await tx.subscription.updateMany({
      where: {
        id: { in: overdueIds },
        status: "ACTIVE",
        currentPeriodEnd: { lte: now },
      },
      data: {
        status: "INACTIVE",
      },
    });

    await recordAuditEvent(tx, {
      adminUserId: actor.id,
      actorEmail: actor.email,
      targetUserId: null,
      action: "RECONCILE_EXPIRED_SUBSCRIPTIONS",
      reason: auditReason,
      entityType: "SUBSCRIPTION",
      entityId: `batch:${updateRes.count}`,
      metadata: {
        reconciledCount: updateRes.count,
        sampleSubscriptionIds: overdueIds.slice(0, 25),
      },
      ipAddress: actor.ipAddress,
    });

    return updateRes.count;
  }, { maxWait: 10_000, timeout: 20_000 });

  return { reconciledCount: result };
}
