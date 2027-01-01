import crypto from "crypto";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withDbRetry } from "@/lib/db-retry";
import { AdminServiceError } from "@/lib/admin/http";
import { recordAuditEvent } from "@/lib/admin/audit";
import { ensurePlanExists } from "@/lib/ensure-plans";
import { inferUserCountry } from "@/lib/analytics/geo-intelligence";

export interface AdminActor {
  id: string;
  email: string;
  ipAddress?: string;
}

export interface ListUsersParams {
  page: number;
  pageSize: number;
  search?: string;
  role?: "ALL" | "USER" | "ADMIN";
  accountStatus?: "ALL" | "ACTIVE" | "SUSPENDED";
  subscriptionFilter?:
    | "ALL"
    | "ACTIVE"
    | "EXPIRED"
    | "INACTIVE"
    | "CANCELED"
    | "MANUAL";
  sortBy?: "createdAt" | "email" | "lastLoginAt";
  sortDir?: "asc" | "desc";
}

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

export function deriveEffectiveSubscriptionStatus(
  sub?: {
    status: string;
    currentPeriodEnd: Date | null;
    updatedAt?: Date | null;
  } | null,
  now = new Date(),
  userStatus?: string | null
): "ACTIVE" | "EXPIRED" | "INACTIVE" | "CANCELED" | "SUSPENDED" {
  if (!sub) return "INACTIVE";
  if (userStatus && userStatus !== "ACTIVE") return "SUSPENDED";
  if (sub.status === "CANCELED") return "CANCELED";

  const effectivePeriodEnd =
    sub.currentPeriodEnd ??
    (sub.status === "ACTIVE" && sub.updatedAt
      ? new Date(sub.updatedAt.getTime() + THIRTY_DAYS_MS)
      : null);

  if (
    effectivePeriodEnd &&
    effectivePeriodEnd.getTime() <= now.getTime() &&
    (sub.status === "ACTIVE" || sub.status === "INACTIVE")
  ) {
    return "EXPIRED";
  }
  if (sub.status === "INACTIVE") return "INACTIVE";
  return "ACTIVE";
}

