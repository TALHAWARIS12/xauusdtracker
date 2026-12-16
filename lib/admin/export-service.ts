import { prisma } from "@/lib/prisma";
import { recordAuditEvent } from "@/lib/admin/audit";
import {
  AdminActor,
  deriveEffectiveSubscriptionStatus,
} from "@/lib/admin/users-service";

/**
 * RFC 4180 CSV cell escaping with formula-injection protection
 * (neutralizes leading '=', '+', '-', '@', '\t', '\r' spreadsheet payloads).
 */
export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function serializeToCsv(
  headers: string[],
  rows: Array<Record<string, unknown>>
): string {
  const headerLine = headers.map(escapeCsvCell).join(",");
  const dataLines = rows.map((row) =>
    headers.map((key) => escapeCsvCell(row[key])).join(",")
  );
  return [headerLine, ...dataLines].join("\r\n");
}

export type ExportResource =
  | "users"
  | "payments"
  | "subscriptions"
  | "referrals"
  | "audit-logs";

export async function generateAdminExport(
  actor: AdminActor,
  params: {
    resource: ExportResource;
    format: "csv" | "json";
    limit: number;
  }
) {
  const now = new Date();
  let headers: string[] = [];
  let rows: Array<Record<string, unknown>> = [];

  switch (params.resource) {
    case "users": {
      const users = await prisma.user.findMany({
        orderBy: { createdAt: "desc" },
        take: params.limit,
        include: {
          subscription: { include: { plan: { select: { name: true } } } },
        },
      });
      headers = [
        "id",
        "email",
        "role",
        "accountStatus",
        "subscriptionStatus",
        "subscriptionSource",
        "planName",
        "currentPeriodEnd",
        "lastLoginAt",
        "createdAt",
      ];
      rows = users.map((u) => ({
        id: u.id,
        email: u.email,
        role: u.role,
        accountStatus: u.status,
        subscriptionStatus: deriveEffectiveSubscriptionStatus(u.subscription, now),
        subscriptionSource: u.subscription?.source ?? "",
        planName: u.subscription?.plan?.name ?? "",
        currentPeriodEnd: u.subscription?.currentPeriodEnd?.toISOString() ?? "",
        lastLoginAt: u.lastLoginAt?.toISOString() ?? "",
        createdAt: u.createdAt.toISOString(),
      }));
      break;
    }

    case "payments": {
      const payments = await prisma.payment.findMany({
        orderBy: { createdAt: "desc" },
        take: params.limit,
        include: { user: { select: { email: true } } },
      });
      headers = [
        "id",
        "userId",
        "userEmail",
        "provider",
        "providerReference",
        "amount",
        "currency",
        "status",
        "createdAt",
        "confirmedAt",
      ];
      rows = payments.map((p) => ({
        id: p.id,
        userId: p.userId,
        userEmail: p.user.email,
        provider: p.provider,
        providerReference: p.providerReference ?? "",
        amount: p.amount,
        currency: p.currency,
        status: p.status,
        createdAt: p.createdAt.toISOString(),
        confirmedAt: p.confirmedAt?.toISOString() ?? "",
      }));
      break;
    }

    case "subscriptions": {
      const subs = await prisma.subscription.findMany({
        orderBy: { updatedAt: "desc" },
        take: params.limit,
        include: {
          user: { select: { email: true, status: true } },
          plan: { select: { name: true, priceUsd: true, billingInterval: true } },
        },
      });
      headers = [
        "id",
        "userId",
        "userEmail",
        "userStatus",
        "planName",
        "priceUsd",
        "billingInterval",
        "rawStatus",
        "effectiveStatus",
        "source",
        "currentPeriodEnd",
        "updatedAt",
      ];
      rows = subs.map((s) => ({
        id: s.id,
        userId: s.userId,
        userEmail: s.user.email,
        userStatus: s.user.status,
        planName: s.plan?.name ?? "",
        priceUsd: s.plan?.priceUsd ?? "",
        billingInterval: s.plan?.billingInterval ?? "",
        rawStatus: s.status,
        effectiveStatus: deriveEffectiveSubscriptionStatus(s, now),
        source: s.source,
        currentPeriodEnd: s.currentPeriodEnd?.toISOString() ?? "",
        updatedAt: s.updatedAt.toISOString(),
      }));
      break;
    }

    case "referrals": {
      const referrals = await prisma.referralEarning.findMany({
        orderBy: { createdAt: "desc" },
        take: params.limit,
        include: { referrer: { select: { email: true } } },
      });
      headers = [
        "id",
        "referrerId",
        "referrerEmail",
        "referredUserId",
        "paymentId",
        "commissionUsd",
        "rewardDays",
        "status",
        "grantedAt",
        "createdAt",
      ];
      rows = referrals.map((r) => ({
        id: r.id,
        referrerId: r.referrerId,
        referrerEmail: r.referrer.email,
        referredUserId: r.referredUserId,
        paymentId: r.paymentId ?? "",
        commissionUsd: r.commissionUsd,
        rewardDays: r.rewardDays,
        status: r.status,
        grantedAt: r.grantedAt?.toISOString() ?? "",
        createdAt: r.createdAt.toISOString(),
      }));
      break;
    }

    case "audit-logs": {
      const audits = await prisma.adminAuditEvent.findMany({
        orderBy: { createdAt: "desc" },
        take: params.limit,
        include: {
          adminUser: { select: { email: true } },
          targetUser: { select: { email: true } },
        },
      });
      headers = [
        "id",
        "createdAt",
        "adminEmail",
        "targetEmail",
        "action",
        "entityType",
        "entityId",
        "reason",
        "ipAddress",
      ];
      rows = audits.map((a) => ({
        id: a.id,
        createdAt: a.createdAt.toISOString(),
        adminEmail: a.adminUser?.email ?? a.actorEmail ?? "System",
        targetEmail: a.targetUser?.email ?? "",
        action: a.action,
        entityType: a.entityType ?? "",
        entityId: a.entityId ?? "",
        reason: a.reason,
        ipAddress: a.ipAddress ?? "",
      }));
      break;
    }
  }

  // Record audit trail for data exports
  await recordAuditEvent(prisma, {
    adminUserId: actor.id,
    actorEmail: actor.email,
    targetUserId: null,
    action: "ADMIN_DATA_EXPORT",
    reason: `Exported ${rows.length} ${params.resource} record(s) as ${params.format.toUpperCase()}.`,
    entityType: params.resource.toUpperCase(),
    entityId: `${params.resource}:${params.format}`,
    metadata: {
      resource: params.resource,
      format: params.format,
      rowCount: rows.length,
      limit: params.limit,
    },
    ipAddress: actor.ipAddress,
  });

  const timestamp = now.toISOString().slice(0, 10);
  const filename = `xauusd-${params.resource}-${timestamp}.${params.format}`;

  if (params.format === "json") {
    return {
      filename,
      contentType: "application/json; charset=utf-8",
      body: JSON.stringify({ exportedAt: now.toISOString(), resource: params.resource, count: rows.length, rows }, null, 2),
      rowCount: rows.length,
    };
  }

  return {
    filename,
    contentType: "text/csv; charset=utf-8",
    body: serializeToCsv(headers, rows),
    rowCount: rows.length,
  };
}
