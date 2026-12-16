import { prisma } from "@/lib/prisma";
import { AdminServiceError } from "@/lib/admin/http";
import { recordAuditEvent } from "@/lib/admin/audit";
import { AdminActor } from "@/lib/admin/users-service";

export async function listPlans() {
  const now = new Date();
  const plans = await prisma.plan.findMany({
    orderBy: [{ active: "desc" }, { priceUsd: "asc" }],
    include: {
      _count: {
        select: {
          subscriptions: true,
        },
      },
    },
  });

  // Compute truly active unexpired subscriber counts per plan
  const activeGrouped = await prisma.subscription.groupBy({
    by: ["planId"],
    where: {
      status: "ACTIVE",
      OR: [{ currentPeriodEnd: null }, { currentPeriodEnd: { gt: now } }],
    },
    _count: { id: true },
  });
  const activeMap = new Map(
    activeGrouped
      .filter((g) => g.planId !== null)
      .map((g) => [g.planId as string, g._count.id])
  );

  return plans.map((p) => ({
    id: p.id,
    name: p.name,
    priceUsd: p.priceUsd,
    billingInterval: p.billingInterval,
    features: p.features,
    active: p.active,
    totalSubscriptions: p._count.subscriptions,
    activeSubscriptions: activeMap.get(p.id) ?? 0,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  }));
}

export async function getPlanDetail(planId: string) {
  const now = new Date();
  const plan = await prisma.plan.findUnique({
    where: { id: planId },
    include: {
      _count: { select: { subscriptions: true } },
    },
  });

  if (!plan) {
    throw new AdminServiceError("Plan not found.", 404, "PLAN_NOT_FOUND");
  }

  const activeSubscribers = await prisma.subscription.count({
    where: {
      planId: plan.id,
      status: "ACTIVE",
      OR: [{ currentPeriodEnd: null }, { currentPeriodEnd: { gt: now } }],
    },
  });

  return {
    id: plan.id,
    name: plan.name,
    priceUsd: plan.priceUsd,
    billingInterval: plan.billingInterval,
    features: plan.features,
    active: plan.active,
    totalSubscriptions: plan._count.subscriptions,
    activeSubscriptions: activeSubscribers,
    createdAt: plan.createdAt.toISOString(),
    updatedAt: plan.updatedAt.toISOString(),
  };
}

export async function createPlan(
  actor: AdminActor,
  input: {
    id?: string;
    name: string;
    priceUsd: number;
    billingInterval: "day" | "week" | "month" | "year";
    features: string[];
    active: boolean;
    reason?: string;
  }
) {
  const existingByName = await prisma.plan.findUnique({
    where: { name: input.name.trim() },
    select: { id: true },
  });
  if (existingByName) {
    throw new AdminServiceError(
      `A plan named '${input.name.trim()}' already exists.`,
      409,
      "PLAN_NAME_EXISTS"
    );
  }

  if (input.id) {
    const existingById = await prisma.plan.findUnique({
      where: { id: input.id },
      select: { id: true },
    });
    if (existingById) {
      throw new AdminServiceError(
        `A plan with ID '${input.id}' already exists.`,
        409,
        "PLAN_ID_EXISTS"
      );
    }
  }

  const auditReason =
    (input.reason && input.reason.trim()) ||
    `Created plan '${input.name.trim()}' ($${input.priceUsd}/${input.billingInterval}).`;

  const created = await prisma.$transaction(async (tx) => {
    const plan = await tx.plan.create({
      data: {
        ...(input.id ? { id: input.id } : {}),
        name: input.name.trim(),
        priceUsd: input.priceUsd,
        billingInterval: input.billingInterval,
        features: input.features,
        active: input.active,
      },
    });

    await recordAuditEvent(tx, {
      adminUserId: actor.id,
      actorEmail: actor.email,
      targetUserId: null,
      action: "CREATE_PLAN",
      reason: auditReason,
      entityType: "PLAN",
      entityId: plan.id,
      metadata: {
        name: plan.name,
        priceUsd: plan.priceUsd,
        billingInterval: plan.billingInterval,
        active: plan.active,
      },
      ipAddress: actor.ipAddress,
    });

    return plan;
  });

  return {
    id: created.id,
    name: created.name,
    priceUsd: created.priceUsd,
    billingInterval: created.billingInterval,
    features: created.features,
    active: created.active,
    createdAt: created.createdAt.toISOString(),
    updatedAt: created.updatedAt.toISOString(),
  };
}

