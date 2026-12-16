import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin/auth";
import { adminError, adminSuccess } from "@/lib/admin/http";
import { listReferrals } from "@/lib/admin/referrals-service";
import { parseIntParam } from "@/lib/admin/validators";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAdmin({ permission: "referrals:read", request: req });
    const sp = req.nextUrl.searchParams;

    const page = parseIntParam(sp.get("page"), 1, 1, 10_000);
    const pageSize = parseIntParam(sp.get("pageSize"), 25, 1, 100);
    const search = sp.get("search") ?? undefined;
    const statusRaw = (sp.get("status") || "ALL").toUpperCase();
    const status = (
      ["ALL", "PENDING", "GRANTED", "PAID_OUT"].includes(statusRaw)
        ? statusRaw
        : "ALL"
    ) as "ALL" | "PENDING" | "GRANTED" | "PAID_OUT";

    const result = await listReferrals({
      page,
      pageSize,
      status,
      search,
    });

    return adminSuccess(result.items, {
      meta: {
        pagination: result.pagination,
        summary: result.summary,
      },
      headers: ctx.headers,
    });
  } catch (error) {
    return adminError(error, "Failed to retrieve referral ledger.");
  }
}
