import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin/auth";
import { adminError, adminSuccess } from "@/lib/admin/http";
import { getPaymentDetail } from "@/lib/admin/payments-service";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAdmin({ permission: "payments:read", request: req });
    const { id } = await context.params;
    const detail = await getPaymentDetail(id);
    return adminSuccess(detail, { headers: ctx.headers });
  } catch (error) {
    return adminError(error, "Failed to retrieve payment details.");
  }
}
