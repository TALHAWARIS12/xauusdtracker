import type { Metadata } from "next";
import { AdminPaymentsClient } from "@/components/admin/AdminPaymentsClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Payments & Paybill",
};

export default function AdminPaymentsPage() {
  return <AdminPaymentsClient />;
}
