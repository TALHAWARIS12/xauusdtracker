import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { ONBOARDING_VERSION } from "@/lib/onboarding/state";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Body for saving the tour outcome. The user is ALWAYS taken from the
 * server-side session; any userId in the body is ignored (strict schema strips it).
 */
const saveSchema = z.object({
  status: z.enum(["COMPLETED", "DISMISSED"]),
  dismissMethod: z.enum(["SKIP", "CLOSE"]).optional(),
  lastStep: z.number().int().min(0).max(100),
  version: z.number().int().min(1).max(1000).optional(),
});

async function requireUserId(): Promise<string | null> {
  try {
    const session = await auth();
    return session?.user?.id ?? null;
  } catch {
    return null;
  }
}

/**
 * GET /api/onboarding
 * Returns the authenticated user's onboarding record (or null if none).
 */
export async function GET() {
  const userId = await requireUserId();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE });
  }

  try {
    const record = await prisma.userOnboarding.findUnique({
      where: { userId },
      select: { status: true, version: true, lastStep: true, updatedAt: true },
    });

    return NextResponse.json(
      {
        currentVersion: ONBOARDING_VERSION,
        state: record
          ? {
              status: record.status,
              version: record.version,
              lastStep: record.lastStep,
              updatedAt: record.updatedAt.toISOString(),
            }
          : null,
      },
      { headers: NO_STORE }
    );
  } catch (error) {
    console.error("[onboarding] Failed to read onboarding state:", error);
    return NextResponse.json(
      { error: "Onboarding state temporarily unavailable" },
      { status: 503, headers: NO_STORE }
    );
  }
}

/**
 * POST /api/onboarding
 * Idempotently stores the authenticated user's tour outcome (completed / dismissed).
 */
export async function POST(req: Request) {
  const userId = await requireUserId();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400, headers: NO_STORE });
  }

  const parsed = saveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid onboarding payload" }, { status: 400, headers: NO_STORE });
  }

  const { status, lastStep } = parsed.data;
  const version = Math.min(parsed.data.version ?? ONBOARDING_VERSION, ONBOARDING_VERSION);
  const now = new Date();
  const fields = {
    status,
    lastStep,
    version,
    dismissMethod: status === "DISMISSED" ? parsed.data.dismissMethod ?? "CLOSE" : null,
    ...(status === "COMPLETED" ? { completedAt: now } : { dismissedAt: now }),
  };

  try {
    // userId is the primary key -> a single row per user, never duplicated.
    const saved = await prisma.userOnboarding.upsert({
      where: { userId },
      create: { userId, ...fields },
      update: fields,
      select: { status: true, version: true, lastStep: true, updatedAt: true },
    });

    return NextResponse.json(
      {
        ok: true,
        state: {
          status: saved.status,
          version: saved.version,
          lastStep: saved.lastStep,
          updatedAt: saved.updatedAt.toISOString(),
        },
      },
      { headers: NO_STORE }
    );
  } catch (error) {
    console.error("[onboarding] Failed to save onboarding state:", error);
    return NextResponse.json(
      { error: "Onboarding state temporarily unavailable" },
      { status: 503, headers: NO_STORE }
    );
  }
}
