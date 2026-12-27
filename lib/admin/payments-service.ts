import crypto from "crypto";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withDbRetry } from "@/lib/db-retry";
import { AdminServiceError } from "@/lib/admin/http";
import { recordAuditEvent } from "@/lib/admin/audit";
import { activateSuccessfulPayment } from "@/lib/payment-activation";
import { getPlanById } from "@/lib/plan-config";
import {
  AdminActor,
  deriveEffectiveSubscriptionStatus,
} from "@/lib/admin/users-service";

export interface ListPaymentsParams {
  page: number;
  pageSize: number;
  search?: string;
  status?: "ALL" | "PENDING" | "COMPLETED" | "FAILED" | "REFUNDED";
  provider?: string;
  userId?: string;
  excludeSandbox?: boolean;
  dateFrom?: Date;
  dateTo?: Date;
  sortBy?: "createdAt" | "amount" | "confirmedAt";
  sortDir?: "asc" | "desc";
}

export async function listPayments(params: ListPaymentsParams) {
  const where: Prisma.PaymentWhereInput = {};

  if (params.status && params.status !== "ALL") {
    where.status = params.status;
  }

  if (params.provider && params.provider !== "ALL") {
    const providers = params.provider
      .split(",")
      .map((p) => p.trim().toUpperCase())
      .filter(Boolean);
    if (providers.length === 1) {
      where.provider = providers[0];
    } else if (providers.length > 1) {
      where.provider = { in: providers };
    }
  } else if (params.excludeSandbox) {
    where.provider = { not: "STRIPE_SANDBOX" };
  }

  if (params.userId) {
    where.userId = params.userId;
  }

  if (params.dateFrom || params.dateTo) {
    where.createdAt = {
      ...(params.dateFrom ? { gte: params.dateFrom } : {}),
      ...(params.dateTo ? { lte: params.dateTo } : {}),
    };
  }

  if (params.search && params.search.trim()) {
    const q = params.search.trim();
    where.OR = [
      { id: { contains: q, mode: "insensitive" } },
      { providerReference: { contains: q, mode: "insensitive" } },
      { user: { email: { contains: q, mode: "insensitive" } } },
    ];
  }

  const orderBy: Prisma.PaymentOrderByWithRelationInput =
    params.sortBy === "amount"
      ? { amount: params.sortDir ?? "desc" }
      : params.sortBy === "confirmedAt"
      ? { confirmedAt: params.sortDir ?? "desc" }
      : { createdAt: params.sortDir ?? "desc" };

  const skip = (params.page - 1) * params.pageSize;

  const [total, rows, summaryAgg] = await Promise.all([
    prisma.payment.count({ where }),
    prisma.payment.findMany({
      where,
      orderBy,
      skip,
      take: params.pageSize,
      include: {
        user: {
          select: {
            id: true,
            email: true,
            status: true,
            subscription: {
              select: {
                status: true,
                source: true,
                currentPeriodEnd: true,
                updatedAt: true,
              },
            },
          },
        },
      },
    }),
    prisma.payment.aggregate({
      where,
      _sum: { amount: true },
      _count: { id: true },
    }),
  ]);

  const now = new Date();

  return {
    items: rows.map((p) => ({
      id: p.id,
      userId: p.userId,
      userEmail: p.user.email,
      provider: p.provider,
      providerReference: p.providerReference,
      amount: p.amount,
      currency: p.currency,
      status: p.status,
      createdAt: p.createdAt.toISOString(),
      confirmedAt: p.confirmedAt?.toISOString() ?? null,
      userSubscriptionStatus: deriveEffectiveSubscriptionStatus(
        p.user.subscription,
        now,
        p.user.status
      ),
    })),
    summary: {
      matchingCount: summaryAgg._count.id,
      matchingAmountUsd: Number((summaryAgg._sum.amount ?? 0).toFixed(2)),
    },
    pagination: {
      page: params.page,
      pageSize: params.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / params.pageSize)),
    },
  };
}

