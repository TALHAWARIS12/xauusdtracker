import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin/auth";
import { adminError, adminSuccess } from "@/lib/admin/http";
import { listSubscriptions } from "@/lib/admin/subscriptions-service";
import { parseIntParam } from "@/lib/admin/validators";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAdmin({
      permission: "subscriptions:read",
      request: req,
    });
    const sp = req.nextUrl.searchParams;
    const page = parseIntParam(sp.get("page"), 1, 1, 10_000);
    const pageSize = parseIntParam(sp.get("pageSize"), 25, 1, 100);
    const search = sp.get("search") ?? undefined;
    const statusRaw = (sp.get("status") || "ALL").toUpperCase();
    const status = (
      ["ALL", "ACTIVE", "EXPIRED", "INACTIVE", "CANCELED"].includes(statusRaw)
        ? statusRaw
        : "ALL"
    ) as "ALL" | "ACTIVE" | "EXPIRED" | "INACTIVE" | "CANCELED";
    const source = sp.get("source") ?? undefined;
    const planId = sp.get("planId") ?? undefined;

    const result = await listSubscriptions({
      page,
      pageSize,
      search,
      status,
      source,
      planId,
    });

    return adminSuccess(result.items, {
      meta: { pagination: result.pagination },
      headers: ctx.headers,
    });
  } catch (error) {
    return adminError(error, "Failed to retrieve subscriptions.");
  }
}
