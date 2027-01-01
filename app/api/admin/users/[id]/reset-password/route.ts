import { NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin/auth";
import { adminError, adminSuccess, parseJsonBody } from "@/lib/admin/http";
import { resetUserPasswordByAdmin } from "@/lib/admin/users-service";
import { resetPasswordSchema } from "@/lib/admin/validators";
import { RATE_LIMIT_PRESETS } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAdmin({
      permission: "users:write",
      request: req,
      rateLimit: RATE_LIMIT_PRESETS.ADMIN_SENSITIVE,
      rateLimitBucket: "admin:users:reset-password",
    });

    const { id } = await context.params;
    let body: unknown = {};
    try {
      body = await parseJsonBody(req);
    } catch {
      body = {};
    }
    const input = resetPasswordSchema.parse(body);

    const result = await resetUserPasswordByAdmin(
      { id: ctx.admin.id, email: ctx.admin.email, ipAddress: ctx.ipAddress },
      id,
      {
        customPassword: input.customPassword || undefined,
        reason: input.reason,
      }
    );

    revalidatePath("/admin");
    return adminSuccess(result, { headers: ctx.headers });
  } catch (error) {
    return adminError(error, "Failed to reset operator password.");
  }
}