export async function listUsers(params: ListUsersParams) {
  const now = new Date();
  const where: Prisma.UserWhereInput = {};

  if (params.role && params.role !== "ALL") {
    where.role = params.role;
  }

  if (params.accountStatus && params.accountStatus !== "ALL") {
    where.status = params.accountStatus;
  }

  if (params.subscriptionFilter && params.subscriptionFilter !== "ALL") {
    switch (params.subscriptionFilter) {
      case "ACTIVE":
        where.subscription = {
          status: "ACTIVE",
          OR: [{ currentPeriodEnd: null }, { currentPeriodEnd: { gt: now } }],
        };
        break;
      case "EXPIRED":
        where.subscription = {
          status: { in: ["ACTIVE", "INACTIVE"] },
          currentPeriodEnd: { lte: now },
        };
        break;
      case "INACTIVE":
        where.OR = [
          { subscription: null },
          {
            subscription: {
              status: "INACTIVE",
              currentPeriodEnd: null,
            },
          },
        ];
        break;
      case "CANCELED":
        where.subscription = { status: "CANCELED" };
        break;
      case "MANUAL":
        where.subscription = { source: "MANUAL_OVERRIDE" };
        break;
    }
  }

  if (params.search && params.search.trim()) {
    const q = params.search.trim();
    const searchCondition: Prisma.UserWhereInput = {
      OR: [
        { email: { contains: q, mode: "insensitive" } },
        { id: { contains: q, mode: "insensitive" } },
        { referralCode: { contains: q, mode: "insensitive" } },
      ],
    };
    where.AND = Array.isArray(where.AND)
      ? [...where.AND, searchCondition]
      : [searchCondition];
  }

  const orderBy: Prisma.UserOrderByWithRelationInput =
    params.sortBy === "email"
      ? { email: params.sortDir ?? "asc" }
      : params.sortBy === "lastLoginAt"
      ? { lastLoginAt: params.sortDir ?? "desc" }
      : { createdAt: params.sortDir ?? "desc" };

  const skip = (params.page - 1) * params.pageSize;

  const [total, users] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      orderBy,
      skip,
      take: params.pageSize,
      select: {
        id: true,
        email: true,
        role: true,
        status: true,
        lastLoginAt: true,
        suspendedAt: true,
        suspendedReason: true,
        referralCode: true,
        referredByCode: true,
        createdAt: true,
        updatedAt: true,
        subscription: {
          select: {
            id: true,
            planId: true,
            status: true,
            source: true,
            currentPeriodEnd: true,
            updatedAt: true,
            plan: {
              select: { id: true, name: true, priceUsd: true, billingInterval: true },
            },
          },
        },
        payments: {
          orderBy: { createdAt: "desc" },
          take: 3,
          select: {
            id: true,
            provider: true,
            providerReference: true,
            amount: true,
            currency: true,
            status: true,
            createdAt: true,
          },
        },
        _count: {
          select: {
            payments: true,
            referrals: true,
          },
        },
      },
    }),
  ]);

  const userIds = users.map((u) => u.id);
  const geoRows =
    userIds.length > 0
      ? await prisma.siteVisit.findMany({
          where: { path: "/__account_geo__", ipHash: { in: userIds } },
          select: { ipHash: true, userAgent: true },
        })
      : [];
  const geoByUserId = new Map<string, string>();
  for (const row of geoRows) {
    if (row.ipHash && row.userAgent) {
      geoByUserId.set(row.ipHash, row.userAgent);
    }
  }

  return {
    items: users.map((u) => {
      const recordedCode = geoByUserId.get(u.id) ?? null;
      const geo = inferUserCountry({
        userId: u.id,
        email: u.email,
        recordedCountryCode: recordedCode,
        paymentProviders: u.payments.map((p) => p.provider),
        paymentCurrencies: u.payments.map((p) => p.currency),
      });
      const effectiveSubStatus = deriveEffectiveSubscriptionStatus(
        u.subscription,
        now,
        u.status
      );
      const latestPayment = u.payments[0] ?? null;

      return {
        id: u.id,
        email: u.email,
        role: u.role,
        status: u.status,
        lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
        suspendedAt: u.suspendedAt?.toISOString() ?? null,
        suspendedReason: u.suspendedReason,
        referralCode: u.referralCode,
        referredByCode: u.referredByCode,
        createdAt: u.createdAt.toISOString(),
        subscription: {
          id: u.subscription?.id ?? null,
          planId: u.subscription?.planId ?? null,
          planName: u.subscription?.plan?.name ?? null,
          rawStatus: u.subscription?.status ?? "INACTIVE",
          effectiveStatus: effectiveSubStatus,
          source: u.subscription?.source ?? null,
          currentPeriodEnd:
            u.subscription?.currentPeriodEnd?.toISOString() ?? null,
        },
        latestPayment: latestPayment
          ? {
              id: latestPayment.id,
              provider: latestPayment.provider,
              providerReference: latestPayment.providerReference,
              amount: latestPayment.amount,
              currency: latestPayment.currency,
              status: latestPayment.status,
              createdAt: latestPayment.createdAt.toISOString(),
            }
          : null,
        counts: {
          payments: u._count.payments,
          referrals: u._count.referrals,
        },
        geo: {
          code: geo.code,
          name: geo.name,
          flag: geo.flag,
          region: geo.region,
          verified: Boolean(recordedCode),
        },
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

export async function getUserDetail(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      role: true,
      status: true,
      tokenVersion: true,
      lastLoginAt: true,
      suspendedAt: true,
      suspendedReason: true,
      referralCode: true,
      referredByCode: true,
      createdAt: true,
      updatedAt: true,
      subscription: {
        include: {
          plan: true,
        },
      },
      payments: {
        orderBy: { createdAt: "desc" },
        take: 25,
      },
      onboarding: true,
      referrals: {
        select: { id: true, email: true, createdAt: true },
        orderBy: { createdAt: "desc" },
        take: 25,
      },
      referralEarnings: {
        orderBy: { createdAt: "desc" },
        take: 25,
      },
      adminAuditEventsTarget: {
        orderBy: { createdAt: "desc" },
        take: 25,
        include: {
          adminUser: { select: { id: true, email: true } },
        },
      },
    },
  });

  if (!user) {
    throw new AdminServiceError("User account not found.", 404, "USER_NOT_FOUND");
  }

  const now = new Date();
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    status: user.status,
    tokenVersion: user.tokenVersion,
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    suspendedAt: user.suspendedAt?.toISOString() ?? null,
    suspendedReason: user.suspendedReason,
    referralCode: user.referralCode,
    referredByCode: user.referredByCode,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
    subscription: user.subscription
      ? {
          id: user.subscription.id,
          planId: user.subscription.planId,
          planName: user.subscription.plan?.name ?? null,
          priceUsd: user.subscription.plan?.priceUsd ?? null,
          billingInterval: user.subscription.plan?.billingInterval ?? null,
          rawStatus: user.subscription.status,
          effectiveStatus: deriveEffectiveSubscriptionStatus(
            user.subscription,
            now,
            user.status
          ),
          source: user.subscription.source,
          currentPeriodEnd:
            user.subscription.currentPeriodEnd?.toISOString() ?? null,
          createdAt: user.subscription.createdAt.toISOString(),
          updatedAt: user.subscription.updatedAt.toISOString(),
        }
      : null,
    payments: user.payments.map((p) => ({
      id: p.id,
      provider: p.provider,
      providerReference: p.providerReference,
      amount: p.amount,
      currency: p.currency,
      status: p.status,
      createdAt: p.createdAt.toISOString(),
      confirmedAt: p.confirmedAt?.toISOString() ?? null,
    })),
    onboarding: user.onboarding
      ? {
          status: user.onboarding.status,
          dismissMethod: user.onboarding.dismissMethod,
          lastStep: user.onboarding.lastStep,
          version: user.onboarding.version,
          completedAt: user.onboarding.completedAt?.toISOString() ?? null,
          dismissedAt: user.onboarding.dismissedAt?.toISOString() ?? null,
        }
      : null,
    referrals: user.referrals.map((r) => ({
      id: r.id,
      email: r.email,
      createdAt: r.createdAt.toISOString(),
    })),
    referralEarnings: user.referralEarnings.map((e) => ({
      id: e.id,
      referredUserId: e.referredUserId,
      paymentId: e.paymentId,
      commissionUsd: e.commissionUsd,
      rewardDays: e.rewardDays,
      status: e.status,
      grantedAt: e.grantedAt?.toISOString() ?? null,
      createdAt: e.createdAt.toISOString(),
    })),
    auditTrail: user.adminAuditEventsTarget.map((a) => ({
      id: a.id,
      adminEmail: a.adminUser?.email ?? a.actorEmail ?? "System",
      action: a.action,
      reason: a.reason,
      entityType: a.entityType,
      metadata: a.metadata,
      createdAt: a.createdAt.toISOString(),
    })),
  };
}

