import type { Metadata } from "next";
import { AdminSettingsClient } from "@/components/admin/AdminSettingsClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "System Settings",
};

export default function AdminSettingsPage() {
  return <AdminSettingsClient />;
}