export async function getPaymentDetail(paymentId: string) {
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          role: true,
          status: true,
          subscription: {
            include: { plan: true },
          },
        },
      },
    },
  });

  if (!payment) {
    throw new AdminServiceError("Payment record not found.", 404, "PAYMENT_NOT_FOUND");
  }

  const now = new Date();

  return {
    id: payment.id,
    userId: payment.userId,
    userEmail: payment.user.email,
    userStatus: payment.user.status,
    provider: payment.provider,
    providerReference: payment.providerReference,
    amount: payment.amount,
    currency: payment.currency,
    status: payment.status,
    createdAt: payment.createdAt.toISOString(),
    confirmedAt: payment.confirmedAt?.toISOString() ?? null,
    subscription: payment.user.subscription
      ? {
          id: payment.user.subscription.id,
          planName: payment.user.subscription.plan?.name ?? null,
          status: deriveEffectiveSubscriptionStatus(
            payment.user.subscription,
            now,
            payment.user.status
          ),
          rawStatus: payment.user.subscription.status,
          source: payment.user.subscription.source,
          currentPeriodEnd:
            payment.user.subscription.currentPeriodEnd?.toISOString() ?? null,
        }
      : null,
  };
}

export async function approveManualPaymentService(
  actor: AdminActor,
  paymentId: string,
  options?: { note?: string; reference?: string }
) {
  const payment = await withDbRetry(() =>
    prisma.payment.findUnique({
      where: { id: paymentId },
      include: { user: { select: { id: true, email: true } } },
    })
  );

  if (!payment) {
    throw new AdminServiceError("Payment record not found.", 404, "PAYMENT_NOT_FOUND");
  }

  if (!payment.user) {
    throw new AdminServiceError(
      "Customer account linked to this payment no longer exists.",
      404,
      "USER_NOT_FOUND"
    );
  }

  if (payment.status === "COMPLETED") {
    throw new AdminServiceError(
      "This payment has already been approved and activated.",
      409,
      "ALREADY_COMPLETED"
    );
  }

  if (payment.status === "REFUNDED") {
    throw new AdminServiceError(
      "Refunded payments cannot be re-approved. Create a new payment record instead.",
      409,
      "PAYMENT_REFUNDED"
    );
  }

  const finalRef =
    (options?.reference && options.reference.trim()) ||
    payment.providerReference ||
    `PAYBILL-APPROVED-${payment.id}`;

  const auditReason =
    (options?.note && options.note.trim()) ||
    `Manual payment approved (${payment.provider}${
      finalRef ? ` · Ref: ${finalRef}` : ""
    } · $${payment.amount.toFixed(2)}).`;

  // Execute activation and audit log safely so transient hiccups cannot fail an approval
  if (payment.status !== "PENDING") {
    await withDbRetry(() =>
      prisma.payment.update({
        where: { id: payment.id },
        data: { status: "PENDING" },
      })
    );
  }

  const activationResult = await activateSuccessfulPayment(payment.id, finalRef);

  if (!activationResult.success) {
    throw new AdminServiceError(
      activationResult.error || "Failed to activate payment.",
      500,
      "ACTIVATION_FAILED"
    );
  }

  const auditPayload = {
    adminUserId: actor.id,
    actorEmail: actor.email,
    targetUserId: payment.userId,
    action: "APPROVE_MANUAL_PAYMENT",
    reason: auditReason,
    entityType: "PAYMENT",
    entityId: payment.id,
    metadata: {
      provider: payment.provider,
      providerReference: finalRef,
      amount: payment.amount,
      currency: payment.currency,
    },
    ipAddress: actor.ipAddress,
  };

  try {
    await recordAuditEvent(prisma, auditPayload);
  } catch (auditErr) {
    console.warn("[admin-payments] Retrying audit event write after approval:", auditErr);
    await recordAuditEvent(prisma, auditPayload).catch((retryErr) => {
      console.error(
        "[admin-payments] Payment activated but audit log write failed:",
        retryErr
      );
    });
  }

  return {
    success: true,
    paymentId: payment.id,
    email: payment.user.email,
    amount: payment.amount,
    reference: finalRef,
  };
}

