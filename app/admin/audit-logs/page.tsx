import type { Metadata } from "next";
import { AdminAuditLogsClient } from "@/components/admin/AdminAuditLogsClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Audit Trail",
};

export default function AdminAuditLogsPage() {
  return <AdminAuditLogsClient />;
}
