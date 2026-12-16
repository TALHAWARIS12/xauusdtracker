import { NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin/auth";
import { adminError, adminSuccess, parseJsonBody } from "@/lib/admin/http";
import { updateReferralStatus } from "@/lib/admin/referrals-service";
import { updateReferralSchema } from "@/lib/admin/validators";

export const dynamic = "force-dynamic";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAdmin({ permission: "referrals:write", request: req });
    const { id } = await context.params;
    const rawBody = await parseJsonBody(req);
    const input = updateReferralSchema.parse(rawBody);

    const result = await updateReferralStatus(
      { id: ctx.admin.id, email: ctx.admin.email, ipAddress: ctx.ipAddress },
      id,
      input
    );

    revalidatePath("/admin");
    revalidatePath("/account");

    return adminSuccess(result, { headers: ctx.headers });
  } catch (error) {
    return adminError(error, "Failed to update referral payout status.");
  }
}
