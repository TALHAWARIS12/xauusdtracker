import { NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin/auth";
import { adminError, adminSuccess, parseJsonBody } from "@/lib/admin/http";
import {
  deletePlanSafely,
  getPlanDetail,
  updatePlan,
} from "@/lib/admin/plans-service";
import { optionalReasonSchema, updatePlanSchema } from "@/lib/admin/validators";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAdmin({ permission: "plans:read", request: req });
    const { id } = await context.params;
    const plan = await getPlanDetail(id);
    return adminSuccess(plan, { headers: ctx.headers });
  } catch (error) {
    return adminError(error, "Failed to retrieve plan details.");
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAdmin({ permission: "plans:write", request: req });
    const { id } = await context.params;
    const rawBody = await parseJsonBody(req);
    const input = updatePlanSchema.parse(rawBody);

    const updated = await updatePlan(
      { id: ctx.admin.id, email: ctx.admin.email, ipAddress: ctx.ipAddress },
      id,
      input
    );

    revalidatePath("/admin");
    revalidatePath("/pricing");
    revalidatePath("/checkout");

    return adminSuccess(updated, { headers: ctx.headers });
  } catch (error) {
    return adminError(error, "Failed to update subscription plan.");
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAdmin({ permission: "plans:write", request: req });
    const { id } = await context.params;

    let reason: string | undefined;
    try {
      const body = await req.json();
      const parsed = optionalReasonSchema.safeParse(body?.reason);
      if (parsed.success) reason = parsed.data;
    } catch {
      // Optional DELETE body
    }

    const result = await deletePlanSafely(
      { id: ctx.admin.id, email: ctx.admin.email, ipAddress: ctx.ipAddress },
      id,
      reason
    );

    revalidatePath("/admin");
    revalidatePath("/pricing");

    return adminSuccess(result, { headers: ctx.headers });
  } catch (error) {
    return adminError(error, "Failed to delete subscription plan.");
  }
}
