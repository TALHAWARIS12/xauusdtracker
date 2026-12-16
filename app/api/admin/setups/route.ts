import { NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin/auth";
import { adminError, adminSuccess, parseJsonBody } from "@/lib/admin/http";
import {
  createTradeSetupByAdmin,
  listTradeSetups,
} from "@/lib/admin/setups-service";
import { createTradeSetupSchema, parseIntParam } from "@/lib/admin/validators";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAdmin({ permission: "setups:read", request: req });
    const sp = req.nextUrl.searchParams;

    const page = parseIntParam(sp.get("page"), 1, 1, 10_000);
    const pageSize = parseIntParam(sp.get("pageSize"), 25, 1, 100);
    const search = sp.get("search") ?? undefined;
    const categoryRaw = (sp.get("category") || "ALL").toUpperCase();
    const category = (
      ["ALL", "TRADING_SETUP", "COMMUNITY_WIN"].includes(categoryRaw)
        ? categoryRaw
        : "ALL"
    ) as "ALL" | "TRADING_SETUP" | "COMMUNITY_WIN";
    const statusRaw = (sp.get("status") || "ALL").toUpperCase();
    const status = (
      ["ALL", "ACTIVE", "INVALIDATED", "COMPLETED"].includes(statusRaw)
        ? statusRaw
        : "ALL"
    ) as "ALL" | "ACTIVE" | "INVALIDATED" | "COMPLETED";
    const directionRaw = (sp.get("direction") || "ALL").toUpperCase();
    const direction = (
      ["ALL", "BULLISH", "BEARISH"].includes(directionRaw)
        ? directionRaw
        : "ALL"
    ) as "ALL" | "BULLISH" | "BEARISH";

    const result = await listTradeSetups({
      page,
      pageSize,
      category,
      status,
      direction,
      search,
    });

    return adminSuccess(result.items, {
      meta: { pagination: result.pagination },
      headers: ctx.headers,
    });
  } catch (error) {
    return adminError(error, "Failed to retrieve trade setups.");
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireAdmin({ permission: "setups:write", request: req });
    const rawBody = await parseJsonBody(req);
    const input = createTradeSetupSchema.parse(rawBody);

    const created = await createTradeSetupByAdmin(
      { id: ctx.admin.id, email: ctx.admin.email, ipAddress: ctx.ipAddress },
      input
    );

    revalidatePath("/admin");
    revalidatePath("/dashboard");

    return adminSuccess(created, { status: 201, headers: ctx.headers });
  } catch (error) {
    return adminError(error, "Failed to create trade setup.");
  }
}
