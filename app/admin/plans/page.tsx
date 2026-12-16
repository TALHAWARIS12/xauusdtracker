import type { Metadata } from "next";
import { AdminPlansClient } from "@/components/admin/AdminPlansClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Plans & Pricing",
};

export default function AdminPlansPage() {
  return <AdminPlansClient />;
}
