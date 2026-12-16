"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin/auth";
import {
  manageUserSubscription,
  reconcileExpiredSubscriptions,
} from "@/lib/admin/subscriptions-service";
import {
  resetUserPasswordByAdmin,
  updateUserAccount,
} from "@/lib/admin/users-service";
import {
  approveManualPaymentService,
  directApprovePaymentByEmailService,
  refundPaymentService,
  rejectManualPaymentService,
} from "@/lib/admin/payments-service";
import { updateReferralStatus } from "@/lib/admin/referrals-service";
import { updatePlan } from "@/lib/admin/plans-service";
import { updateSystemSettings } from "@/lib/admin/settings";
import {
  deleteTradeSetupByAdmin,
  updateTradeSetupByAdmin,
} from "@/lib/admin/setups-service";
import {
  directApprovePaymentSchema,
  refundPaymentSchema,
  updatePlanSchema,
  updateReferralSchema,
  updateSettingsSchema,
  updateTradeSetupSchema,
  updateUserSchema,
} from "@/lib/admin/validators";

/**
 * Grants or extends VIP subscription (default 30 days) for a user without requiring checkout.
 * If the user already holds an active unexpired subscription, extends from their current expiry.
 * Records override reason and creates an immutable AdminAuditEvent inside a DB transaction.
 * Only callable by verified active ADMIN accounts.
 */
export async function grantManualVip(
  userId: string,
  reason?: string,
  options?: { durationDays?: number; planId?: string }
) {
  const ctx = await requireAdmin({
    permission: "subscriptions:write",
    rateLimit: false,
  });

  if (!userId || typeof userId !== "string") {
    throw new Error("Target userId is required.");
  }

  const durationDays =
    typeof options?.durationDays === "number" &&
    Number.isInteger(options.durationDays) &&
    options.durationDays >= 1 &&
    options.durationDays <= 3650
      ? options.durationDays
      : 30;

  await manageUserSubscription(
    { id: ctx.admin.id, email: ctx.admin.email, ipAddress: ctx.ipAddress },
    userId,
    {
      action: "GRANT",
      durationDays,
      planId: options?.planId,
      reason,
    }
  );

  revalidatePath("/admin");
  revalidatePath("/terminal");
  revalidatePath("/dashboard");
  revalidatePath("/account");

  return { success: true };
}

/**
 * Revokes VIP / Active subscription, setting status to INACTIVE.
 * Records revocation reason and creates an AdminAuditEvent atomically.
 * Only callable by verified active ADMIN accounts.
 */
export async function revokeVip(userId: string, reason?: string) {
  const ctx = await requireAdmin({
    permission: "subscriptions:write",
    rateLimit: false,
  });

  if (!userId || typeof userId !== "string") {
    throw new Error("Target userId is required.");
  }

  await manageUserSubscription(
    { id: ctx.admin.id, email: ctx.admin.email, ipAddress: ctx.ipAddress },
    userId,
    {
      action: "REVOKE",
      reason,
    }
  );

  revalidatePath("/admin");
  revalidatePath("/terminal");
  revalidatePath("/dashboard");
  revalidatePath("/account");

  return { success: true };
}

/**
 * Resets an operator's passkey/password directly from the administrative portal.
 * Increments tokenVersion to revoke all existing sessions for the target user.
 * Only callable by verified active ADMIN accounts.
 */
export async function adminResetPassword(
  userId: string,
  customPassword?: string
) {
  const ctx = await requireAdmin({
    permission: "users:write",
    rateLimit: false,
  });

  if (!userId || typeof userId !== "string") {
    throw new Error("Target userId is required.");
  }

  const result = await resetUserPasswordByAdmin(
    { id: ctx.admin.id, email: ctx.admin.email, ipAddress: ctx.ipAddress },
    userId,
    { customPassword }
  );

  revalidatePath("/admin");

  return {
    success: true,
    newPassword: result.newPassword,
    email: result.email,
  };
}

/**
 * Approves a pending Paybill / manual payment record and activates the user's Pro subscription
 * for the corresponding plan duration (30 days for Monthly $48, 365 days for Yearly $188).
 * Only callable by verified active ADMIN accounts.
 */
