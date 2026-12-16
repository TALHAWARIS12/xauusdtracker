import type { Metadata } from "next";
import { AdminSetupsClient } from "@/components/admin/AdminSetupsClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Setups & Community Wall",
};

export default function AdminSetupsPage() {
  return <AdminSetupsClient />;
}
