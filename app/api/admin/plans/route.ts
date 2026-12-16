import { NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin/auth";
import { adminError, adminSuccess, parseJsonBody } from "@/lib/admin/http";
import { createPlan, listPlans } from "@/lib/admin/plans-service";
import { createPlanSchema } from "@/lib/admin/validators";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAdmin({ permission: "plans:read", request: req });
    const plans = await listPlans();
    return adminSuccess(plans, { headers: ctx.headers });
  } catch (error) {
    return adminError(error, "Failed to retrieve subscription plans.");
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireAdmin({ permission: "plans:write", request: req });
    const rawBody = await parseJsonBody(req);
    const input = createPlanSchema.parse(rawBody);

    const created = await createPlan(
      { id: ctx.admin.id, email: ctx.admin.email, ipAddress: ctx.ipAddress },
      input
    );

    revalidatePath("/admin");
    revalidatePath("/pricing");
    revalidatePath("/checkout");

    return adminSuccess(created, { status: 201, headers: ctx.headers });
  } catch (error) {
    return adminError(error, "Failed to create subscription plan.");
  }
}
