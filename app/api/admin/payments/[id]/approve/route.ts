import { NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin/auth";
import { adminError, adminSuccess, parseJsonBody } from "@/lib/admin/http";
import { approveManualPaymentService } from "@/lib/admin/payments-service";
import { approvePaymentSchema } from "@/lib/admin/validators";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAdmin({ permission: "payments:write", request: req });
    const { id } = await context.params;

    let body: unknown = {};
    try {
      body = await parseJsonBody(req);
    } catch {
      body = {};
    }
    const input = approvePaymentSchema.parse(body);

    const result = await approveManualPaymentService(
      { id: ctx.admin.id, email: ctx.admin.email, ipAddress: ctx.ipAddress },
      id,
      input
    );

    revalidatePath("/admin");
    revalidatePath("/dashboard");
    revalidatePath("/terminal");
    revalidatePath("/account");
    revalidatePath("/pricing");
    revalidatePath("/checkout");
    revalidatePath("/payment/status");

    return adminSuccess(result, { headers: ctx.headers });
  } catch (error) {
    return adminError(error, "Failed to approve manual payment.");
  }
}
