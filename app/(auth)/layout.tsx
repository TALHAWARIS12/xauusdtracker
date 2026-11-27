import type { Metadata } from "next";
import { NOINDEX_ROBOTS } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Account Access",
  description: "Sign in, create an account, or recover access to your XAUUSD Tracker account.",
  robots: NOINDEX_ROBOTS,
};

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return children;
}
