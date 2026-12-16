import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin/auth";
import { adminError, adminSuccess } from "@/lib/admin/http";
import { listPayments } from "@/lib/admin/payments-service";
import {
  parseBooleanParam,
  parseDateParam,
  parseIntParam,
} from "@/lib/admin/validators";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAdmin({ permission: "payments:read", request: req });
    const sp = req.nextUrl.searchParams;

    const page = parseIntParam(sp.get("page"), 1, 1, 10_000);
    const pageSize = parseIntParam(sp.get("pageSize"), 25, 1, 100);
    const search = sp.get("search") ?? undefined;
    const statusRaw = (sp.get("status") || "ALL").toUpperCase();
    const status = (
      ["ALL", "PENDING", "COMPLETED", "FAILED", "REFUNDED"].includes(statusRaw)
        ? statusRaw
        : "ALL"
    ) as "ALL" | "PENDING" | "COMPLETED" | "FAILED" | "REFUNDED";
    const provider = sp.get("provider") ?? undefined;
    const userId = sp.get("userId") ?? undefined;
    const excludeSandbox = parseBooleanParam(sp.get("excludeSandbox")) ?? false;
    const dateFrom = parseDateParam(sp.get("dateFrom"));
    const dateTo = parseDateParam(sp.get("dateTo"));
    const sortByRaw = sp.get("sortBy") || "createdAt";
    const sortBy = (
      ["createdAt", "amount", "confirmedAt"].includes(sortByRaw)
        ? sortByRaw
        : "createdAt"
    ) as "createdAt" | "amount" | "confirmedAt";
    const sortDir = sp.get("sortDir") === "asc" ? "asc" : "desc";

    const result = await listPayments({
      page,
      pageSize,
      search,
      status,
      provider,
      userId,
      excludeSandbox,
      dateFrom,
      dateTo,
      sortBy,
      sortDir,
    });

    return adminSuccess(result.items, {
      meta: {
        pagination: result.pagination,
        summary: result.summary,
      },
      headers: ctx.headers,
    });
  } catch (error) {
    return adminError(error, "Failed to retrieve payment records.");
  }
}