export function generateSecureTemporaryPassword(): string {
  // 9 random bytes -> 12 URL-safe base64url chars (~72 bits of entropy) + symbol/digits
  const token = crypto.randomBytes(9).toString("base64url");
  return `Xau!${token}9`;
}

export async function createUserByAdmin(
  actor: AdminActor,
  input: {
    email: string;
    password?: string;
    role: "USER" | "ADMIN";
    grantDays?: number;
    planId?: string;
    reason?: string;
  }
) {
  const normalizedEmail = input.email.trim().toLowerCase();

  const existing = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: { id: true },
  });
  if (existing) {
    throw new AdminServiceError(
      `An account with email '${normalizedEmail}' already exists.`,
      409,
      "EMAIL_ALREADY_EXISTS"
    );
  }

  const plainPassword =
    input.password && input.password.trim().length >= 8
      ? input.password.trim()
      : generateSecureTemporaryPassword();
  const passwordHash = await bcrypt.hash(plainPassword, 10);

  const shouldGrantVip = Boolean(input.grantDays && input.grantDays > 0);
  const resolvedPlanId = shouldGrantVip
    ? await ensurePlanExists(input.planId || "monthly")
    : undefined;
  const periodEnd = shouldGrantVip
    ? new Date(Date.now() + (input.grantDays ?? 30) * 24 * 60 * 60 * 1000)
    : null;

  const auditReason =
    (input.reason && input.reason.trim()) ||
    `Account created by administrator (${input.role}${
      shouldGrantVip ? `, +${input.grantDays}d VIP` : ""
    }).`;

  const created = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        email: normalizedEmail,
        passwordHash,
        role: input.role,
        status: "ACTIVE",
        subscription: {
          create: {
            planId: resolvedPlanId ?? null,
            status: shouldGrantVip ? "ACTIVE" : "INACTIVE",
            source: shouldGrantVip ? "MANUAL_OVERRIDE" : "STRIPE",
            currentPeriodEnd: periodEnd,
          },
        },
      },
      include: { subscription: true },
    });

    await recordAuditEvent(tx, {
      adminUserId: actor.id,
      actorEmail: actor.email,
      targetUserId: user.id,
      action: "ADMIN_CREATE_USER",
      reason: auditReason,
      entityType: "USER",
      entityId: user.id,
      metadata: {
        email: normalizedEmail,
        role: input.role,
        grantDays: input.grantDays ?? 0,
      },
      ipAddress: actor.ipAddress,
    });

    return user;
  });

  return {
    id: created.id,
    email: created.email,
    role: created.role,
    status: created.status,
    temporaryPassword: input.password ? undefined : plainPassword,
    subscriptionStatus: created.subscription?.status ?? "INACTIVE",
    currentPeriodEnd:
      created.subscription?.currentPeriodEnd?.toISOString() ?? null,
    createdAt: created.createdAt.toISOString(),
  };
}

