import { prisma } from "@/lib/prisma";
import { AdminServiceError } from "@/lib/admin/http";
import { recordAuditEvent } from "@/lib/admin/audit";

export interface SystemSettingDefinition {
  key: string;
  defaultValue: string;
  valueType: "STRING" | "NUMBER" | "BOOLEAN" | "JSON";
  category: "GENERAL" | "PAYMENT" | "REFERRAL" | "TRADING" | "SECURITY";
  label: string;
  description: string;
  isPublic: boolean;
}

export const SYSTEM_SETTING_CATALOG: SystemSettingDefinition[] = [
  {
    key: "support.email",
    defaultValue: "Support@xauusdtracker.com",
    valueType: "STRING",
    category: "GENERAL",
    label: "Support Desk Email",
    description: "Official email address displayed for payment proofs and password recovery.",
    isPublic: true,
  },
  {
    key: "site.maintenance_mode",
    defaultValue: "false",
    valueType: "BOOLEAN",
    category: "GENERAL",
    label: "Maintenance Mode",
    description: "Flags whether the platform is undergoing scheduled maintenance.",
    isPublic: true,
  },
  {
    key: "site.announcement_banner",
    defaultValue: "",
    valueType: "STRING",
    category: "GENERAL",
    label: "Global Announcement Banner",
    description: "Optional notice displayed to operators across the platform.",
    isPublic: true,
  },
  {
    key: "payment.paybill_number",
    defaultValue: "985050",
    valueType: "STRING",
    category: "PAYMENT",
    label: "M-Pesa Paybill Number",
    description: "Active M-Pesa Paybill business number for manual Kenyan payments.",
    isPublic: true,
  },
  {
    key: "payment.paybill_account",
    defaultValue: "0900644301",
    valueType: "STRING",
    category: "PAYMENT",
    label: "M-Pesa Paybill Account Number",
    description: "Account reference for M-Pesa Paybill transfers.",
    isPublic: true,
  },
  {
    key: "payment.kes_exchange_rate",
    defaultValue: "129",
    valueType: "NUMBER",
    category: "PAYMENT",
    label: "USD to KES Conversion Rate",
    description: "Reference exchange rate used to display Kenyan Shilling checkout totals.",
    isPublic: true,
  },
  {
    key: "subscription.default_vip_days",
    defaultValue: "30",
    valueType: "NUMBER",
    category: "PAYMENT",
    label: "Default Manual VIP Grant Days",
    description: "Default duration in days applied when granting manual VIP access.",
    isPublic: false,
  },
  {
    key: "referral.commission_percent",
    defaultValue: "20",
    valueType: "NUMBER",
    category: "REFERRAL",
    label: "Referral Commission (%)",
    description: "Percentage of confirmed payment amount credited to referring members.",
    isPublic: true,
  },
  {
    key: "referral.reward_days",
    defaultValue: "7",
    valueType: "NUMBER",
    category: "REFERRAL",
    label: "Referral Free Access Days",
    description: "Free Pro days granted to referrer when a referred member converts.",
    isPublic: true,
  },
  {
    key: "trading.min_risk_reward",
    defaultValue: "1.5",
    valueType: "NUMBER",
    category: "TRADING",
    label: "Minimum Trade Setup R:R",
    description: "Minimum reward-to-risk ratio required by the rule-based trade setup engine.",
    isPublic: false,
  },
  {
    key: "security.session_max_age_days",
    defaultValue: "7",
    valueType: "NUMBER",
    category: "SECURITY",
    label: "Session Lifetime (Days)",
    description: "Maximum duration before an authenticated session requires fresh sign-in.",
    isPublic: false,
  },
];

const CATALOG_MAP = new Map(SYSTEM_SETTING_CATALOG.map((d) => [d.key, d]));

function validateValueByType(
  key: string,
  value: string,
  valueType: "STRING" | "NUMBER" | "BOOLEAN" | "JSON"
): string {
  const trimmed = value.trim();
  if (valueType === "BOOLEAN") {
    if (trimmed !== "true" && trimmed !== "false") {
      throw new AdminServiceError(
        `Setting '${key}' must be 'true' or 'false'.`,
        400,
        "INVALID_SETTING_VALUE"
      );
    }
    return trimmed;
  }

  if (valueType === "NUMBER") {
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || trimmed === "") {
      throw new AdminServiceError(
        `Setting '${key}' must be a valid finite number.`,
        400,
        "INVALID_SETTING_VALUE"
      );
    }
    if (key === "referral.commission_percent" && (parsed < 0 || parsed > 100)) {
      throw new AdminServiceError(
        "Referral commission percentage must be between 0 and 100.",
        400,
        "INVALID_SETTING_VALUE"
      );
    }
    if (
      (key === "payment.kes_exchange_rate" ||
        key === "subscription.default_vip_days" ||
        key === "trading.min_risk_reward" ||
        key === "security.session_max_age_days") &&
      parsed <= 0
    ) {
      throw new AdminServiceError(
        `Setting '${key}' must be greater than zero.`,
        400,
        "INVALID_SETTING_VALUE"
      );
    }
    return String(parsed);
  }

  if (valueType === "JSON") {
    try {
      JSON.parse(trimmed);
      return trimmed;
    } catch {
      throw new AdminServiceError(
        `Setting '${key}' must contain valid JSON.`,
        400,
        "INVALID_SETTING_VALUE"
      );
    }
  }

  if (key === "support.email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    throw new AdminServiceError(
      "Support email must be a valid email address.",
      400,
      "INVALID_SETTING_VALUE"
    );
  }

  return trimmed;
}

