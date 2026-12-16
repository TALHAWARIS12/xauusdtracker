"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Database,
  HeartPulse,
  KeyRound,
  RefreshCw,
  XCircle,
} from "lucide-react";
import {
  adminFetch,
  formatDateTime,
  formatUsd,
} from "@/components/admin/admin-api";
import {
  ErrorBanner,
  StatusBadge,
  TableSkeleton,
} from "@/components/admin/AdminPrimitives";

interface HealthResponse {
  overallStatus: "NOMINAL" | "DEGRADED" | "DOWN";
  checkedAt: string;
  database: {
    status: "NOMINAL" | "DEGRADED" | "DOWN";
    latencyMs: number;
  };
  marketFeed: {
    status: "NOMINAL" | "DEGRADED" | "DOWN";
    source: string | null;
    spotPrice: number | null;
    latencyMs: number;
    checkedAt: string;
  };
  integrations: {
    authSecretConfigured: boolean;
    nowpayments: {
      apiKeyConfigured: boolean;
      ipnSecretConfigured: boolean;
    };
    intasend: {
      publishableKeyConfigured: boolean;
      secretKeyConfigured: boolean;
      challengeConfigured: boolean;
    };
    paystack: {
      secretKeyConfigured: boolean;
      publicKeyConfigured: boolean;
    };
    paybillManual: {
      enabled: boolean;
    };
  };
  operationalCounters: {
    overdueActiveSubscriptions: number;
    pendingManualPayments: number;
    failedPaymentsLast24h: number;
    activeTradeSetups: number;
    suspendedUsers: number;
  };
  alerts: Array<{
    severity: "INFO" | "WARNING" | "CRITICAL";
    code: string;
    message: string;
  }>;
}

function ConfigStatusRow({
  label,
  configured,
}: {
  label: string;
  configured: boolean;
}) {
  return (
    <div className="flex items-center justify-between py-2 text-xs">
      <span className="text-slate-300">{label}</span>
      {configured ? (
        <span className="inline-flex items-center gap-1 text-bull-300 font-semibold">
          <CheckCircle2 className="h-3.5 w-3.5" /> Configured
        </span>
      ) : (
        <span className="inline-flex items-center gap-1 text-bear-300 font-semibold">
          <XCircle className="h-3.5 w-3.5" /> Not Set
        </span>
      )}
    </div>
  );
}

