import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin/auth";
import { adminError, adminSuccess, parseJsonBody } from "@/lib/admin/http";
import { directApprovePaymentByEmailService } from "@/lib/admin/payments-service";
import { directApprovePaymentSchema } from "@/lib/admin/validators";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireAdmin({ permission: "payments:write", request: req });
    const rawBody = await parseJsonBody(req);
    const input = directApprovePaymentSchema.parse(rawBody);

    const result = await directApprovePaymentByEmailService(
      { id: ctx.admin.id, email: ctx.admin.email, ipAddress: ctx.ipAddress },
      input
    );

    return adminSuccess(result, { status: 201, headers: ctx.headers });
  } catch (error) {
    return adminError(error, "Failed to directly approve customer payment.");
  }
}
