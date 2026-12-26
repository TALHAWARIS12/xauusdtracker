import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;

/**
 * Permanently deletes the signed-in user's account (required by Google Play).
 * Body: { password: string }  - the password is re-checked so a stolen session cannot do it.
 *
 * Related rows (subscription, payments, referral earnings, onboarding) are removed by the
 * database through ON DELETE CASCADE. Admin accounts must be removed by another admin.
 */
export async function POST(req: Request) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ ok: false, error: "Please sign in first." }, { status: 401, headers: NO_STORE });
  }

  const body = await req.json().catch(() => ({}));
  const password = typeof body?.password === "string" ? body.password : "";
  if (!password) {
    return NextResponse.json({ ok: false, error: "Password is required." }, { status: 400, headers: NO_STORE });
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, passwordHash: true },
  });
  if (!user) {
    return NextResponse.json({ ok: false, error: "Account not found." }, { status: 404, headers: NO_STORE });
  }
  if (user.role === "ADMIN") {
    return NextResponse.json(
      { ok: false, error: "Administrator accounts cannot be deleted here. Contact support." },
      { status: 403, headers: NO_STORE }
    );
  }

  const passwordOk = await bcrypt.compare(password, user.passwordHash);
  if (!passwordOk) {
    return NextResponse.json({ ok: false, error: "Incorrect password." }, { status: 403, headers: NO_STORE });
  }

  await prisma.user.delete({ where: { id: user.id } });

  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
