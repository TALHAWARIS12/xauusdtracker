import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { AdminServiceError } from "@/lib/admin/http";
import { recordAuditEvent } from "@/lib/admin/audit";
import { AdminActor } from "@/lib/admin/users-service";

export interface ListReferralsParams {
  page: number;
  pageSize: number;
  status?: "ALL" | "PENDING" | "GRANTED" | "PAID_OUT";
  search?: string;
}

export async function listReferrals(params: ListReferralsParams) {
  const where: Prisma.ReferralEarningWhereInput = {};

  if (params.status && params.status !== "ALL") {
    where.status = params.status;
  }

  if (params.search && params.search.trim()) {
    const q = params.search.trim();
    where.OR = [
      { referrer: { email: { contains: q, mode: "insensitive" } } },
      { referredUserId: { contains: q, mode: "insensitive" } },
      { paymentId: { contains: q, mode: "insensitive" } },
    ];
  }

  const skip = (params.page - 1) * params.pageSize;

  const [total, rows, statusSummary, uniqueReferrersRaw] = await Promise.all([
    prisma.referralEarning.count({ where }),
    prisma.referralEarning.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take: params.pageSize,
      include: {
        referrer: { select: { id: true, email: true, referralCode: true } },
      },
    }),
    prisma.referralEarning.groupBy({
      by: ["status"],
      _count: { id: true },
      _sum: { commissionUsd: true, rewardDays: true },
    }),
    prisma.referralEarning.groupBy({
      by: ["referrerId"],
      _count: { id: true },
    }),
  ]);

  // Resolve referred user emails in a single batch query
  const referredUserIds = Array.from(new Set(rows.map((r) => r.referredUserId)));
  const referredUsers =
    referredUserIds.length > 0
      ? await prisma.user.findMany({
          where: { id: { in: referredUserIds } },
          select: { id: true, email: true },
        })
      : [];
  const referredEmailMap = new Map(referredUsers.map((u) => [u.id, u.email]));

  let totalPendingUsd = 0;
  let totalOwedUsd = 0;
  let totalPaidOutUsd = 0;
  let totalConvertedCount = 0;
  let totalRewardDays = 0;

  for (const grp of statusSummary) {
    const sum = grp._sum.commissionUsd ?? 0;
    if (grp.status === "PENDING") {
      totalPendingUsd += sum;
    } else if (grp.status === "GRANTED") {
      totalOwedUsd += sum;
      totalConvertedCount += grp._count.id;
      totalRewardDays += grp._sum.rewardDays ?? 0;
    } else if (grp.status === "PAID_OUT") {
      totalPaidOutUsd += sum;
      totalConvertedCount += grp._count.id;
      totalRewardDays += grp._sum.rewardDays ?? 0;
    }
  }

  return {
    items: rows.map((r) => ({
      id: r.id,
      referrerId: r.referrerId,
      referrerEmail: r.referrer.email,
      referrerCode: r.referrer.referralCode,
      referredUserId: r.referredUserId,
      referredUserEmail: referredEmailMap.get(r.referredUserId) ?? null,
      paymentId: r.paymentId,
      commissionUsd: r.commissionUsd,
      rewardDays: r.rewardDays,
      status: r.status,
      grantedAt: r.grantedAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
    })),
    summary: {
      totalReferrers: uniqueReferrersRaw.length,
      totalConvertedCount,
      totalRewardDays,
      pendingCommissionUsd: Number(totalPendingUsd.toFixed(2)),
      owedCommissionUsd: Number(totalOwedUsd.toFixed(2)),
      paidOutCommissionUsd: Number(totalPaidOutUsd.toFixed(2)),
    },
    pagination: {
      page: params.page,
      pageSize: params.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / params.pageSize)),
    },
  };
}

export async function updateReferralStatus(
  actor: AdminActor,
  referralId: string,
  input: {
    status: "PENDING" | "GRANTED" | "PAID_OUT";
    reason?: string;
  }
) {
  const existing = await prisma.referralEarning.findUnique({
    where: { id: referralId },
    include: { referrer: { select: { id: true, email: true } } },
  });

  if (!existing) {
    throw new AdminServiceError(
      "Referral earning record not found.",
      404,
      "REFERRAL_NOT_FOUND"
    );
  }

  if (existing.status === input.status) {
    return {
      id: existing.id,
      status: existing.status,
      changed: false,
    };
  }

  const auditReason =
    (input.reason && input.reason.trim()) ||
    `Updated referral earning (${existing.referrer.email}, $${existing.commissionUsd.toFixed(
      2
    )}) status from ${existing.status} to ${input.status}.`;

  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.referralEarning.update({
      where: { id: referralId },
      data: {
        status: input.status,
        ...(input.status === "GRANTED" && !existing.grantedAt
          ? { grantedAt: new Date() }
          : {}),
      },
    });

    await recordAuditEvent(tx, {
      adminUserId: actor.id,
      actorEmail: actor.email,
      targetUserId: existing.referrerId,
      action:
        input.status === "PAID_OUT"
          ? "MARK_REFERRAL_PAID_OUT"
          : "UPDATE_REFERRAL_STATUS",
      reason: auditReason,
      entityType: "REFERRAL",
      entityId: existing.id,
      metadata: {
        previousStatus: existing.status,
        nextStatus: input.status,
        commissionUsd: existing.commissionUsd,
        referredUserId: existing.referredUserId,
      },
      ipAddress: actor.ipAddress,
    });

    return row;
  });

  return {
    id: updated.id,
    referrerId: updated.referrerId,
    referrerEmail: existing.referrer.email,
    commissionUsd: updated.commissionUsd,
    status: updated.status,
    grantedAt: updated.grantedAt?.toISOString() ?? null,
    changed: true,
  };
}