export async function updateUserAccount(
  actor: AdminActor,
  targetUserId: string,
  input: {
    role?: "USER" | "ADMIN";
    status?: "ACTIVE" | "SUSPENDED";
    reason?: string;
  }
) {
  const target = await prisma.user.findUnique({
    where: { id: targetUserId },
    select: {
      id: true,
      email: true,
      role: true,
      status: true,
      tokenVersion: true,
    },
  });

  if (!target) {
    throw new AdminServiceError("Target user not found.", 404, "USER_NOT_FOUND");
  }

  const isRoleChanging = input.role !== undefined && input.role !== target.role;
  const isStatusChanging =
    input.status !== undefined && input.status !== target.status;

  if (!isRoleChanging && !isStatusChanging) {
    return {
      id: target.id,
      email: target.email,
      role: target.role,
      status: target.status,
      changed: false,
    };
  }

  // Prevent self-demotion and self-suspension (anti-lockout protection)
  if (target.id === actor.id) {
    if (input.role === "USER") {
      throw new AdminServiceError(
        "Administrators cannot demote their own account.",
        400,
        "SELF_DEMOTION_FORBIDDEN"
      );
    }
    if (input.status === "SUSPENDED") {
      throw new AdminServiceError(
        "Administrators cannot suspend their own account.",
        400,
        "SELF_SUSPENSION_FORBIDDEN"
      );
    }
  }

  // Prevent removing or suspending the last remaining active administrator
  const removingAdminCapacity =
    target.role === "ADMIN" &&
    target.status === "ACTIVE" &&
    (input.role === "USER" || input.status === "SUSPENDED");

  if (removingAdminCapacity) {
    const activeAdminCount = await prisma.user.count({
      where: { role: "ADMIN", status: "ACTIVE" },
    });
    if (activeAdminCount <= 1) {
      throw new AdminServiceError(
        "Cannot demote or suspend the last active administrator account.",
        409,
        "LAST_ADMIN_PROTECTED"
      );
    }
  }

  const nextRole = input.role ?? target.role;
  const nextStatus = input.status ?? target.status;

  // Determine audit action name
  const action = isStatusChanging
    ? nextStatus === "SUSPENDED"
      ? "SUSPEND_USER"
      : "ACTIVATE_USER"
    : nextRole === "ADMIN"
    ? "PROMOTE_ADMIN"
    : "DEMOTE_ADMIN";

  const auditReason =
    (input.reason && input.reason.trim()) ||
    `Updated user ${target.email}: role ${target.role}->${nextRole}, status ${target.status}->${nextStatus}.`;

  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.user.update({
      where: { id: target.id },
      data: {
        role: nextRole,
        status: nextStatus,
        // Always bump tokenVersion on role or status changes to immediately invalidate stale JWTs
        tokenVersion: { increment: 1 },
        ...(isStatusChanging
          ? nextStatus === "SUSPENDED"
            ? { suspendedAt: new Date(), suspendedReason: auditReason }
            : { suspendedAt: null, suspendedReason: null }
          : {}),
      },
      select: {
        id: true,
        email: true,
        role: true,
        status: true,
        tokenVersion: true,
        suspendedAt: true,
        suspendedReason: true,
        updatedAt: true,
      },
    });

    await recordAuditEvent(tx, {
      adminUserId: actor.id,
      actorEmail: actor.email,
      targetUserId: target.id,
      action,
      reason: auditReason,
      entityType: "USER",
      entityId: target.id,
      metadata: {
        previousRole: target.role,
        nextRole,
        previousStatus: target.status,
        nextStatus,
        sessionsRevoked: true,
      },
      ipAddress: actor.ipAddress,
    });

    return row;
  });

  return {
    id: updated.id,
    email: updated.email,
    role: updated.role,
    status: updated.status,
    suspendedAt: updated.suspendedAt?.toISOString() ?? null,
    suspendedReason: updated.suspendedReason,
    changed: true,
  };
}

