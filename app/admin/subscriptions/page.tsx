import type { Metadata } from "next";
import { AdminSubscriptionsClient } from "@/components/admin/AdminSubscriptionsClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Subscriptions",
};

export default function AdminSubscriptionsPage() {
  return <AdminSubscriptionsClient />;
}
