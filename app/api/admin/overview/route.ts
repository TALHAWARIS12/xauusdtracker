import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin/auth";
import { adminError, adminSuccess } from "@/lib/admin/http";
import { getAdminOverviewMetrics } from "@/lib/admin/metrics";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAdmin({ permission: "dashboard:read", request: req });
    const overview = await getAdminOverviewMetrics();
    return adminSuccess(overview, { headers: ctx.headers });
  } catch (error) {
    return adminError(error, "Failed to load administrative overview metrics.");
  }
}
