import { NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin/auth";
import { adminError, adminSuccess, parseJsonBody } from "@/lib/admin/http";
import { manageUserSubscription } from "@/lib/admin/subscriptions-service";
import { manageSubscriptionSchema } from "@/lib/admin/validators";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAdmin({
      permission: "subscriptions:write",
      request: req,
    });

    const { id } = await context.params;
    const rawBody = await parseJsonBody(req);
    const input = manageSubscriptionSchema.parse(rawBody);

    const result = await manageUserSubscription(
      { id: ctx.admin.id, email: ctx.admin.email, ipAddress: ctx.ipAddress },
      id,
      input
    );

    revalidatePath("/admin");
    revalidatePath("/dashboard");
    revalidatePath("/terminal");
    revalidatePath("/account");
    revalidatePath("/pricing");

    return adminSuccess(result, { headers: ctx.headers });
  } catch (error) {
    return adminError(error, "Failed to update user subscription.");
  }
}
