import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin/auth";
import { adminError, adminSuccess } from "@/lib/admin/http";
import { listAuditLogs } from "@/lib/admin/audit";
import { parseDateParam, parseIntParam } from "@/lib/admin/validators";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAdmin({ permission: "audit:read", request: req });
    const sp = req.nextUrl.searchParams;

    const page = parseIntParam(sp.get("page"), 1, 1, 10_000);
    const pageSize = parseIntParam(sp.get("pageSize"), 25, 1, 100);
    const search = sp.get("search") ?? undefined;
    const action = sp.get("action") ?? undefined;
    const entityType = sp.get("entityType") ?? undefined;
    const adminUserId = sp.get("adminUserId") ?? undefined;
    const targetUserId = sp.get("targetUserId") ?? undefined;
    const dateFrom = parseDateParam(sp.get("dateFrom"));
    const dateTo = parseDateParam(sp.get("dateTo"));

    const result = await listAuditLogs({
      page,
      pageSize,
      search,
      action,
      entityType,
      adminUserId,
      targetUserId,
      dateFrom,
      dateTo,
    });

    return adminSuccess(result.items, {
      meta: {
        pagination: result.pagination,
        availableActions: result.availableActions,
      },
      headers: ctx.headers,
    });
  } catch (error) {
    return adminError(error, "Failed to retrieve administrative audit logs.");
  }
}