export function AdminHealthClient() {
  const [data, setData] = useState<HealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const runDiagnostics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminFetch<HealthResponse>(
        "/api/admin/health?probeFeed=true"
      );
      setData(res.data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to run system health diagnostics."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    runDiagnostics();
  }, [runDiagnostics]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-white">
            System Health &amp; Integration Diagnostics
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Live database ping latency, upstream gold spot feed probe, payment gateway configuration audit, and operational alerts.
            {data?.checkedAt && (
              <span className="ml-2 font-mono text-[11px] text-slate-500">
                Checked {formatDateTime(data.checkedAt)}
              </span>
            )}
          </p>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={runDiagnostics}
          className="btn-primary px-4 py-2 text-xs cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Re-Run Live Probe
        </button>
      </div>

      {error && <ErrorBanner message={error} onRetry={runDiagnostics} />}

      {loading && !data ? (
        <div className="card">
          <TableSkeleton rows={5} cols={3} />
        </div>
      ) : data ? (
        <>
          {/* Core Status Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="card p-5 space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Overall Platform Status</span>
                <HeartPulse className="h-4 w-4 text-gold-300" />
              </div>
              <div className="pt-1">
                <StatusBadge value={data.overallStatus} />
              </div>
              <p className="text-[11px] text-slate-400">
                {data.alerts.length === 0
                  ? "All subsystems healthy with zero active alerts."
                  : `${data.alerts.length} operational alert(s) require review.`}
              </p>
            </div>

            <div className="card p-5 space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>PostgreSQL Database</span>
                <Database className="h-4 w-4 text-bull-400" />
              </div>
              <div className="flex items-center gap-2.5 pt-1">
                <StatusBadge value={data.database.status} />
                <span className="font-mono text-lg font-bold text-white tabular-nums">
                  {data.database.latencyMs}ms
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Live `SELECT 1` connection latency against Neon PostgreSQL.
              </p>
            </div>

            <div className="card p-5 space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>XAU/USD Upstream Market Feed</span>
                <Activity className="h-4 w-4 text-gold-300" />
              </div>
              <div className="flex items-center gap-2.5 pt-1">
                <StatusBadge value={data.marketFeed.status} />
                <span className="font-mono text-lg font-bold text-gold-300 tabular-nums">
                  {data.marketFeed.spotPrice
                    ? formatUsd(data.marketFeed.spotPrice)
                    : "Offline"}
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                {data.marketFeed.source || "All feeds unreachable"} ·{" "}
                {data.marketFeed.latencyMs}ms
              </p>
            </div>
          </div>

          {/* Operational Counters */}
          <div className="card p-5 space-y-4">
            <h2 className="text-sm font-semibold text-white">
              Live Operational Counters
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <Link
                href="/admin/payments"
                className="rounded-xl border border-white/[0.06] bg-ink-950/60 p-3 hover:border-gold-400/40 transition"
              >
                <div className="text-[10px] uppercase text-slate-400">
                  Pending Paybill
                </div>
                <div className="font-mono text-xl font-bold text-gold-300 mt-1">
                  {data.operationalCounters.pendingManualPayments}
                </div>
              </Link>
              <Link
                href="/admin/subscriptions"
                className="rounded-xl border border-white/[0.06] bg-ink-950/60 p-3 hover:border-gold-400/40 transition"
              >
                <div className="text-[10px] uppercase text-slate-400">
                  Overdue Subs
                </div>
                <div className="font-mono text-xl font-bold text-gold-300 mt-1">
                  {data.operationalCounters.overdueActiveSubscriptions}
                </div>
              </Link>
              <Link
                href="/admin/payments"
                className="rounded-xl border border-white/[0.06] bg-ink-950/60 p-3 hover:border-gold-400/40 transition"
              >
                <div className="text-[10px] uppercase text-slate-400">
                  Failed Pay (24h)
                </div>
                <div className="font-mono text-xl font-bold text-white mt-1">
                  {data.operationalCounters.failedPaymentsLast24h}
                </div>
              </Link>
              <Link
                href="/admin/setups"
                className="rounded-xl border border-white/[0.06] bg-ink-950/60 p-3 hover:border-gold-400/40 transition"
              >
                <div className="text-[10px] uppercase text-slate-400">
                  Active Setups
                </div>
                <div className="font-mono text-xl font-bold text-bull-300 mt-1">
                  {data.operationalCounters.activeTradeSetups}
                </div>
              </Link>
              <Link
                href="/admin/users"
                className="rounded-xl border border-white/[0.06] bg-ink-950/60 p-3 hover:border-gold-400/40 transition"
              >
                <div className="text-[10px] uppercase text-slate-400">
                  Suspended Users
                </div>
                <div className="font-mono text-xl font-bold text-bear-300 mt-1">
                  {data.operationalCounters.suspendedUsers}
                </div>
              </Link>
            </div>
          </div>

          {/* Alerts + Integration Audit */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Active Alerts */}
            <div className="card p-5 space-y-3">
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-gold-300" />
                Operational Alerts ({data.alerts.length})
              </h2>
              {data.alerts.length === 0 ? (
                <div className="rounded-xl border border-bull-400/25 bg-bull-500/10 p-4 text-xs text-bull-200 flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>No active warnings or critical alerts detected.</span>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {data.alerts.map((alert) => {
                    const href =
                      alert.code === "PENDING_MANUAL_PAYMENTS"
                        ? "/admin/payments"
                        : alert.code === "OVERDUE_ACTIVE_SUBSCRIPTIONS"
                        ? "/admin/subscriptions"
                        : null;
                    return (
                      <div
                        key={alert.code}
                        className="rounded-xl border border-white/[0.06] bg-ink-950/60 p-3.5 flex items-start justify-between gap-3 text-xs"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <StatusBadge value={alert.severity} />
                            <span className="font-mono text-[11px] text-slate-400">
                              {alert.code}
                            </span>
                          </div>
                          <p className="text-slate-200">{alert.message}</p>
                        </div>
                        {href && (
                          <Link
                            href={href}
                            className="inline-flex items-center gap-1 text-gold-300 hover:text-gold-200 font-semibold shrink-0"
                          >
                            Resolve <ArrowRight className="h-3.5 w-3.5" />
                          </Link>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Integration Credentials Audit */}
            <div className="card p-5 space-y-3">
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-gold-300" />
                Payment &amp; Auth Environment Audit
              </h2>
              <p className="text-[11px] text-slate-400">
                Reports server environment variable presence only — secret values are never exposed.
              </p>
              <div className="divide-y divide-white/[0.05]">
                <ConfigStatusRow
                  label="NextAuth AUTH_SECRET / NEXTAUTH_SECRET"
                  configured={data.integrations.authSecretConfigured}
                />
                <ConfigStatusRow
                  label="NOWPayments API Key"
                  configured={data.integrations.nowpayments.apiKeyConfigured}
                />
                <ConfigStatusRow
                  label="NOWPayments IPN HMAC Secret"
                  configured={data.integrations.nowpayments.ipnSecretConfigured}
                />
                <ConfigStatusRow
                  label="IntaSend Publishable Key"
                  configured={data.integrations.intasend.publishableKeyConfigured}
                />
                <ConfigStatusRow
                  label="IntaSend Secret Key"
                  configured={data.integrations.intasend.secretKeyConfigured}
                />
                <ConfigStatusRow
                  label="IntaSend Webhook Challenge"
                  configured={data.integrations.intasend.challengeConfigured}
                />
                <ConfigStatusRow
                  label="Paystack Secret Key"
                  configured={data.integrations.paystack.secretKeyConfigured}
                />
                <ConfigStatusRow
                  label="M-Pesa Paybill Manual Verification"
                  configured={data.integrations.paybillManual.enabled}
                />
              </div>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