export async function approveManualPayment(paymentId: string, note?: string) {
  const ctx = await requireAdmin({
    permission: "payments:write",
    rateLimit: false,
  });

  if (!paymentId || typeof paymentId !== "string") {
    throw new Error("Payment ID is required.");
  }

  const result = await approveManualPaymentService(
    { id: ctx.admin.id, email: ctx.admin.email, ipAddress: ctx.ipAddress },
    paymentId,
    { note }
  );

  revalidatePath("/admin");
  revalidatePath("/terminal");
  revalidatePath("/dashboard");
  revalidatePath("/account");
  revalidatePath("/pricing");
  revalidatePath("/checkout");
  revalidatePath("/payment/status");

  return {
    success: true,
    email: result.email,
    amount: result.amount,
  };
}

/**
 * Rejects / marks a pending Paybill / manual payment record as FAILED without granting access.
 * Only callable by verified active ADMIN accounts.
 */
export async function rejectManualPayment(paymentId: string, reason?: string) {
  const ctx = await requireAdmin({
    permission: "payments:write",
    rateLimit: false,
  });

  if (!paymentId || typeof paymentId !== "string") {
    throw new Error("Payment ID is required.");
  }

  const result = await rejectManualPaymentService(
    { id: ctx.admin.id, email: ctx.admin.email, ipAddress: ctx.ipAddress },
    paymentId,
    reason
  );

  revalidatePath("/admin");
  revalidatePath("/payment/status");

  return {
    success: true,
    email: result.email,
  };
}

/**
 * Approves a customer directly by email (for customers who sent Paybill proof
 * directly to Support@xauusdtracker.com without clicking Submit on checkout).
 * Finds or creates the user, records a COMPLETED PAYBILL payment, and activates Pro access.
 */
export async function approveManualPaymentByEmail(input: {
  email: string;
  planId: string;
  reference?: string;
  note?: string;
}) {
  const ctx = await requireAdmin({
    permission: "payments:write",
    rateLimit: false,
  });

  const validated = directApprovePaymentSchema.parse({
    email: input.email,
    planId: input.planId || "monthly",
    reference: input.reference,
    note: input.note,
  });

  const result = await directApprovePaymentByEmailService(
    { id: ctx.admin.id, email: ctx.admin.email, ipAddress: ctx.ipAddress },
    validated
  );

  revalidatePath("/admin");
  revalidatePath("/terminal");
  revalidatePath("/dashboard");
  revalidatePath("/account");
  revalidatePath("/pricing");
  revalidatePath("/checkout");
  revalidatePath("/payment/status");

  return {
    success: true,
    email: result.email,
    planName: result.planName,
    amountUsd: result.amountUsd,
    reference: result.reference,
    createdNewAccount: result.createdNewAccount,
  };
}

/**
 * Updates a user's account status (ACTIVE/SUSPENDED) or role (USER/ADMIN).
 * Automatically revokes the target user's active JWT sessions via tokenVersion increment.
 */
export async function updateUserAccountAction(
  userId: string,
  input: { role?: "USER" | "ADMIN"; status?: "ACTIVE" | "SUSPENDED"; reason?: string }
) {
  const ctx = await requireAdmin({
    permission: input.role !== undefined ? "users:role" : "users:write",
    rateLimit: false,
  });

  const validated = updateUserSchema.parse(input);
  const result = await updateUserAccount(
    { id: ctx.admin.id, email: ctx.admin.email, ipAddress: ctx.ipAddress },
    userId,
    validated
  );

  revalidatePath("/admin");
  revalidatePath("/dashboard");
  revalidatePath("/account");

  return { success: true, ...result };
}

/**
 * Reconciles all overdue ACTIVE subscriptions whose currentPeriodEnd has elapsed.
 */
export async function reconcileExpiredSubscriptionsAction(reason?: string) {
  const ctx = await requireAdmin({
    permission: "subscriptions:write",
    rateLimit: false,
  });

  const result = await reconcileExpiredSubscriptions(
    { id: ctx.admin.id, email: ctx.admin.email, ipAddress: ctx.ipAddress },
    reason
  );

  revalidatePath("/admin");
  return { success: true, ...result };
}

