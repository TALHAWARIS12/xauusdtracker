import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

type AuditDbClient = Pick<typeof prisma, "adminAuditEvent"> | Prisma.TransactionClient;

export interface RecordAuditParams {
  adminUserId: string;
  actorEmail?: string | null;
  targetUserId?: string | null;
  action: string;
  reason: string;
  entityType?: string;
  entityId?: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string;
}

/**
 * Persists an immutable administrative audit event.
 * Accepts either the global Prisma client or an active transaction client so
 * sensitive mutations and their audit trail commit atomically.
 */
export async function recordAuditEvent(
  db: AuditDbClient,
  params: RecordAuditParams
) {
  return db.adminAuditEvent.create({
    data: {
      adminUserId: params.adminUserId,
      actorEmail: params.actorEmail ?? null,
      targetUserId: params.targetUserId ?? null,
      action: params.action,
      reason: params.reason.slice(0, 500),
      entityType: params.entityType ?? null,
      entityId: params.entityId ?? null,
      metadata: params.metadata
        ? (params.metadata as Prisma.InputJsonValue)
        : undefined,
      ipAddress: params.ipAddress ?? null,
    },
  });
}

export interface ListAuditLogsParams {
  page: number;
  pageSize: number;
  search?: string;
  action?: string;
  entityType?: string;
  adminUserId?: string;
  targetUserId?: string;
  dateFrom?: Date;
  dateTo?: Date;
}

export async function listAuditLogs(params: ListAuditLogsParams) {
  const where: Prisma.AdminAuditEventWhereInput = {};

  if (params.action && params.action !== "ALL") {
    where.action = params.action;
  }
  if (params.entityType && params.entityType !== "ALL") {
    where.entityType = params.entityType;
  }
  if (params.adminUserId) {
    where.adminUserId = params.adminUserId;
  }
  if (params.targetUserId) {
    where.targetUserId = params.targetUserId;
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
      { reason: { contains: q, mode: "insensitive" } },
      { action: { contains: q, mode: "insensitive" } },
      { actorEmail: { contains: q, mode: "insensitive" } },
      { entityId: { contains: q, mode: "insensitive" } },
      { adminUser: { email: { contains: q, mode: "insensitive" } } },
      { targetUser: { email: { contains: q, mode: "insensitive" } } },
    ];
  }

  const skip = (params.page - 1) * params.pageSize;

  const [total, rows, distinctActions] = await Promise.all([
    prisma.adminAuditEvent.count({ where }),
    prisma.adminAuditEvent.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take: params.pageSize,
      include: {
        adminUser: { select: { id: true, email: true } },
        targetUser: { select: { id: true, email: true } },
      },
    }),
    prisma.adminAuditEvent.groupBy({
      by: ["action"],
      _count: { id: true },
      orderBy: { _count: { id: "desc" } },
    }),
  ]);

  return {
    items: rows.map((row) => ({
      id: row.id,
      adminUserId: row.adminUserId,
      adminEmail: row.adminUser?.email ?? row.actorEmail ?? "System",
      targetUserId: row.targetUserId,
      targetEmail: row.targetUser?.email ?? null,
      action: row.action,
      reason: row.reason,
      entityType: row.entityType,
      entityId: row.entityId,
      metadata: row.metadata,
      ipAddress: row.ipAddress,
      createdAt: row.createdAt.toISOString(),
    })),
    availableActions: distinctActions.map((a) => ({
      action: a.action,
      count: a._count.id,
    })),
    pagination: {
      page: params.page,
      pageSize: params.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / params.pageSize)),
    },
  };
}
