import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { AdminServiceError } from "@/lib/admin/http";
import { recordAuditEvent } from "@/lib/admin/audit";
import { AdminActor } from "@/lib/admin/users-service";

export interface ListTradeSetupsParams {
  page: number;
  pageSize: number;
  category?: "ALL" | "TRADING_SETUP" | "COMMUNITY_WIN";
  status?: "ALL" | "ACTIVE" | "INVALIDATED" | "COMPLETED";
  direction?: "ALL" | "BULLISH" | "BEARISH";
  search?: string;
}

export async function listTradeSetups(params: ListTradeSetupsParams) {
  const where: Prisma.TradeSetupWhereInput = {};

  if (params.category === "TRADING_SETUP") {
    where.symbol = { not: "COMMUNITY_WIN" };
  } else if (params.category === "COMMUNITY_WIN") {
    where.symbol = "COMMUNITY_WIN";
  }

  if (params.status && params.status !== "ALL") {
    where.status = params.status;
  }

  if (params.direction && params.direction !== "ALL") {
    where.direction = params.direction;
  }

  if (params.search && params.search.trim()) {
    const q = params.search.trim();
    where.OR = [
      { rationale: { contains: q, mode: "insensitive" } },
      { symbol: { contains: q, mode: "insensitive" } },
      { timeframe: { contains: q, mode: "insensitive" } },
    ];
  }

  const skip = (params.page - 1) * params.pageSize;

  const [total, rows] = await Promise.all([
    prisma.tradeSetup.count({ where }),
    prisma.tradeSetup.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take: params.pageSize,
    }),
  ]);

  return {
    items: rows.map((row) => {
      let communityMetadata: Record<string, unknown> | null = null;
      if (row.symbol === "COMMUNITY_WIN") {
        try {
          communityMetadata = JSON.parse(row.rationale);
        } catch {
          communityMetadata = null;
        }
      }
      return {
        id: row.id,
        category: row.symbol === "COMMUNITY_WIN" ? "COMMUNITY_WIN" : "TRADING_SETUP",
        symbol: row.symbol,
        timeframe: row.timeframe,
        direction: row.direction,
        entryMin: row.entryMin,
        entryMax: row.entryMax,
        stopLoss: row.stopLoss,
        takeProfit: row.takeProfit,
        riskReward: row.riskReward,
        score: row.score,
        rationale: row.rationale,
        communityPost: communityMetadata,
        status: row.status,
        createdAt: row.createdAt.toISOString(),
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

export async function createTradeSetupByAdmin(
  actor: AdminActor,
  input: {
    symbol: string;
    timeframe: string;
    direction: "BULLISH" | "BEARISH";
    entryMin: number;
    entryMax: number;
    stopLoss: number;
    takeProfit: number;
    riskReward: number;
    score: number;
    rationale: string;
    status: "ACTIVE" | "INVALIDATED" | "COMPLETED";
    reason?: string;
  }
) {
  const auditReason =
    (input.reason && input.reason.trim()) ||
    `Published ${input.direction} ${input.symbol} (${input.timeframe}) trade setup.`;

  const created = await prisma.$transaction(async (tx) => {
    const setup = await tx.tradeSetup.create({
      data: {
        symbol: input.symbol,
        timeframe: input.timeframe,
        direction: input.direction,
        entryMin: input.entryMin,
        entryMax: input.entryMax,
        stopLoss: input.stopLoss,
        takeProfit: input.takeProfit,
        riskReward: input.riskReward,
        score: input.score,
        rationale: input.rationale,
        status: input.status,
      },
    });

    await recordAuditEvent(tx, {
      adminUserId: actor.id,
      actorEmail: actor.email,
      targetUserId: null,
      action: "CREATE_TRADE_SETUP",
      reason: auditReason,
      entityType: "TRADE_SETUP",
      entityId: setup.id,
      metadata: {
        symbol: setup.symbol,
        timeframe: setup.timeframe,
        direction: setup.direction,
        score: setup.score,
      },
      ipAddress: actor.ipAddress,
    });

    return setup;
  });

  return {
    id: created.id,
    symbol: created.symbol,
    timeframe: created.timeframe,
    direction: created.direction,
    entryMin: created.entryMin,
    entryMax: created.entryMax,
    stopLoss: created.stopLoss,
    takeProfit: created.takeProfit,
    riskReward: created.riskReward,
    score: created.score,
    rationale: created.rationale,
    status: created.status,
    createdAt: created.createdAt.toISOString(),
  };
}

export async function updateTradeSetupByAdmin(
  actor: AdminActor,
  setupId: string,
  input: {
    status?: "ACTIVE" | "INVALIDATED" | "COMPLETED";
    score?: number;
    rationale?: string;
    reason?: string;
  }
) {
  const existing = await prisma.tradeSetup.findUnique({ where: { id: setupId } });
  if (!existing) {
    throw new AdminServiceError("Trade setup record not found.", 404, "SETUP_NOT_FOUND");
  }

  const auditReason =
    (input.reason && input.reason.trim()) ||
    `Updated trade setup ${setupId} (${existing.symbol}) status ${existing.status}->${
      input.status ?? existing.status
    }.`;

  const updated = await prisma.$transaction(async (tx) => {
    const setup = await tx.tradeSetup.update({
      where: { id: setupId },
      data: {
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.score !== undefined ? { score: input.score } : {}),
        ...(input.rationale !== undefined ? { rationale: input.rationale } : {}),
      },
    });

    await recordAuditEvent(tx, {
      adminUserId: actor.id,
      actorEmail: actor.email,
      targetUserId: null,
      action: "UPDATE_TRADE_SETUP",
      reason: auditReason,
      entityType: "TRADE_SETUP",
      entityId: setup.id,
      metadata: {
        symbol: existing.symbol,
        previousStatus: existing.status,
        nextStatus: setup.status,
      },
      ipAddress: actor.ipAddress,
    });

    return setup;
  });

  return {
    id: updated.id,
    symbol: updated.symbol,
    status: updated.status,
    score: updated.score,
    rationale: updated.rationale,
  };
}

export async function deleteTradeSetupByAdmin(
  actor: AdminActor,
  setupId: string,
  reason?: string
) {
  const existing = await prisma.tradeSetup.findUnique({ where: { id: setupId } });
  if (!existing) {
    throw new AdminServiceError("Trade setup record not found.", 404, "SETUP_NOT_FOUND");
  }

  const isCommunityWin = existing.symbol === "COMMUNITY_WIN";
  const auditReason =
    (reason && reason.trim()) ||
    (isCommunityWin
      ? `Removed moderated community profit post (${setupId}).`
      : `Deleted trade setup ${setupId} (${existing.symbol} ${existing.timeframe}).`);

  await prisma.$transaction(async (tx) => {
    await tx.tradeSetup.delete({ where: { id: setupId } });
    await recordAuditEvent(tx, {
      adminUserId: actor.id,
      actorEmail: actor.email,
      targetUserId: null,
      action: isCommunityWin ? "MODERATE_DELETE_COMMUNITY_WIN" : "DELETE_TRADE_SETUP",
      reason: auditReason,
      entityType: "TRADE_SETUP",
      entityId: setupId,
      metadata: {
        symbol: existing.symbol,
        direction: existing.direction,
        status: existing.status,
      },
      ipAddress: actor.ipAddress,
    });
  });

  return { deleted: true, id: setupId, symbol: existing.symbol };
}
