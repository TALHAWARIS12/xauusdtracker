import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin/auth";
import { adminError, adminSuccess } from "@/lib/admin/http";
import { getAdminAnalytics } from "@/lib/admin/metrics";
import { parseIntParam } from "@/lib/admin/validators";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAdmin({ permission: "analytics:read", request: req });
    const days = parseIntParam(req.nextUrl.searchParams.get("days"), 14, 1, 90);
    const analytics = await getAdminAnalytics(days);
    return adminSuccess(analytics, { headers: ctx.headers });
  } catch (error) {
    return adminError(error, "Failed to load administrative analytics.");
  }
}