export async function rejectManualPaymentService(
  actor: AdminActor,
  paymentId: string,
  reason?: string
) {
  const payment = await withDbRetry(() =>
    prisma.payment.findUnique({
      where: { id: paymentId },
      include: { user: { select: { id: true, email: true } } },
    })
  );

  if (!payment) {
    throw new AdminServiceError("Payment record not found.", 404, "PAYMENT_NOT_FOUND");
  }

  if (payment.status === "COMPLETED") {
    throw new AdminServiceError(
      "Cannot reject an already completed payment. Use refund or revoke access instead.",
      409,
      "ALREADY_COMPLETED"
    );
  }

  const validReason =
    (reason && reason.trim()) ||
    `Manual payment proof rejected (${payment.provider}${
      payment.providerReference ? ` · Ref: ${payment.providerReference}` : ""
    }).`;

  await withDbRetry(() =>
    prisma.$transaction([
      prisma.payment.update({
        where: { id: payment.id },
        data: { status: "FAILED" },
      }),
      prisma.adminAuditEvent.create({
        data: {
          adminUserId: actor.id,
          actorEmail: actor.email,
          targetUserId: payment.userId,
          action: "REJECT_MANUAL_PAYMENT",
          reason: validReason,
          entityType: "PAYMENT",
          entityId: payment.id,
          metadata: {
            provider: payment.provider,
            providerReference: payment.providerReference,
            amount: payment.amount,
          },
          ipAddress: actor.ipAddress,
        },
      }),
    ])
  );

  return {
    success: true,
    paymentId: payment.id,
    email: payment.user.email,
  };
}

export async function refundPaymentService(
  actor: AdminActor,
  paymentId: string,
  input: { reason: string; revokeAccess: boolean }
) {
  const payment = await withDbRetry(() =>
    prisma.payment.findUnique({
      where: { id: paymentId },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            subscription: { select: { id: true, status: true, currentPeriodEnd: true } },
          },
        },
      },
    })
  );

  if (!payment) {
    throw new AdminServiceError("Payment record not found.", 404, "PAYMENT_NOT_FOUND");
  }

  if (payment.status === "REFUNDED") {
    throw new AdminServiceError(
      "This payment has already been marked as refunded.",
      409,
      "ALREADY_REFUNDED"
    );
  }

  if (payment.status !== "COMPLETED") {
    throw new AdminServiceError(
      "Only COMPLETED payments can be refunded.",
      400,
      "INVALID_PAYMENT_STATE"
    );
  }

  await prisma.$transaction(
    async (tx) => {
      await tx.payment.update({
        where: { id: payment.id },
        data: { status: "REFUNDED" },
      });

      if (input.revokeAccess) {
        await tx.subscription.upsert({
          where: { userId: payment.userId },
          create: {
            userId: payment.userId,
            status: "INACTIVE",
            source: "MANUAL_OVERRIDE",
            currentPeriodEnd: null,
          },
          update: {
            status: "INACTIVE",
            currentPeriodEnd: null,
          },
        });
      }

      await recordAuditEvent(tx, {
        adminUserId: actor.id,
        actorEmail: actor.email,
        targetUserId: payment.userId,
        action: "REFUND_PAYMENT",
        reason: input.reason.trim(),
        entityType: "PAYMENT",
        entityId: payment.id,
        metadata: {
          provider: payment.provider,
          providerReference: payment.providerReference,
          amount: payment.amount,
          currency: payment.currency,
          accessRevoked: input.revokeAccess,
        },
        ipAddress: actor.ipAddress,
      });
    },
    { maxWait: 10_000, timeout: 20_000 }
  );

  return {
    success: true,
    paymentId: payment.id,
    email: payment.user.email,
    amount: payment.amount,
    accessRevoked: input.revokeAccess,
  };
}

