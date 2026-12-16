import { NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin/auth";
import { adminError, adminSuccess, parseJsonBody } from "@/lib/admin/http";
import {
  listSystemSettings,
  updateSystemSettings,
} from "@/lib/admin/settings";
import { updateSettingsSchema } from "@/lib/admin/validators";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAdmin({ permission: "settings:read", request: req });
    const category = req.nextUrl.searchParams.get("category") ?? undefined;
    const settings = await listSystemSettings(category);
    return adminSuccess(settings, { headers: ctx.headers });
  } catch (error) {
    return adminError(error, "Failed to load system settings.");
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const ctx = await requireAdmin({ permission: "settings:write", request: req });
    const rawBody = await parseJsonBody(req);
    const input = updateSettingsSchema.parse(rawBody);

    const updated = await updateSystemSettings({
      adminUserId: ctx.admin.id,
      actorEmail: ctx.admin.email,
      ipAddress: ctx.ipAddress,
      settings: input.settings,
      reason: input.reason,
    });

    revalidatePath("/admin");
    revalidatePath("/pricing");
    revalidatePath("/checkout");

    return adminSuccess(updated, { headers: ctx.headers });
  } catch (error) {
    return adminError(error, "Failed to update system settings.");
  }
}
