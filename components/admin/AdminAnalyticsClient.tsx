"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Compass,
  CreditCard,
  Globe,
  RefreshCw,
} from "lucide-react";
import {
  adminFetch,
  formatDateTime,
  formatUsd,
} from "@/components/admin/admin-api";
import {
  EmptyState,
  ErrorBanner,
  SparkBarChart,
  StatusBadge,
  TableSkeleton,
} from "@/components/admin/AdminPrimitives";

interface AnalyticsResponse {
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
  topPages: Array<{ path: string; hits: number }>;
  recentVisits: Array<{
    id: string;
    path: string;
    referrer: string | null;
    createdAt: string;
  }>;
  geo: {
    verifiedGeoCount: number;
    inferredGeoCount: number;
    topCountry: {
      code: string;
      name: string;
      flag: string;
      region: string;
      accountCount: number;
      percentage: number;
      activeProCount: number;
    } | null;
    regionSummary: Array<{ region: string; count: number; percentage: number }>;
    breakdown: Array<{
      code: string;
      name: string;
      flag: string;
      region: string;
      accountCount: number;
      percentage: number;
      activeProCount: number;
    }>;
  };
  paymentsByProvider: Array<{
    provider: string;
    status: string;
    count: number;
    totalUsd: number;
  }>;
}

