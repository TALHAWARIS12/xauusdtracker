"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  Activity,
  BarChart3,
  ChevronRight,
  CreditCard,
  FileText,
  Gift,
  HeartPulse,
  KeyRound,
  LayoutDashboard,
  Layers,
  LogOut,
  Menu,
  Settings,
  Shield,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import { handleSignOut } from "@/actions/auth-actions";

export interface AdminShellProps {
  adminEmail: string;
  adminId: string;
  badges: {
    pendingManualPayments: number;
    overdueSubscriptions: number;
    suspendedUsers: number;
  };
  children: React.ReactNode;
}

interface NavGroup {
  label: string;
  items: Array<{
    href: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
    badgeTone?: "gold" | "red";
    exact?: boolean;
  }>;
}

const ROUTE_TITLES: Record<string, string> = {
  "/admin": "Overview",
  "/admin/users": "Users & Access",
  "/admin/subscriptions": "Subscriptions",
  "/admin/payments": "Payments & Paybill",
  "/admin/plans": "Subscription Plans",
  "/admin/referrals": "Referrals & Payouts",
  "/admin/setups": "Trade Setups & Community",
  "/admin/analytics": "Traffic & Revenue Analytics",
  "/admin/audit-logs": "Audit Trail",
  "/admin/settings": "System Settings",
  "/admin/health": "System Health",
};

