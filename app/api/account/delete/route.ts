import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;

/**
 * Permanently deletes the signed-in user's account (required by Google Play & App Store).
 * - Password accounts: Body `{ password: string }` is re-checked so a stolen session cannot delete it.
 * - OAuth-only accounts (Google/Apple without a password): Body `{ confirmEmail: string }` matching
 *   the account email (or `{ confirm: "DELETE" }`) is verified instead of crashing bcrypt.
 *
 * Related rows (accounts, subscription, payments, referral earnings, onboarding) are removed by the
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
  const confirmEmail = typeof body?.confirmEmail === "string" ? body.confirmEmail.trim().toLowerCase() : "";
  const confirmPhrase = typeof body?.confirm === "string" ? body.confirm.trim().toUpperCase() : "";

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, role: true, passwordHash: true },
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

  if (user.passwordHash) {
    if (!password) {
      return NextResponse.json({ ok: false, error: "Password is required." }, { status: 400, headers: NO_STORE });
    }
    const passwordOk = await bcrypt.compare(password, user.passwordHash);
    if (!passwordOk) {
      return NextResponse.json({ ok: false, error: "Incorrect password." }, { status: 403, headers: NO_STORE });
    }
  } else {
    // OAuth-only user (Google / Apple) without a password set
    const emailMatches = confirmEmail.length > 0 && confirmEmail === user.email.toLowerCase();
    const phraseMatches = confirmPhrase === "DELETE";
    if (!emailMatches && !phraseMatches) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "This account uses Google or Apple sign-in and has no password. Confirm deletion by sending your account email in confirmEmail.",
        },
        { status: 400, headers: NO_STORE }
      );
    }
  }

  await prisma.user.delete({ where: { id: user.id } });

  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
