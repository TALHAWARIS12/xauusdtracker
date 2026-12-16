"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  CreditCard,
  DollarSign,
  Eye,
  FileText,
  Gift,
  Globe,
  HeartPulse,
  RefreshCw,
  UserPlus,
  Users,
} from "lucide-react";
import {
  adminFetch,
  formatDateTime,
  formatUsd,
} from "@/components/admin/admin-api";
import {
  ErrorBanner,
  SparkBarChart,
  StatusBadge,
  TableSkeleton,
} from "@/components/admin/AdminPrimitives";

interface OverviewData {
  generatedAt: string;
  users: {
    total: number;
    active: number;
    suspended: number;
    admins: number;
    newLast24h: number;
    newLast7d: number;
    newLast30d: number;
  };
  subscriptions: {
    activeTotal: number;
    paidActive: number;
    manualVipActive: number;
    referralActive: number;
    expiredOverdue: number;
    inactive: number;
    canceled: number;
    byPlan: Array<{ planId: string; planName: string; activeCount: number }>;
  };
  revenue: {
    estimatedMrrUsd: number;
    totalCompletedUsd: number;
    totalCompletedCount: number;
    last30dUsd: number;
    last30dCount: number;
    last24hUsd: number;
    last24hCount: number;
    pendingUsd: number;
    pendingCount: number;
    pendingManualPaybillCount: number;
    failedCount: number;
    refundedUsd: number;
    refundedCount: number;
    sandboxExcludedCount: number;
    sandboxExcludedUsd: number;
  };
  traffic: {
    totalPageviews: number;
    pageviewsLast24h: number;
    uniqueVisitorsTotal: number;
    uniqueVisitorsLast24h: number;
    visitorToAccountConversionPercent: number;
  };
  onboarding: {
    completed: number;
    dismissed: number;
    totalRecorded: number;
    completionRatePercent: number;
  };
  referrals: {
    totalRecords: number;
    owedCommissionUsd: number;
    paidOutCommissionUsd: number;
  };
}

interface AnalyticsTrends {
  windowDays: number;
  trends: {
    dailySignups: Array<{ day: string; count: number }>;
    dailyRevenue: Array<{
      day: string;
      revenueUsd: number;
      paymentsCount: number;
    }>;
    dailyVisits: Array<{
      day: string;
      pageviews: number;
      uniqueVisitors: number;
    }>;
  };
}

interface HealthSummary {
  overallStatus: "NOMINAL" | "DEGRADED" | "DOWN";
  database: { status: string; latencyMs: number };
  marketFeed: {
    status: string;
    source: string | null;
    spotPrice: number | null;
    latencyMs: number;
  };
  alerts: Array<{
    severity: "INFO" | "WARNING" | "CRITICAL";
    code: string;
    message: string;
  }>;
}

interface AuditItem {
  id: string;
  adminEmail: string;
  targetEmail: string | null;
  action: string;
  reason: string;
  entityType: string | null;
  createdAt: string;
}

