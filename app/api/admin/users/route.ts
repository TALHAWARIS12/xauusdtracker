import { NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin/auth";
import { adminError, adminSuccess, parseJsonBody } from "@/lib/admin/http";
import { createUserByAdmin, listUsers } from "@/lib/admin/users-service";
import { createUserSchema, parseIntParam } from "@/lib/admin/validators";
import { RATE_LIMIT_PRESETS } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAdmin({ permission: "users:read", request: req });
    const sp = req.nextUrl.searchParams;

    const page = parseIntParam(sp.get("page"), 1, 1, 10_000);
    const pageSize = parseIntParam(sp.get("pageSize"), 25, 1, 100);
    const search = sp.get("search") ?? undefined;
    const roleRaw = (sp.get("role") || "ALL").toUpperCase();
    const role = (["ALL", "USER", "ADMIN"].includes(roleRaw) ? roleRaw : "ALL") as
      | "ALL"
      | "USER"
      | "ADMIN";
    const statusRaw = (sp.get("status") || "ALL").toUpperCase();
    const accountStatus = (
      ["ALL", "ACTIVE", "SUSPENDED"].includes(statusRaw) ? statusRaw : "ALL"
    ) as "ALL" | "ACTIVE" | "SUSPENDED";
    const subRaw = (sp.get("subscription") || "ALL").toUpperCase();
    const subscriptionFilter = (
      ["ALL", "ACTIVE", "EXPIRED", "INACTIVE", "CANCELED", "MANUAL"].includes(
        subRaw
      )
        ? subRaw
        : "ALL"
    ) as "ALL" | "ACTIVE" | "EXPIRED" | "INACTIVE" | "CANCELED" | "MANUAL";
    const sortByRaw = sp.get("sortBy") || "createdAt";
    const sortBy = (
      ["createdAt", "email", "lastLoginAt"].includes(sortByRaw)
        ? sortByRaw
        : "createdAt"
    ) as "createdAt" | "email" | "lastLoginAt";
    const sortDir = sp.get("sortDir") === "asc" ? "asc" : "desc";

    const result = await listUsers({
      page,
      pageSize,
      search,
      role,
      accountStatus,
      subscriptionFilter,
      sortBy,
      sortDir,
    });

    return adminSuccess(result.items, {
      meta: { pagination: result.pagination },
      headers: ctx.headers,
    });
  } catch (error) {
    return adminError(error, "Failed to retrieve user directory.");
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireAdmin({
      permission: "users:write",
      request: req,
      rateLimit: RATE_LIMIT_PRESETS.ADMIN_SENSITIVE,
      rateLimitBucket: "admin:users:create",
    });

    const rawBody = await parseJsonBody(req);
    const input = createUserSchema.parse(rawBody);

    const created = await createUserByAdmin(
      { id: ctx.admin.id, email: ctx.admin.email, ipAddress: ctx.ipAddress },
      input
    );

    revalidatePath("/admin");
    return adminSuccess(created, { status: 201, headers: ctx.headers });
  } catch (error) {
    return adminError(error, "Failed to create user account.");
  }
}
