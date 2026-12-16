import type { Metadata } from "next";
import { AdminUsersClient } from "@/components/admin/AdminUsersClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Users & Access",
};

export default function AdminUsersPage() {
  return <AdminUsersClient />;
}
