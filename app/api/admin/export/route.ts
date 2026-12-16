import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin/auth";
import { ADMIN_SECURITY_HEADERS, adminError } from "@/lib/admin/http";
import { generateAdminExport } from "@/lib/admin/export-service";
import { exportQuerySchema, parseIntParam } from "@/lib/admin/validators";
import { RATE_LIMIT_PRESETS } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAdmin({
      permission: "export:read",
      request: req,
      rateLimit: RATE_LIMIT_PRESETS.ADMIN_EXPORT,
      rateLimitBucket: "admin:export",
    });

    const sp = req.nextUrl.searchParams;
    const parsed = exportQuerySchema.parse({
      resource: sp.get("resource") || "users",
      format: sp.get("format") || "csv",
      limit: parseIntParam(sp.get("limit"), 1000, 1, 5000),
    });

    const exported = await generateAdminExport(
      { id: ctx.admin.id, email: ctx.admin.email, ipAddress: ctx.ipAddress },
      parsed
    );

    return new NextResponse(exported.body, {
      status: 200,
      headers: {
        ...ADMIN_SECURITY_HEADERS,
        ...ctx.headers,
        "Content-Type": exported.contentType,
        "Content-Disposition": `attachment; filename="${exported.filename}"`,
        "X-Export-Row-Count": String(exported.rowCount),
      },
    });
  } catch (error) {
    return adminError(error, "Failed to generate administrative data export.");
  }
}