export function AdminShell({
  adminEmail,
  adminId,
  badges,
  children,
}: AdminShellProps) {
  const pathname = usePathname();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const navGroups: NavGroup[] = [
    {
      label: "Command",
      items: [
        {
          href: "/admin",
          label: "Overview",
          icon: LayoutDashboard,
          exact: true,
        },
        {
          href: "/admin/analytics",
          label: "Analytics",
          icon: BarChart3,
        },
        {
          href: "/admin/health",
          label: "System Health",
          icon: HeartPulse,
        },
      ],
    },
    {
      label: "Operations",
      items: [
        {
          href: "/admin/users",
          label: "Users & Access",
          icon: Users,
          badge: badges.suspendedUsers > 0 ? badges.suspendedUsers : undefined,
          badgeTone: "red",
        },
        {
          href: "/admin/subscriptions",
          label: "Subscriptions",
          icon: KeyRound,
          badge:
            badges.overdueSubscriptions > 0
              ? badges.overdueSubscriptions
              : undefined,
          badgeTone: "gold",
        },
        {
          href: "/admin/payments",
          label: "Payments & Paybill",
          icon: CreditCard,
          badge:
            badges.pendingManualPayments > 0
              ? badges.pendingManualPayments
              : undefined,
          badgeTone: "gold",
        },
        {
          href: "/admin/plans",
          label: "Plans & Pricing",
          icon: Layers,
        },
        {
          href: "/admin/referrals",
          label: "Referrals",
          icon: Gift,
        },
      ],
    },
    {
      label: "Governance",
      items: [
        {
          href: "/admin/setups",
          label: "Setups & Wall",
          icon: TrendingUp,
        },
        {
          href: "/admin/audit-logs",
          label: "Audit Trail",
          icon: FileText,
        },
        {
          href: "/admin/settings",
          label: "Settings",
          icon: Settings,
        },
      ],
    },
  ];

  const isActive = (href: string, exact?: boolean) =>
    exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);

  const currentTitle = ROUTE_TITLES[pathname] || "Admin Console";

  const sidebarContent = (
    <div className="flex h-full flex-col">
      {/* Brand / Portal Badge */}
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-gold-400/40 bg-gold-400/10 text-gold-300 shadow-gold">
            <Shield className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="font-display text-sm font-bold text-white truncate">
              Admin Console
            </div>
            <div className="text-[10px] font-mono uppercase tracking-wider text-gold-300">
              Root Privileges
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="lg:hidden rounded-lg p-1.5 text-slate-400 hover:bg-white/[0.06] hover:text-white cursor-pointer"
          aria-label="Close sidebar"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Navigation Groups */}
      <nav
        className="flex-1 overflow-y-auto px-3 py-4 space-y-5"
        aria-label="Admin sections"
      >
        {navGroups.map((group) => (
          <div key={group.label} className="space-y-1">
            <div className="px-2.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
              {group.label}
            </div>
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = isActive(item.href, item.exact);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setSidebarOpen(false)}
                  className={`flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-xs font-medium transition ${
                    active
                      ? "bg-gold-400/15 text-gold-200 border border-gold-400/30 shadow-[0_0_15px_rgba(242,185,59,0.12)]"
                      : "text-slate-300 border border-transparent hover:bg-white/[0.04] hover:text-white"
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        active ? "text-gold-300" : "text-slate-400"
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.badge !== undefined && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                        item.badgeTone === "red"
                          ? "bg-bear-500/20 text-bear-300 border border-bear-400/30"
                          : "bg-gold-500/20 text-gold-300 border border-gold-400/30"
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Operator Footer */}
      <div className="border-t border-white/[0.06] p-3 space-y-2.5 bg-ink-950/50">
        <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2">
          <div className="text-[11px] font-semibold text-white truncate" title={adminEmail}>
            {adminEmail}
          </div>
          <div className="text-[10px] font-mono text-slate-500 truncate">
            UID: {adminId.slice(0, 14)}…
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/dashboard"
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 hover:border-gold-400/40 hover:text-gold-200 transition"
          >
            <Activity className="h-3.5 w-3.5" />
            Terminal
          </Link>
          <form action={handleSignOut}>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1 rounded-lg border border-bear-400/25 bg-bear-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-bear-300 hover:bg-bear-500/20 transition cursor-pointer"
              title="Sign out"
            >
              <LogOut className="h-3.5 w-3.5" />
              Exit
            </button>
          </form>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex flex-1 min-h-[calc(100vh-4rem)] bg-ink-950">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 border-r border-white/[0.06] bg-ink-900/70 backdrop-blur-xl sticky top-16 h-[calc(100vh-4rem)]">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex bg-black/70 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSidebarOpen(false);
          }}
        >
          <aside className="w-72 max-w-[85vw] h-full border-r border-white/10 bg-ink-900 shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Admin Context Bar + Breadcrumbs */}
        <div className="sticky top-16 z-30 border-b border-white/[0.06] bg-ink-950/85 backdrop-blur-xl px-4 sm:px-6 lg:px-8 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden rounded-lg border border-white/10 bg-white/[0.04] p-2 text-slate-300 hover:text-white cursor-pointer"
              aria-label="Open admin navigation"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-1.5 text-xs text-slate-400 truncate">
              <Link href="/admin" className="hover:text-gold-300 transition font-medium">
                Admin
              </Link>
              {pathname !== "/admin" && (
                <>
                  <ChevronRight className="h-3.5 w-3.5 text-slate-600 shrink-0" />
                  <span className="text-white font-semibold truncate">
                    {currentTitle}
                  </span>
                </>
              )}
              {pathname === "/admin" && (
                <>
                  <ChevronRight className="h-3.5 w-3.5 text-slate-600 shrink-0" />
                  <span className="text-white font-semibold">Overview</span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {badges.pendingManualPayments > 0 && (
              <Link
                href="/admin/payments"
                className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-gold-400/35 bg-gold-400/10 px-2.5 py-1 text-[11px] font-semibold text-gold-200 hover:bg-gold-400/20 transition"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-gold-300 animate-pulse" />
                {badges.pendingManualPayments} Pending Paybill
              </Link>
            )}
            <Link
              href="/admin/health"
              className="inline-flex items-center gap-1.5 rounded-full border border-bull-400/25 bg-bull-400/10 px-2.5 py-1 text-[11px] font-semibold text-bull-300 hover:bg-bull-400/20 transition"
            >
              <HeartPulse className="h-3 w-3" />
              <span className="hidden sm:inline">Live DB</span>
            </Link>
          </div>
        </div>

        {/* Active Admin Module View */}
        <div className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {children}
        </div>
      </div>
    </div>
  );
}
