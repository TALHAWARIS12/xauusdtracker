import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { revokeAllExpiredSubscriptions } from "@/lib/subscription";
import { requireAdmin } from "@/lib/admin/auth";

export const dynamic = "force-dynamic";

function timingSafeMatches(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

async function authorizeCronRequest(req: NextRequest): Promise<{
  authorized: boolean;
  actorEmail: string;
  adminUserId?: string | null;
}> {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = req.headers.get("authorization") || "";

  // 1. Standard Vercel Cron Bearer CRON_SECRET authentication
  if (cronSecret && authHeader.startsWith("Bearer ")) {
    const provided = authHeader.slice(7).trim();
    if (provided && timingSafeMatches(provided, cronSecret)) {
      return { authorized: true, actorEmail: "vercel-cron@xauusdtracker.com" };
    }
  }

  // 2. Vercel platform cron header when CRON_SECRET is not configured
  if (!cronSecret && req.headers.get("x-vercel-cron") === "1") {
    return { authorized: true, actorEmail: "vercel-cron@xauusdtracker.com" };
  }

  // 3. Verified active ADMIN operator triggering the sweeper manually
  try {
    const ctx = await requireAdmin({
      permission: "subscriptions:write",
      request: req,
      rateLimit: false,
    });
    return {
      authorized: true,
      actorEmail: ctx.admin.email,
      adminUserId: ctx.admin.id,
    };
  } catch {
    return { authorized: false, actorEmail: "" };
  }
}

async function handleRevokeCron(req: NextRequest) {
  const authResult = await authorizeCronRequest(req);
  if (!authResult.authorized) {
    return NextResponse.json(
      { ok: false, error: "Unauthorized cron trigger." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const result = await revokeAllExpiredSubscriptions({
      actorEmail: authResult.actorEmail,
      adminUserId: authResult.adminUserId ?? null,
    });

    if (result.revokedCount > 0) {
      try {
        revalidatePath("/admin");
        revalidatePath("/dashboard");
        revalidatePath("/account");
      } catch {
        // Non-fatal in non-Next runtime contexts (e.g. unit tests)
      }
    }

    return NextResponse.json(
      {
        ok: true,
        revokedCount: result.revokedCount,
        checkedAt: result.checkedAt,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("[cron/revoke-expired-subscriptions] Sweep failed:", error);
    return NextResponse.json(
      { ok: false, error: "Failed to revoke expired subscriptions." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function GET(req: NextRequest) {
  return handleRevokeCron(req);
}

export async function POST(req: NextRequest) {
  return handleRevokeCron(req);
}
