import { NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin/auth";
import { adminError, adminSuccess, parseJsonBody } from "@/lib/admin/http";
import {
  deleteTradeSetupByAdmin,
  updateTradeSetupByAdmin,
} from "@/lib/admin/setups-service";
import {
  optionalReasonSchema,
  updateTradeSetupSchema,
} from "@/lib/admin/validators";

export const dynamic = "force-dynamic";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAdmin({ permission: "setups:write", request: req });
    const { id } = await context.params;
    const rawBody = await parseJsonBody(req);
    const input = updateTradeSetupSchema.parse(rawBody);

    const updated = await updateTradeSetupByAdmin(
      { id: ctx.admin.id, email: ctx.admin.email, ipAddress: ctx.ipAddress },
      id,
      input
    );

    revalidatePath("/admin");
    revalidatePath("/dashboard");

    return adminSuccess(updated, { headers: ctx.headers });
  } catch (error) {
    return adminError(error, "Failed to update trade setup.");
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAdmin({ permission: "setups:write", request: req });
    const { id } = await context.params;

    let reason: string | undefined;
    try {
      const body = await req.json();
      const parsed = optionalReasonSchema.safeParse(body?.reason);
      if (parsed.success) reason = parsed.data;
    } catch {
      // Optional DELETE body
    }

    const result = await deleteTradeSetupByAdmin(
      { id: ctx.admin.id, email: ctx.admin.email, ipAddress: ctx.ipAddress },
      id,
      reason
    );

    revalidatePath("/admin");
    revalidatePath("/dashboard");
    revalidatePath("/");

    return adminSuccess(result, { headers: ctx.headers });
  } catch (error) {
    return adminError(error, "Failed to delete trade setup.");
  }
}