export async function updatePlan(
  actor: AdminActor,
  planId: string,
  input: {
    name?: string;
    priceUsd?: number;
    billingInterval?: "day" | "week" | "month" | "year";
    features?: string[];
    active?: boolean;
    reason?: string;
  }
) {
  const existing = await prisma.plan.findUnique({ where: { id: planId } });
  if (!existing) {
    throw new AdminServiceError("Plan not found.", 404, "PLAN_NOT_FOUND");
  }

  if (input.name && input.name.trim() !== existing.name) {
    const conflict = await prisma.plan.findUnique({
      where: { name: input.name.trim() },
      select: { id: true },
    });
    if (conflict && conflict.id !== planId) {
      throw new AdminServiceError(
        `Another plan with name '${input.name.trim()}' already exists.`,
        409,
        "PLAN_NAME_EXISTS"
      );
    }
  }

  const auditReason =
    (input.reason && input.reason.trim()) ||
    `Updated plan '${existing.name}' (${planId}).`;

  const updated = await prisma.$transaction(async (tx) => {
    const plan = await tx.plan.update({
      where: { id: planId },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.priceUsd !== undefined ? { priceUsd: input.priceUsd } : {}),
        ...(input.billingInterval !== undefined
          ? { billingInterval: input.billingInterval }
          : {}),
        ...(input.features !== undefined ? { features: input.features } : {}),
        ...(input.active !== undefined ? { active: input.active } : {}),
      },
    });

    await recordAuditEvent(tx, {
      adminUserId: actor.id,
      actorEmail: actor.email,
      targetUserId: null,
      action: "UPDATE_PLAN",
      reason: auditReason,
      entityType: "PLAN",
      entityId: plan.id,
      metadata: {
        previous: {
          name: existing.name,
          priceUsd: existing.priceUsd,
          billingInterval: existing.billingInterval,
          active: existing.active,
        },
        next: {
          name: plan.name,
          priceUsd: plan.priceUsd,
          billingInterval: plan.billingInterval,
          active: plan.active,
        },
      },
      ipAddress: actor.ipAddress,
    });

    return plan;
  });

  return {
    id: updated.id,
    name: updated.name,
    priceUsd: updated.priceUsd,
    billingInterval: updated.billingInterval,
    features: updated.features,
    active: updated.active,
    createdAt: updated.createdAt.toISOString(),
    updatedAt: updated.updatedAt.toISOString(),
  };
}

export async function deletePlanSafely(
  actor: AdminActor,
  planId: string,
  reason?: string
) {
  const existing = await prisma.plan.findUnique({
    where: { id: planId },
    include: { _count: { select: { subscriptions: true } } },
  });

  if (!existing) {
    throw new AdminServiceError("Plan not found.", 404, "PLAN_NOT_FOUND");
  }

  if (existing._count.subscriptions > 0) {
    throw new AdminServiceError(
      `Cannot delete plan '${existing.name}' because ${existing._count.subscriptions} subscription(s) reference it. Deactivate the plan instead.`,
      409,
      "PLAN_IN_USE"
    );
  }

  const auditReason =
    (reason && reason.trim()) ||
    `Deleted unused plan '${existing.name}' (${planId}).`;

  await prisma.$transaction(async (tx) => {
    await tx.plan.delete({ where: { id: planId } });
    await recordAuditEvent(tx, {
      adminUserId: actor.id,
      actorEmail: actor.email,
      targetUserId: null,
      action: "DELETE_PLAN",
      reason: auditReason,
      entityType: "PLAN",
      entityId: planId,
      metadata: {
        name: existing.name,
        priceUsd: existing.priceUsd,
      },
      ipAddress: actor.ipAddress,
    });
  });

  return { deleted: true, id: planId, name: existing.name };
}