/**
 * Marks a COMPLETED payment as REFUNDED and optionally revokes subscription access.
 */
export async function refundPaymentAction(
  paymentId: string,
  input: { reason: string; revokeAccess?: boolean }
) {
  const ctx = await requireAdmin({
    permission: "payments:write",
    rateLimit: false,
  });

  const validated = refundPaymentSchema.parse({
    reason: input.reason,
    revokeAccess: input.revokeAccess ?? true,
  });

  const result = await refundPaymentService(
    { id: ctx.admin.id, email: ctx.admin.email, ipAddress: ctx.ipAddress },
    paymentId,
    validated
  );

  revalidatePath("/admin");
  revalidatePath("/dashboard");
  revalidatePath("/account");

  return result;
}

/**
 * Updates a referral commission payout status (PENDING / GRANTED / PAID_OUT).
 */
export async function updateReferralStatusAction(
  referralId: string,
  input: { status: "PENDING" | "GRANTED" | "PAID_OUT"; reason?: string }
) {
  const ctx = await requireAdmin({
    permission: "referrals:write",
    rateLimit: false,
  });

  const validated = updateReferralSchema.parse(input);
  const result = await updateReferralStatus(
    { id: ctx.admin.id, email: ctx.admin.email, ipAddress: ctx.ipAddress },
    referralId,
    validated
  );

  revalidatePath("/admin");
  revalidatePath("/account");

  return { success: true, ...result };
}

/**
 * Updates a subscription plan's pricing, features, interval, or active flag.
 */
export async function updatePlanAction(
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
  const ctx = await requireAdmin({
    permission: "plans:write",
    rateLimit: false,
  });

  const validated = updatePlanSchema.parse(input);
  const result = await updatePlan(
    { id: ctx.admin.id, email: ctx.admin.email, ipAddress: ctx.ipAddress },
    planId,
    validated
  );

  revalidatePath("/admin");
  revalidatePath("/pricing");
  revalidatePath("/checkout");

  return { success: true, plan: result };
}

/**
 * Updates platform system settings atomically with audit logging.
 */
export async function updateSystemSettingsAction(input: {
  settings: Array<{ key: string; value: string }>;
  reason?: string;
}) {
  const ctx = await requireAdmin({
    permission: "settings:write",
    rateLimit: false,
  });

  const validated = updateSettingsSchema.parse(input);
  const updated = await updateSystemSettings({
    adminUserId: ctx.admin.id,
    actorEmail: ctx.admin.email,
    ipAddress: ctx.ipAddress,
    settings: validated.settings,
    reason: validated.reason,
  });

  revalidatePath("/admin");
  revalidatePath("/pricing");
  revalidatePath("/checkout");

  return { success: true, settings: updated };
}

/**
 * Updates or deletes a trade setup / community profit wall post.
 */
export async function moderateTradeSetupAction(
  setupId: string,
  input:
    | { mode: "DELETE"; reason?: string }
    | {
        mode: "UPDATE";
        status?: "ACTIVE" | "INVALIDATED" | "COMPLETED";
        score?: number;
        rationale?: string;
        reason?: string;
      }
) {
  const ctx = await requireAdmin({
    permission: "setups:write",
    rateLimit: false,
  });

  if (input.mode === "DELETE") {
    const res = await deleteTradeSetupByAdmin(
      { id: ctx.admin.id, email: ctx.admin.email, ipAddress: ctx.ipAddress },
      setupId,
      input.reason
    );
    revalidatePath("/admin");
    revalidatePath("/dashboard");
    revalidatePath("/");
    return { success: true, ...res };
  }

  const validated = updateTradeSetupSchema.parse({
    status: input.status,
    score: input.score,
    rationale: input.rationale,
    reason: input.reason,
  });

  const res = await updateTradeSetupByAdmin(
    { id: ctx.admin.id, email: ctx.admin.email, ipAddress: ctx.ipAddress },
    setupId,
    validated
  );

  revalidatePath("/admin");
  revalidatePath("/dashboard");
  return { success: true, setup: res };
}
