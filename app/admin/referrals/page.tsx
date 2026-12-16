import type { Metadata } from "next";
import { AdminReferralsClient } from "@/components/admin/AdminReferralsClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Referrals & Payouts",
};

export default function AdminReferralsPage() {
  return <AdminReferralsClient />;
}
