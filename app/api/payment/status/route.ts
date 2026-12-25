import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { verifyIntaSendPayment } from "@/lib/intasend";
import { activateSuccessfulPayment } from "@/lib/payment-activation";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
  Pragma: "no-cache",
} as const;

function maskEmailHint(email?: string | null): string | null {
  if (!email || !email.includes("@")) return null;
  const [local, domain] = email.split("@");
  if (!local || !domain) return null;
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const orderId =
      searchParams.get("order_id") ||
      searchParams.get("orderId") ||
      searchParams.get("checkout_id") ||
      searchParams.get("checkoutId") ||
      searchParams.get("api_ref") ||
      searchParams.get("tracking_id") ||
      searchParams.get("id");

    const invoiceId =
      searchParams.get("invoice_id") ||
      searchParams.get("invoiceId");

    if (!orderId && !invoiceId) {
      return NextResponse.json(
        { error: "Query parameter 'order_id' is required." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const searchConditions: any[] = [];
    if (orderId) {
      searchConditions.push({ id: String(orderId) });
      searchConditions.push({ providerReference: String(orderId) });
    }
    if (invoiceId) {
      searchConditions.push({ providerReference: String(invoiceId) });
    }

    let transaction = await prisma.payment.findFirst({
      where: {
        OR: searchConditions,
      },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            subscription: {
              select: {
                status: true,
                currentPeriodEnd: true,
              },
            },
          },
        },
      },
    });

    if (!transaction) {
      return NextResponse.json(
        { found: false, error: "Transaction not found." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    // Active verification on return redirect for IntaSend
    if (transaction.status === "PENDING" && transaction.provider === "INTASEND") {
      const targetInvoice = invoiceId || transaction.providerReference;
      if (targetInvoice) {
        try {
          const verified = await verifyIntaSendPayment({
            invoice_id: String(targetInvoice),
            checkout_id: transaction.providerReference || undefined,
          });

          if (verified?.state === "COMPLETE") {
            await activateSuccessfulPayment(transaction.id, String(targetInvoice));
            const updated = await prisma.payment.findUnique({
              where: { id: transaction.id },
              include: {
                user: {
                  select: {
                    id: true,
                    email: true,
                    subscription: {
                      select: {
                        status: true,
                        currentPeriodEnd: true,
                      },
                    },
                  },
                },
              },
            });
            if (updated) {
              transaction = updated;
            }
          }
        } catch (pollErr) {
          console.warn("IntaSend active polling lookup check warning:", pollErr);
        }
      }
    }

    const sub = transaction.user?.subscription;
    const now = new Date();
    const isSubExpired = Boolean(
      sub?.currentPeriodEnd && sub.currentPeriodEnd.getTime() <= now.getTime()
    );

    if (sub?.status === "ACTIVE" && isSubExpired && typeof prisma.subscription?.updateMany === "function") {
      await prisma.subscription
        .updateMany({
          where: {
            userId: transaction.user.id,
            status: "ACTIVE",
            currentPeriodEnd: { lte: now },
          },
          data: { status: "INACTIVE" },
        })
        .catch(() => null);
    }

    const isSubscribed =
      sub?.status === "ACTIVE" &&
      !isSubExpired;

    // Check whether the current browser session is signed into the exact account that paid
    let session: { user?: { id?: string; email?: string | null } } | null = null;
    try {
      session = await auth();
    } catch {}

    const payerUserId = transaction.userId || transaction.user?.id || null;
    const sessionUserId = session?.user?.id ?? null;
    const sessionEmail = session?.user?.email ?? null;
    const sessionAuthenticated = Boolean(sessionUserId);
    const sessionMatchesPayer = Boolean(
      sessionUserId && payerUserId && sessionUserId === payerUserId
    );

    const createdAtStr = transaction.createdAt
      ? typeof transaction.createdAt.toISOString === "function"
        ? transaction.createdAt.toISOString()
        : String(transaction.createdAt)
      : new Date().toISOString();

    const confirmedAtStr = transaction.confirmedAt
      ? typeof transaction.confirmedAt.toISOString === "function"
        ? transaction.confirmedAt.toISOString()
        : String(transaction.confirmedAt)
      : null;

    return NextResponse.json(
      {
        found: true,
        orderId: transaction.id,
        status: transaction.status,
        provider: transaction.provider,
        amount: transaction.amount,
        currency: transaction.currency,
        confirmedAt: confirmedAtStr,
        createdAt: createdAtStr,
        isSubscribed: Boolean(isSubscribed),
        sessionAuthenticated,
        sessionMatchesPayer,
        sessionEmail,
        payerEmailHint: sessionMatchesPayer
          ? transaction.user?.email ?? null
          : maskEmailHint(transaction.user?.email),
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error: any) {
    console.error("Payment status query error:", error);
    return NextResponse.json(
      { error: "Internal error querying payment status." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