export function AdminAnalyticsClient() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAnalytics = useCallback(async (windowDays: number) => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminFetch<AnalyticsResponse>(
        `/api/admin/analytics?days=${windowDays}`
      );
      setData(res.data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load analytics data."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAnalytics(days);
  }, [days, loadAnalytics]);

  const totalHits =
    data?.topPages.reduce((sum, p) => sum + p.hits, 0) ?? 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-white">
            Traffic, Revenue &amp; Geographic Analytics
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            SQL-aggregated time series, payment gateway breakdown, top pages, and member origin attribution.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex items-center rounded-xl border border-white/10 bg-ink-900 p-1 text-xs">
            {[7, 14, 30, 60, 90].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                className={`rounded-lg px-2.5 py-1 font-semibold transition cursor-pointer ${
                  days === d
                    ? "bg-gold-400 text-ink-950"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                {d}d
              </button>
            ))}
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => loadAnalytics(days)}
            className="btn-secondary px-3 py-2 text-xs cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => loadAnalytics(days)} />}

      {/* 3 Time-Series Charts */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <SparkBarChart
          title={`Daily Verified Revenue (${days}d)`}
          subtitle="Excludes STRIPE_SANDBOX test transactions"
          data={(data?.trends.dailyRevenue ?? []).map((r) => ({
            label: r.day,
            value: r.revenueUsd,
            secondary: `${r.paymentsCount} paid`,
          }))}
          valueFormatter={(v) => formatUsd(v)}
          barClass="from-gold-500 to-gold-300"
        />
        <SparkBarChart
          title={`Daily User Signups (${days}d)`}
          subtitle="Registered accounts per day"
          data={(data?.trends.dailySignups ?? []).map((r) => ({
            label: r.day,
            value: r.count,
          }))}
          barClass="from-bull-500 to-bull-300"
        />
        <SparkBarChart
          title={`Daily Pageviews (${days}d)`}
          subtitle="SiteVisit stream with unique visitor hover"
          data={(data?.trends.dailyVisits ?? []).map((r) => ({
            label: r.day,
            value: r.pageviews,
            secondary: `${r.uniqueVisitors.toLocaleString()} unique`,
          }))}
          barClass="from-sky-500 to-sky-300"
        />
      </div>

      {/* Payment Gateway Performance Table */}
      <div className="card overflow-hidden">
        <div className="border-b border-white/[0.06] px-5 py-4 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <CreditCard className="h-4 w-4 text-gold-300" />
            Payments Breakdown by Gateway &amp; Status
          </h2>
        </div>

        {loading && !data ? (
          <TableSkeleton rows={5} cols={4} />
        ) : !data || data.paymentsByProvider.length === 0 ? (
          <EmptyState
            title="No payment records"
            description="Payment provider aggregations will appear here once transactions are recorded."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/[0.06] text-slate-400 uppercase text-[10px] tracking-wider">
                  <th className="px-5 py-3">Provider</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Transactions</th>
                  <th className="px-5 py-3 text-right">Volume (USD)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.04]">
                {data.paymentsByProvider.map((row) => (
                  <tr
                    key={`${row.provider}-${row.status}`}
                    className="hover:bg-white/[0.02]"
                  >
                    <td className="px-5 py-3 font-mono font-semibold text-white">
                      {row.provider}
                    </td>
                    <td className="px-5 py-3">
                      <StatusBadge value={row.status} />
                    </td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-200">
                      {row.count.toLocaleString()}
                    </td>
                    <td className="px-5 py-3 text-right font-mono font-bold tabular-nums text-gold-300">
                      {formatUsd(row.totalUsd)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Top Pages + Recent Visitor Stream */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="card p-5 space-y-4">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <Compass className="h-4 w-4 text-gold-300" />
            Top Visited Routes
          </h2>
          {loading && !data ? (
            <TableSkeleton rows={5} cols={2} />
          ) : !data || data.topPages.length === 0 ? (
            <EmptyState
              title="No visit telemetry"
              description="Route hits appear automatically as visitors browse the platform."
            />
          ) : (
            <div className="space-y-3">
              {data.topPages.map((page) => {
                const pct =
                  totalHits > 0 ? Math.round((page.hits / totalHits) * 100) : 0;
                return (
                  <div key={page.path} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono text-white truncate">
                        {page.path}
                      </span>
                      <span className="font-mono text-gold-300 font-semibold tabular-nums">
                        {page.hits.toLocaleString()} ({pct}%)
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-ink-950 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-gold-400 to-gold-200"
                        style={{ width: `${Math.max(4, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="card p-5 space-y-4">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <Activity className="h-4 w-4 text-bull-400" />
            Recent Visitor Stream
          </h2>
          {loading && !data ? (
            <TableSkeleton rows={6} cols={2} />
          ) : !data || data.recentVisits.length === 0 ? (
            <EmptyState
              title="No recent visits"
              description="Incoming page visits will stream here in real time."
            />
          ) : (
            <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {data.recentVisits.map((v) => (
                <div
                  key={v.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.05] bg-ink-950/60 px-3 py-2 text-xs"
                >
                  <div className="min-w-0 flex items-center gap-2">
                    <span className="h-1.5 w-1.5 rounded-full bg-bull-400 shrink-0" />
                    <span className="font-mono text-white truncate">
                      {v.path}
                    </span>
                    {v.referrer && (
                      <span className="text-[10px] text-slate-500 truncate hidden sm:inline">
                        via {v.referrer}
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-[10px] text-slate-400 shrink-0">
                    {formatDateTime(v.createdAt)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Member Geographic Origin Breakdown (with Verified vs Inferred disclosure) */}
      {data && (
        <div className="card p-5 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/[0.06] pb-4">
            <div>
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <Globe className="h-4 w-4 text-gold-300" />
                Registered Accounts by Geographic Origin
              </h2>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {data.geo.verifiedGeoCount.toLocaleString()} accounts verified via registration headers/timezone ·{" "}
                {data.geo.inferredGeoCount.toLocaleString()} inferred via TLD/currency/fallback
              </p>
            </div>
            {data.geo.topCountry && (
              <span className="text-xs font-semibold text-gold-300">
                #1: {data.geo.topCountry.flag} {data.geo.topCountry.name} (
                {data.geo.topCountry.accountCount.toLocaleString()} ·{" "}
                {data.geo.topCountry.percentage}%)
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {data.geo.regionSummary.map((reg) => (
              <div
                key={reg.region}
                className="rounded-xl border border-white/[0.06] bg-ink-950/60 p-3"
              >
                <div className="text-[10px] uppercase tracking-wider text-slate-400 truncate">
                  {reg.region}
                </div>
                <div className="mt-1 font-mono text-lg font-bold text-white tabular-nums">
                  {reg.count.toLocaleString()}{" "}
                  <span className="text-xs text-gold-300">({reg.percentage}%)</span>
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {data.geo.breakdown.slice(0, 12).map((c, idx) => (
              <div
                key={c.code}
                className="rounded-xl border border-white/[0.05] bg-ink-950/50 p-3 space-y-1.5"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-2 font-medium text-white">
                    <span className="font-mono text-[10px] text-slate-500 w-5">
                      #{idx + 1}
                    </span>
                    <span>{c.flag}</span>
                    <span>{c.name}</span>
                  </span>
                  <span className="font-mono text-gold-300 font-semibold tabular-nums">
                    {c.accountCount.toLocaleString()} ({c.percentage}%)
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-ink-900 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-gold-400 to-bull-400"
                    style={{ width: `${Math.max(3, c.percentage)}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[10px] text-slate-400">
                  <span>{c.region}</span>
                  <span className="text-bull-300 font-semibold">
                    {c.activeProCount} Active Pro
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