export async function resetUserPasswordByAdmin(
  actor: AdminActor,
  targetUserId: string,
  input: { customPassword?: string; reason?: string }
) {
  const targetUser = await withDbRetry(() =>
    prisma.user.findUnique({
      where: { id: targetUserId },
      select: { id: true, email: true },
    })
  );

  if (!targetUser) {
    throw new AdminServiceError(
      "Target operator not found.",
      404,
      "USER_NOT_FOUND"
    );
  }

  const trimmedCustom = input.customPassword?.trim() ?? "";
  if (
    trimmedCustom.length > 0 &&
    (trimmedCustom.length < 8 || trimmedCustom.length > 72)
  ) {
    throw new AdminServiceError(
      "Custom password must be between 8 and 72 characters.",
      400,
      "INVALID_PASSWORD"
    );
  }

  const newPassword =
    trimmedCustom.length >= 8
      ? trimmedCustom
      : generateSecureTemporaryPassword();
  const passwordHash = await bcrypt.hash(newPassword, 10);

  const auditReason =
    (input.reason && input.reason.trim()) ||
    `Passkey reset by administrator for operator ${targetUser.email}`;

  const auditPayload = {
    adminUserId: actor.id,
    actorEmail: actor.email,
    targetUserId: targetUser.id,
    action: "ADMIN_RESET_PASSWORD",
    reason: auditReason,
    entityType: "USER",
    entityId: targetUser.id,
    metadata: {
      customProvided: trimmedCustom.length >= 8,
      sessionsRevoked: true,
    },
    ipAddress: actor.ipAddress,
  };

  try {
    await withDbRetry(() =>
      prisma.$transaction(
        async (tx) => {
          await tx.user.update({
            where: { id: targetUser.id },
            data: {
              passwordHash,
              // Revoke all existing sessions for the target user
              tokenVersion: { increment: 1 },
            },
            select: { id: true },
          });

          await recordAuditEvent(tx, auditPayload);
        },
        { maxWait: 10_000, timeout: 20_000 }
      )
    );
  } catch (txError) {
    // Resilient sequential fallback for Neon PgBouncer interactive-transaction hiccups
    console.warn(
      "[admin-users] Password reset transaction failed; attempting resilient sequential update:",
      txError
    );

    await withDbRetry(() =>
      prisma.user.update({
        where: { id: targetUser.id },
        data: {
          passwordHash,
          tokenVersion: { increment: 1 },
        },
        select: { id: true },
      })
    );

    try {
      await withDbRetry(() => recordAuditEvent(prisma, auditPayload));
    } catch (auditErr) {
      console.error(
        "[admin-users] Password reset succeeded but audit log write failed:",
        auditErr
      );
    }
  }

  return {
    success: true,
    userId: targetUser.id,
    email: targetUser.email,
    newPassword,
  };
}

