import { z } from "zod";

export function parseIntParam(
  value: string | null,
  fallback: number,
  min: number,
  max: number
): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

export function parseDateParam(value: string | null): Date | undefined {
  if (!value) return undefined;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return undefined;
  return parsed;
}

export function parseBooleanParam(value: string | null): boolean | undefined {
  if (value === null || value === "") return undefined;
  const lower = value.trim().toLowerCase();
  if (lower === "true" || lower === "1") return true;
  if (lower === "false" || lower === "0") return false;
  return undefined;
}

export const reasonSchema = z
  .string()
  .trim()
  .min(3, "Reason must be at least 3 characters.")
  .max(500, "Reason must not exceed 500 characters.");

export const optionalReasonSchema = z
  .string()
  .trim()
  .max(500, "Reason must not exceed 500 characters.")
  .optional();

export const createUserSchema = z.object({
  email: z.string().trim().toLowerCase().email("Valid email address is required."),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters.")
    .max(72, "Password must not exceed 72 characters.")
    .optional(),
  role: z.enum(["USER", "ADMIN"]).default("USER"),
  grantDays: z.number().int().min(0).max(3650).optional(),
  planId: z.string().trim().min(1).max(64).optional(),
  reason: optionalReasonSchema,
});

export const updateUserSchema = z
  .object({
    role: z.enum(["USER", "ADMIN"]).optional(),
    status: z.enum(["ACTIVE", "SUSPENDED"]).optional(),
    reason: optionalReasonSchema,
  })
  .refine((d) => d.role !== undefined || d.status !== undefined, {
    message: "At least one of 'role' or 'status' must be provided.",
  });

export const resetPasswordSchema = z.object({
  customPassword: z.preprocess(
    (val) => (typeof val === "string" ? val.trim() : val),
    z
      .string()
      .min(8, "Custom password must be at least 8 characters.")
      .max(72, "Custom password must not exceed 72 characters.")
      .optional()
      .or(z.literal(""))
  ),
  reason: optionalReasonSchema,
});

export const deleteUserSchema = z.object({
  reason: optionalReasonSchema,
});

export const manageSubscriptionSchema = z.object({
  action: z.enum(["GRANT", "EXTEND", "SET_EXPIRY", "REVOKE", "CANCEL"]),
  planId: z.string().trim().min(1).max(64).optional(),
  durationDays: z.number().int().min(1).max(3650).optional(),
  expiresAt: z.string().datetime().optional(),
  reason: optionalReasonSchema,
});

export const approvePaymentSchema = z.object({
  note: optionalReasonSchema,
  reference: z.string().trim().max(120).optional(),
});

export const rejectPaymentSchema = z.object({
  reason: optionalReasonSchema,
});

export const refundPaymentSchema = z.object({
  reason: reasonSchema,
  revokeAccess: z.boolean().default(true),
});

export const directApprovePaymentSchema = z.object({
  email: z.string().trim().toLowerCase().email("Valid customer email is required."),
  planId: z.string().trim().min(1).max(64).default("monthly"),
  reference: z.string().trim().max(120).optional(),
  note: optionalReasonSchema,
});

export const createPlanSchema = z.object({
  id: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_-]{2,40}$/, "Plan ID must be 2-40 lowercase alphanumeric characters, hyphens, or underscores.")
    .optional(),
  name: z.string().trim().min(2, "Plan name must be at least 2 characters.").max(100),
  priceUsd: z.number().positive("Price must be greater than 0.").max(100_000),
  billingInterval: z.enum(["day", "week", "month", "year"]),
  features: z.array(z.string().trim().min(1).max(200)).max(25).default([]),
  active: z.boolean().default(true),
  reason: optionalReasonSchema,
});

export const updatePlanSchema = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    priceUsd: z.number().positive().max(100_000).optional(),
    billingInterval: z.enum(["day", "week", "month", "year"]).optional(),
    features: z.array(z.string().trim().min(1).max(200)).max(25).optional(),
    active: z.boolean().optional(),
    reason: optionalReasonSchema,
  })
  .refine(
    (d) =>
      d.name !== undefined ||
      d.priceUsd !== undefined ||
      d.billingInterval !== undefined ||
      d.features !== undefined ||
      d.active !== undefined,
    { message: "At least one updatable field is required." }
  );

export const updateReferralSchema = z.object({
  status: z.enum(["PENDING", "GRANTED", "PAID_OUT"]),
  reason: optionalReasonSchema,
});

export const createTradeSetupSchema = z
  .object({
    symbol: z.string().trim().toUpperCase().min(2).max(32).default("XAUUSD"),
    timeframe: z.enum(["1M", "5M", "15M", "30M", "1H", "4H", "1D"]).default("15M"),
    direction: z.enum(["BULLISH", "BEARISH"]),
    entryMin: z.number().positive(),
    entryMax: z.number().positive(),
    stopLoss: z.number().positive(),
    takeProfit: z.number().positive(),
    riskReward: z.number().positive().max(100),
    score: z.number().int().min(0).max(100),
    rationale: z.string().trim().min(10).max(2000),
    status: z.enum(["ACTIVE", "INVALIDATED", "COMPLETED"]).default("ACTIVE"),
    reason: optionalReasonSchema,
  })
  .refine((d) => d.entryMax >= d.entryMin, {
    message: "entryMax must be greater than or equal to entryMin.",
    path: ["entryMax"],
  });

export const updateTradeSetupSchema = z
  .object({
    status: z.enum(["ACTIVE", "INVALIDATED", "COMPLETED"]).optional(),
    score: z.number().int().min(0).max(100).optional(),
    rationale: z.string().trim().min(5).max(2000).optional(),
    reason: optionalReasonSchema,
  })
  .refine(
    (d) =>
      d.status !== undefined ||
      d.score !== undefined ||
      d.rationale !== undefined,
    { message: "At least one updatable field is required." }
  );

export const updateSettingsSchema = z.object({
  settings: z
    .array(
      z.object({
        key: z
          .string()
          .trim()
          .min(2)
          .max(80)
          .regex(/^[a-z0-9._-]+$/i, "Invalid setting key format."),
        value: z.string().max(2000),
      })
    )
    .min(1, "At least one setting entry is required.")
    .max(50),
  reason: optionalReasonSchema,
});

export const exportQuerySchema = z.object({
  resource: z.enum(["users", "payments", "subscriptions", "referrals", "audit-logs"]),
  format: z.enum(["csv", "json"]).default("csv"),
  limit: z.number().int().min(1).max(5000).default(1000),
});
