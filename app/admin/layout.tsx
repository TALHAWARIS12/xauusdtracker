import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { NOINDEX_ROBOTS } from "@/lib/seo";
import { AdminAuthError, requireAdmin } from "@/lib/admin/auth";
import { prisma } from "@/lib/prisma";
import { AdminShell } from "@/components/admin/AdminShell";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: {
    default: "Admin Console",
    template: "%s | Admin Console",
  },
  description: "XAUUSD Tracker administrative back-office portal.",
  robots: NOINDEX_ROBOTS,
};

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  let ctx;
  try {
    ctx = await requireAdmin({
      permission: "dashboard:read",
      rateLimit: false,
    });
  } catch (err) {
    if (err instanceof AdminAuthError) {
      if (err.code === "ACCOUNT_SUSPENDED") {
        redirect("/login?error=suspended");
      }
      if (err.status === 401) {
        redirect("/login?callbackUrl=/admin");
      }
    }
    redirect("/dashboard");
  }

  const now = new Date();
  const [pendingManualPayments, overdueSubscriptions, suspendedUsers] =
    await Promise.all([
      prisma.payment.count({
        where: { status: "PENDING", provider: { in: ["PAYBILL", "MANUAL"] } },
      }),
      prisma.subscription.count({
        where: { status: "ACTIVE", currentPeriodEnd: { lte: now } },
      }),
      prisma.user.count({
        where: { status: "SUSPENDED" },
      }),
    ]);

  return (
    <AdminShell
      adminEmail={ctx.admin.email}
      adminId={ctx.admin.id}
      badges={{
        pendingManualPayments,
        overdueSubscriptions,
        suspendedUsers,
      }}
    >
      {children}
    </AdminShell>
  );
}