/**
 * Ensures all default system settings exist in PostgreSQL without overwriting
 * values customized by an administrator.
 */
export async function ensureSystemSettingsInitialized() {
  const existing = await prisma.systemSetting.findMany({
    select: { key: true },
  });
  const existingKeys = new Set(existing.map((e) => e.key));
  const missing = SYSTEM_SETTING_CATALOG.filter((def) => !existingKeys.has(def.key));

  if (missing.length > 0) {
    await prisma.systemSetting.createMany({
      data: missing.map((def) => ({
        key: def.key,
        value: def.defaultValue,
        valueType: def.valueType,
        category: def.category,
        label: def.label,
        description: def.description,
        isPublic: def.isPublic,
      })),
      skipDuplicates: true,
    });
  }
}

export async function listSystemSettings(category?: string) {
  await ensureSystemSettingsInitialized();

  const rows = await prisma.systemSetting.findMany({
    where: category && category !== "ALL" ? { category: category.toUpperCase() } : undefined,
    orderBy: [{ category: "asc" }, { key: "asc" }],
  });

  return rows.map((row) => ({
    key: row.key,
    value: row.value,
    valueType: row.valueType,
    category: row.category,
    label: row.label,
    description: row.description,
    isPublic: row.isPublic,
    updatedById: row.updatedById,
    updatedAt: row.updatedAt.toISOString(),
  }));
}

export async function updateSystemSettings(params: {
  adminUserId: string;
  actorEmail: string;
  ipAddress?: string;
  settings: Array<{ key: string; value: string }>;
  reason?: string;
}) {
  await ensureSystemSettingsInitialized();

  const keys = params.settings.map((s) => s.key);
  const existingRows = await prisma.systemSetting.findMany({
    where: { key: { in: keys } },
  });
  const existingMap = new Map(existingRows.map((r) => [r.key, r]));

  const validatedChanges: Array<{
    key: string;
    previousValue: string;
    nextValue: string;
  }> = [];

  for (const item of params.settings) {
    const existing = existingMap.get(item.key);
    const catalogDef = CATALOG_MAP.get(item.key);

    if (!existing && !catalogDef) {
      throw new AdminServiceError(
        `Unknown system setting key '${item.key}'.`,
        400,
        "UNKNOWN_SETTING_KEY"
      );
    }

    const valueType = (existing?.valueType ??
      catalogDef?.valueType ??
      "STRING") as "STRING" | "NUMBER" | "BOOLEAN" | "JSON";
    const normalized = validateValueByType(item.key, item.value, valueType);

    validatedChanges.push({
      key: item.key,
      previousValue: existing?.value ?? catalogDef?.defaultValue ?? "",
      nextValue: normalized,
    });
  }

  const auditReason =
    (params.reason && params.reason.trim()) ||
    `Updated ${validatedChanges.length} system setting(s): ${validatedChanges
      .map((c) => c.key)
      .join(", ")}`;

  const updated = await prisma.$transaction(async (tx) => {
    const results = [];
    for (const change of validatedChanges) {
      const row = await tx.systemSetting.update({
        where: { key: change.key },
        data: {
          value: change.nextValue,
          updatedById: params.adminUserId,
        },
      });
      results.push(row);
    }

    await recordAuditEvent(tx, {
      adminUserId: params.adminUserId,
      actorEmail: params.actorEmail,
      targetUserId: null,
      action: "UPDATE_SYSTEM_SETTINGS",
      reason: auditReason,
      entityType: "SYSTEM_SETTING",
      entityId: validatedChanges.map((c) => c.key).join(",").slice(0, 120),
      metadata: {
        changes: validatedChanges,
      },
      ipAddress: params.ipAddress,
    });

    return results;
  });

  return updated.map((row) => ({
    key: row.key,
    value: row.value,
    valueType: row.valueType,
    category: row.category,
    label: row.label,
    description: row.description,
    isPublic: row.isPublic,
    updatedById: row.updatedById,
    updatedAt: row.updatedAt.toISOString(),
  }));
}
