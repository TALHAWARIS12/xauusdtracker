import type { Metadata } from "next";
import { AdminOverviewClient } from "@/components/admin/AdminOverviewClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Overview",
};

export default function AdminPage() {
  return <AdminOverviewClient />;
}
