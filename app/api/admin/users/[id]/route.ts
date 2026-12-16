import { NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin/auth";
import { adminError, adminSuccess, parseJsonBody } from "@/lib/admin/http";
import {
  deleteUserSafely,
  getUserDetail,
  updateUserAccount,
} from "@/lib/admin/users-service";
import { deleteUserSchema, updateUserSchema } from "@/lib/admin/validators";
import { RATE_LIMIT_PRESETS } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAdmin({ permission: "users:read", request: req });
    const { id } = await context.params;
    const detail = await getUserDetail(id);
    return adminSuccess(detail, { headers: ctx.headers });
  } catch (error) {
    return adminError(error, "Failed to load user details.");
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAdmin({
      permission: "users:write",
      request: req,
      rateLimit: RATE_LIMIT_PRESETS.ADMIN_SENSITIVE,
      rateLimitBucket: "admin:users:update",
    });

    const rawBody = await parseJsonBody(req);
    const input = updateUserSchema.parse(rawBody);

    if (input.role !== undefined) {
      const { hasAdminPermission, AdminAuthError } = await import("@/lib/admin/auth");
      if (!hasAdminPermission(ctx.admin.role, "users:role")) {
        throw new AdminAuthError(
          "Forbidden: Missing required permission 'users:role'.",
          403,
          "INSUFFICIENT_PERMISSION"
        );
      }
    }

    const { id } = await context.params;
    const result = await updateUserAccount(
      { id: ctx.admin.id, email: ctx.admin.email, ipAddress: ctx.ipAddress },
      id,
      input
    );

    revalidatePath("/admin");
    revalidatePath("/account");
    revalidatePath("/dashboard");

    return adminSuccess(result, { headers: ctx.headers });
  } catch (error) {
    return adminError(error, "Failed to update user account.");
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAdmin({
      permission: "users:delete",
      request: req,
      rateLimit: RATE_LIMIT_PRESETS.ADMIN_SENSITIVE,
      rateLimitBucket: "admin:users:delete",
    });

    const { id } = await context.params;
    let reason: string | undefined;
    try {
      const raw = await req.json();
      const parsed = deleteUserSchema.safeParse(raw);
      if (parsed.success) reason = parsed.data.reason;
    } catch {
      // Optional DELETE body
    }

    const result = await deleteUserSafely(
      { id: ctx.admin.id, email: ctx.admin.email, ipAddress: ctx.ipAddress },
      id,
      reason
    );

    revalidatePath("/admin");
    return adminSuccess(result, { headers: ctx.headers });
  } catch (error) {
    return adminError(error, "Failed to delete user account.");
  }
}
