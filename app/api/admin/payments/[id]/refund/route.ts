import { NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin/auth";
import { adminError, adminSuccess, parseJsonBody } from "@/lib/admin/http";
import { refundPaymentService } from "@/lib/admin/payments-service";
import { refundPaymentSchema } from "@/lib/admin/validators";
import { RATE_LIMIT_PRESETS } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAdmin({
      permission: "payments:write",
      request: req,
      rateLimit: RATE_LIMIT_PRESETS.ADMIN_SENSITIVE,
      rateLimitBucket: "admin:payments:refund",
    });

    const { id } = await context.params;
    const rawBody = await parseJsonBody(req);
    const input = refundPaymentSchema.parse(rawBody);

    const result = await refundPaymentService(
      { id: ctx.admin.id, email: ctx.admin.email, ipAddress: ctx.ipAddress },
      id,
      input
    );

    revalidatePath("/admin");
    revalidatePath("/dashboard");
    revalidatePath("/account");
    revalidatePath("/payment/status");

    return adminSuccess(result, { headers: ctx.headers });
  } catch (error) {
    return adminError(error, "Failed to process payment refund.");
  }
}
