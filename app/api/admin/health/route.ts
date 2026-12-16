import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin/auth";
import { adminError, adminSuccess } from "@/lib/admin/http";
import { getSystemHealthStatus } from "@/lib/admin/health";
import { parseBooleanParam } from "@/lib/admin/validators";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAdmin({ permission: "system:health", request: req });
    const probeFeed = parseBooleanParam(req.nextUrl.searchParams.get("probeFeed"));
    const health = await getSystemHealthStatus({
      probeUpstreamFeed: probeFeed !== false,
    });
    return adminSuccess(health, { headers: ctx.headers });
  } catch (error) {
    return adminError(error, "Failed to retrieve system health diagnostics.");
  }
}
