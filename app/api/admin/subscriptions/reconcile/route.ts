import { NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin/auth";
import { adminError, adminSuccess } from "@/lib/admin/http";
import { reconcileExpiredSubscriptions } from "@/lib/admin/subscriptions-service";
import { optionalReasonSchema } from "@/lib/admin/validators";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireAdmin({
      permission: "subscriptions:write",
      request: req,
    });

    let reason: string | undefined;
    try {
      const body = await req.json();
      const parsed = optionalReasonSchema.safeParse(body?.reason);
      if (parsed.success) reason = parsed.data;
    } catch {
      // Optional body
    }

    const result = await reconcileExpiredSubscriptions(
      { id: ctx.admin.id, email: ctx.admin.email, ipAddress: ctx.ipAddress },
      reason
    );

    revalidatePath("/admin");
    revalidatePath("/dashboard");
    revalidatePath("/account");

    return adminSuccess(result, { headers: ctx.headers });
  } catch (error) {
    return adminError(error, "Failed to reconcile expired subscriptions.");
  }
}
