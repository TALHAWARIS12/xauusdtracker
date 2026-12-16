import type { Metadata } from "next";
import { AdminHealthClient } from "@/components/admin/AdminHealthClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "System Health",
};

export default function AdminHealthPage() {
  return <AdminHealthClient />;
}