export async function deleteUserSafely(
  actor: AdminActor,
  targetUserId: string,
  reason?: string
) {
  if (targetUserId === actor.id) {
    throw new AdminServiceError(
      "Administrators cannot delete their own account.",
      400,
      "SELF_DELETE_FORBIDDEN"
    );
  }

  const target = await prisma.user.findUnique({
    where: { id: targetUserId },
    select: {
      id: true,
      email: true,
      role: true,
      status: true,
      _count: {
        select: {
          payments: { where: { status: "COMPLETED" } },
        },
      },
    },
  });

  if (!target) {
    throw new AdminServiceError("User account not found.", 404, "USER_NOT_FOUND");
  }

  if (target.role === "ADMIN") {
    const activeAdminCount = await prisma.user.count({
      where: { role: "ADMIN", status: "ACTIVE" },
    });
    if (activeAdminCount <= 1) {
      throw new AdminServiceError(
        "Cannot delete the last active administrator account.",
        409,
        "LAST_ADMIN_PROTECTED"
      );
    }
  }

  // Protect financial accounting integrity: never hard-delete users with completed payments
  if (target._count.payments > 0) {
    throw new AdminServiceError(
      "Cannot permanently delete a user with completed payment records. Suspend the account instead to preserve financial audit records.",
      409,
      "FINANCIAL_RECORDS_PROTECTED"
    );
  }

  const auditReason =
    (reason && reason.trim()) ||
    `Deleted inactive/non-paying user account ${target.email}.`;

  await prisma.$transaction(async (tx) => {
    // Clear referredByCode links pointing to this user's referralCode to avoid FK issues
    if (target.id) {
      const targetRef = await tx.user.findUnique({
        where: { id: target.id },
        select: { referralCode: true },
      });
      if (targetRef?.referralCode) {
        await tx.user.updateMany({
          where: { referredByCode: targetRef.referralCode },
          data: { referredByCode: null },
        });
      }
    }

    await tx.user.delete({
      where: { id: target.id },
    });

    // Audit log preserves record even after user deletion (targetUserId=null, metadata retains deleted email/id)
    await recordAuditEvent(tx, {
      adminUserId: actor.id,
      actorEmail: actor.email,
      targetUserId: null,
      action: "DELETE_USER",
      reason: auditReason,
      entityType: "USER",
      entityId: target.id,
      metadata: {
        deletedUserId: target.id,
        deletedEmail: target.email,
        deletedRole: target.role,
      },
      ipAddress: actor.ipAddress,
    });
  });

  return {
    deleted: true,
    userId: target.id,
    email: target.email,
  };
}