export async function directApprovePaymentByEmailService(
  actor: AdminActor,
  input: {
    email: string;
    planId: string;
    reference?: string;
    note?: string;
  }
) {
  const cleanEmail = (input.email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new AdminServiceError(
      "Please enter a valid customer email address.",
      400,
      "INVALID_EMAIL"
    );
  }

  // Resolve plan from DB first if available, else fallback to plan-config
  let planName = "";
  let priceUsd = 0;
  const configPlan = getPlanById(input.planId || "monthly");
  planName = configPlan.name;
  priceUsd = configPlan.priceUsd;

  if (prisma.plan?.findUnique) {
    try {
      const dbPlan = await prisma.plan.findUnique({
        where: { id: input.planId || "monthly" },
      });
      if (dbPlan && dbPlan.priceUsd > 0) {
        planName = dbPlan.name;
        priceUsd = dbPlan.priceUsd;
      }
    } catch {}
  }

  let user = await withDbRetry(() =>
    prisma.user.findUnique({
      where: { email: cleanEmail },
    })
  );

  let createdNewAccount = false;
  if (!user) {
    const tempPassword = crypto.randomBytes(16).toString("base64url");
    const tempHash = await bcrypt.hash(tempPassword, 10);
    user = await withDbRetry(() =>
      prisma.user.create({
        data: {
          email: cleanEmail,
          passwordHash: tempHash,
          role: "USER",
          subscription: {
            create: { status: "INACTIVE" },
          },
        },
      })
    );
    createdNewAccount = true;
  }

  const cleanRefInput = (input.reference || "").trim().toUpperCase();
  const randomSuffix = crypto.randomBytes(3).toString("hex").toUpperCase();
  let finalReference =
    cleanRefInput ||
    `PB-DIRECT-${Date.now().toString(36).toUpperCase()}-${randomSuffix}`;

  if (cleanRefInput) {
    const existingByRef = await withDbRetry(() =>
      prisma.payment.findUnique({
        where: { providerReference: finalReference },
      })
    );
    if (existingByRef) {
      if (existingByRef.status === "COMPLETED") {
        throw new AdminServiceError(
          `Reference '${finalReference}' is already linked to a completed payment.`,
          409,
          "DUPLICATE_REFERENCE"
        );
      }
      finalReference = `${finalReference}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
    }
  }

  const payment = await withDbRetry(() =>
    prisma.payment.create({
      data: {
        userId: user.id,
        provider: "PAYBILL",
        providerReference: finalReference,
        amount: priceUsd,
        currency: "USD",
        status: "PENDING",
      },
    })
  );

  const activationResult = await activateSuccessfulPayment(
    payment.id,
    finalReference
  );
  if (!activationResult.success) {
    // Clean up failed pending record so we don't leave dangling partial records
    await prisma.payment
      .update({
        where: { id: payment.id },
        data: { status: "FAILED" },
      })
      .catch(() => null);
    throw new AdminServiceError(
      activationResult.error || "Failed to activate subscription.",
      500,
      "ACTIVATION_FAILED"
    );
  }

  const auditReason =
    (input.note && input.note.trim()) ||
    `Direct Paybill approval for ${planName} ($${priceUsd}) · Ref: ${finalReference}`;

  const directAuditPayload = {
    adminUserId: actor.id,
    actorEmail: actor.email,
    targetUserId: user.id,
    action: "APPROVE_MANUAL_PAYMENT",
    reason: auditReason,
    entityType: "PAYMENT",
    entityId: payment.id,
    metadata: {
      directEmailApproval: true,
      planId: input.planId || "monthly",
      planName,
      amountUsd: priceUsd,
      reference: finalReference,
      createdNewAccount,
    },
    ipAddress: actor.ipAddress,
  };

  try {
    await recordAuditEvent(prisma, directAuditPayload);
  } catch (auditErr) {
    console.warn("[admin-payments] Retrying direct-approve audit write:", auditErr);
    await recordAuditEvent(prisma, directAuditPayload).catch((retryErr) => {
      console.error(
        "[admin-payments] Direct payment activated but audit log write failed:",
        retryErr
      );
    });
  }

  return {
    success: true,
    paymentId: payment.id,
    email: user.email,
    planName,
    amountUsd: priceUsd,
    reference: finalReference,
    createdNewAccount,
  };
}