export function AdminOverviewClient() {
  const [windowDays, setWindowDays] = useState<number>(14);
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsTrends | null>(null);
  const [health, setHealth] = useState<HealthSummary | null>(null);
  const [recentAudits, setRecentAudits] = useState<AuditItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(
    async (days: number, isManualRefresh = false) => {
      if (isManualRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const [ovRes, anRes, hlRes, audRes] = await Promise.all([
          adminFetch<OverviewData>("/api/admin/overview"),
          adminFetch<AnalyticsTrends>(`/api/admin/analytics?days=${days}`),
          adminFetch<HealthSummary>("/api/admin/health"),
          adminFetch<AuditItem[]>("/api/admin/audit-logs?page=1&pageSize=8"),
        ]);
        setOverview(ovRes.data);
        setAnalytics(anRes.data);
        setHealth(hlRes.data);
        setRecentAudits(audRes.data);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(
          err instanceof Error
            ? err.message
            : "Failed to load dashboard telemetry."
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    []
  );

  useEffect(() => {
    loadDashboard(windowDays);
  }, [loadDashboard, windowDays]);

  return (
    <div className="space-y-6">
      {/* Page Header & Time-Range Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-white">
            Administrative Overview
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Live database KPIs, verified revenue, operational alerts, and recent activity.
            {overview?.generatedAt && (
              <span className="ml-2 font-mono text-[11px] text-slate-500">
                Updated {formatDateTime(overview.generatedAt)}
              </span>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex items-center rounded-xl border border-white/10 bg-ink-900 p-1 text-xs">
            {[7, 14, 30, 90].map((days) => (
              <button
                key={days}
                type="button"
                onClick={() => setWindowDays(days)}
                className={`rounded-lg px-2.5 py-1 font-semibold transition cursor-pointer ${
                  windowDays === days
                    ? "bg-gold-400 text-ink-950"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                {days}d
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={refreshing || loading}
            onClick={() => loadDashboard(windowDays, true)}
            className="btn-secondary px-3 py-2 text-xs cursor-pointer"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
            />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <ErrorBanner
          message={error}
          onRetry={() => loadDashboard(windowDays, true)}
        />
      )}

      {/* System Alerts Banner */}
      {health && health.alerts.length > 0 && (
        <div className="rounded-2xl border border-gold-400/30 bg-gold-500/[0.06] p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-gold-300 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4" />
              Operational Notifications ({health.alerts.length})
            </span>
            <Link
              href="/admin/health"
              className="text-xs font-semibold text-gold-200 hover:text-white inline-flex items-center gap-1"
            >
              Diagnostics <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {health.alerts.map((alert) => {
              const targetHref =
                alert.code === "PENDING_MANUAL_PAYMENTS"
                  ? "/admin/payments"
                  : alert.code === "OVERDUE_ACTIVE_SUBSCRIPTIONS"
                  ? "/admin/subscriptions"
                  : "/admin/health";
              return (
                <Link
                  key={alert.code}
                  href={targetHref}
                  className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-ink-950/70 px-3.5 py-2.5 text-xs hover:border-gold-400/40 transition"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <StatusBadge value={alert.severity} />
                    <span className="text-slate-200 truncate">{alert.message}</span>
                  </div>
                  <ArrowRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                </Link>
              );
            })}
          </div>
        </div>
      )}

      {/* Primary KPI Grid */}
      {loading && !overview ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="card p-4 space-y-2.5">
              <div className="skeleton h-3 w-24" />
              <div className="skeleton h-8 w-28" />
              <div className="skeleton h-3 w-40" />
            </div>
          ))}
        </div>
      ) : overview ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {/* KPI 1: Registered Users */}
          <Link
            href="/admin/users"
            className="card p-4 hover:border-gold-400/35 transition space-y-1.5"
          >
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Registered Users</span>
              <Users className="h-4 w-4 text-gold-300" />
            </div>
            <div className="font-display text-2xl font-bold text-white tabular-nums">
              {overview.users.total.toLocaleString()}
            </div>
            <div className="flex items-center gap-2 text-[11px] text-bull-300 font-medium">
              <UserPlus className="h-3.5 w-3.5" />
              <span>
                +{overview.users.newLast24h} 24h · +{overview.users.newLast7d} 7d ·{" "}
                {overview.users.suspended} suspended
              </span>
            </div>
          </Link>

          {/* KPI 2: Active Clearances */}
          <Link
            href="/admin/subscriptions"
            className="card p-4 hover:border-gold-400/35 transition space-y-1.5"
          >
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Active Clearances</span>
              <CheckCircle2 className="h-4 w-4 text-bull-400" />
            </div>
            <div className="font-display text-2xl font-bold text-bull-300 tabular-nums">
              {overview.subscriptions.activeTotal.toLocaleString()}
            </div>
            <div className="text-[11px] text-slate-400">
              {overview.subscriptions.paidActive} Paid ·{" "}
              {overview.subscriptions.manualVipActive} VIP ·{" "}
              <span
                className={
                  overview.subscriptions.expiredOverdue > 0
                    ? "text-gold-300 font-semibold"
                    : ""
                }
              >
                {overview.subscriptions.expiredOverdue} Overdue
              </span>
            </div>
          </Link>

          {/* KPI 3: Plan-Normalized MRR */}
          <Link
            href="/admin/analytics"
            className="card p-4 hover:border-gold-400/35 transition space-y-1.5"
          >
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Plan-Normalized MRR</span>
              <DollarSign className="h-4 w-4 text-gold-300" />
            </div>
            <div className="font-display text-2xl font-bold text-gold-300 tabular-nums">
              {formatUsd(overview.revenue.estimatedMrrUsd)}
            </div>
            <div className="text-[11px] text-slate-400">
              30d rev: <strong className="text-white">{formatUsd(overview.revenue.last30dUsd)}</strong>{" "}
              ({overview.revenue.last30dCount} tx)
            </div>
          </Link>

          {/* KPI 4: Verified Revenue & Pending Queue */}
          <Link
            href="/admin/payments"
            className="card p-4 hover:border-gold-400/35 transition space-y-1.5"
          >
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Verified Lifetime Revenue</span>
              <CreditCard className="h-4 w-4 text-gold-300" />
            </div>
            <div className="font-display text-2xl font-bold text-white tabular-nums">
              {formatUsd(overview.revenue.totalCompletedUsd)}
            </div>
            <div className="text-[11px] text-slate-400">
              {overview.revenue.totalCompletedCount} paid ·{" "}
              <span className="text-gold-300 font-semibold">
                {overview.revenue.pendingManualPaybillCount} Paybill pending
              </span>
            </div>
          </Link>

          {/* KPI 5: Traffic & Unique Visitors */}
          <Link
            href="/admin/analytics"
            className="card p-4 hover:border-gold-400/35 transition space-y-1.5"
          >
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Unique Visitors</span>
              <Globe className="h-4 w-4 text-gold-300" />
            </div>
            <div className="font-display text-2xl font-bold text-white tabular-nums">
              {overview.traffic.uniqueVisitorsTotal.toLocaleString()}
            </div>
            <div className="text-[11px] text-slate-400">
              {overview.traffic.uniqueVisitorsLast24h.toLocaleString()} today ·{" "}
              <strong className="text-gold-300">
                {overview.traffic.visitorToAccountConversionPercent}%
              </strong>{" "}
              conv.
            </div>
          </Link>

          {/* KPI 6: Total Pageviews */}
          <Link
            href="/admin/analytics"
            className="card p-4 hover:border-gold-400/35 transition space-y-1.5"
          >
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Site Pageviews</span>
              <Eye className="h-4 w-4 text-gold-300" />
            </div>
            <div className="font-display text-2xl font-bold text-white tabular-nums">
              {overview.traffic.totalPageviews.toLocaleString()}
            </div>
            <div className="text-[11px] text-slate-400">
              +{overview.traffic.pageviewsLast24h.toLocaleString()} in last 24h ·{" "}
              Onboarding {overview.onboarding.completionRatePercent}% done
            </div>
          </Link>

          {/* KPI 7: Referral Payouts */}
          <Link
            href="/admin/referrals"
            className="card p-4 hover:border-gold-400/35 transition space-y-1.5"
          >
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Referral Commissions Owed</span>
              <Gift className="h-4 w-4 text-gold-300" />
            </div>
            <div className="font-display text-2xl font-bold text-white tabular-nums">
              {formatUsd(overview.referrals.owedCommissionUsd)}
            </div>
            <div className="text-[11px] text-slate-400">
              Paid out: {formatUsd(overview.referrals.paidOutCommissionUsd)} ·{" "}
              {overview.referrals.totalRecords} total
            </div>
          </Link>

          {/* KPI 8: Live System Health */}
          <Link
            href="/admin/health"
            className="card p-4 hover:border-gold-400/35 transition space-y-1.5"
          >
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>System &amp; Market Feed</span>
              <HeartPulse className="h-4 w-4 text-bull-400" />
            </div>
            <div className="flex items-center gap-2 pt-0.5">
              {health ? (
                <StatusBadge value={health.overallStatus} />
              ) : (
                <StatusBadge value="DEGRADED" label="CHECKING" />
              )}
              <span className="font-mono text-sm font-bold text-white tabular-nums">
                {health?.marketFeed.spotPrice
                  ? `XAU ${formatUsd(health.marketFeed.spotPrice)}`
                  : "Feed Check"}
              </span>
            </div>
            <div className="text-[11px] text-slate-400 truncate">
              DB {health?.database.latencyMs ?? 0}ms ·{" "}
              {health?.marketFeed.source || "No upstream source"}
            </div>
          </Link>
        </div>
      ) : null}

      {/* Live DB Trend Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <SparkBarChart
          title={`Verified Daily Revenue (${windowDays}d)`}
          subtitle="Completed payments excluding sandbox test records"
          data={(analytics?.trends.dailyRevenue ?? []).map((d) => ({
            label: d.day,
            value: d.revenueUsd,
            secondary: `${d.paymentsCount} tx`,
          }))}
          valueFormatter={(v) => formatUsd(v)}
          barClass="from-gold-500 to-gold-300"
        />
        <SparkBarChart
          title={`Daily Account Registrations (${windowDays}d)`}
          subtitle="New user records created in PostgreSQL"
          data={(analytics?.trends.dailySignups ?? []).map((d) => ({
            label: d.day,
            value: d.count,
          }))}
          barClass="from-bull-500 to-bull-300"
        />
      </div>

      {/* Bottom Grid: Active Plans Breakdown + Recent Admin Audit Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Subscription Plan Distribution */}
        <div className="card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Activity className="h-4 w-4 text-gold-300" />
              Active Subscriptions by Plan
            </h2>
            <Link
              href="/admin/plans"
              className="text-xs font-medium text-gold-300 hover:text-gold-200"
            >
              Manage Plans
            </Link>
          </div>

          {!overview ? (
            <TableSkeleton rows={4} cols={2} />
          ) : overview.subscriptions.byPlan.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">
              No active subscriptions currently assigned to plans.
            </p>
          ) : (
            <div className="space-y-3">
              {overview.subscriptions.byPlan.map((p) => {
                const pct =
                  overview.subscriptions.activeTotal > 0
                    ? Math.round(
                        (p.activeCount / overview.subscriptions.activeTotal) *
                          100
                      )
                    : 0;
                return (
                  <div key={p.planId} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-200 font-medium truncate">
                        {p.planName}
                      </span>
                      <span className="font-mono text-gold-300 font-semibold tabular-nums">
                        {p.activeCount} ({pct}%)
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-ink-950 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-gold-400 to-bull-400"
                        style={{ width: `${Math.max(4, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}

              <div className="pt-3 border-t border-white/[0.06] grid grid-cols-3 gap-2 text-center text-[11px]">
                <div className="rounded-lg bg-ink-950/70 p-2">
                  <div className="font-mono font-bold text-white">
                    {overview.subscriptions.inactive.toLocaleString()}
                  </div>
                  <div className="text-slate-500">Inactive</div>
                </div>
                <div className="rounded-lg bg-ink-950/70 p-2">
                  <div className="font-mono font-bold text-gold-300">
                    {overview.subscriptions.expiredOverdue.toLocaleString()}
                  </div>
                  <div className="text-slate-500">Overdue</div>
                </div>
                <div className="rounded-lg bg-ink-950/70 p-2">
                  <div className="font-mono font-bold text-bear-300">
                    {overview.subscriptions.canceled.toLocaleString()}
                  </div>
                  <div className="text-slate-500">Canceled</div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Recent Administrative Activity */}
        <div className="card lg:col-span-2 overflow-hidden flex flex-col">
          <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-4">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <FileText className="h-4 w-4 text-gold-300" />
              Recent Administrative Activity
            </h2>
            <Link
              href="/admin/audit-logs"
              className="text-xs font-medium text-gold-300 hover:text-gold-200 inline-flex items-center gap-1"
            >
              Full Audit Trail <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {loading && recentAudits.length === 0 ? (
            <TableSkeleton rows={5} cols={4} />
          ) : recentAudits.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              No administrative actions recorded yet.
            </div>
          ) : (
            <div className="divide-y divide-white/[0.04]">
              {recentAudits.map((event) => (
                <div
                  key={event.id}
                  className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-white/[0.02] transition"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <StatusBadge value={event.action} />
                      <span className="text-xs font-medium text-white truncate">
                        {event.adminEmail}
                      </span>
                      {event.targetEmail && (
                        <span className="text-xs text-slate-400 truncate">
                          → {event.targetEmail}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-400 truncate">
                      {event.reason}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 text-[11px] font-mono text-slate-500 shrink-0">
                    <Clock className="h-3 w-3" />
                    {formatDateTime(event.createdAt)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
