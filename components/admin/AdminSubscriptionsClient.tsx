"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CheckCheck,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";
import {
  adminFetch,
  formatDateShort,
  formatUsd,
  PaginationMeta,
} from "@/components/admin/admin-api";
import {
  AdminToastBanner,
  ConfirmModal,
  EmptyState,
  ErrorBanner,
  ExportButtons,
  FeedbackBanner,
  ModalDialog,
  PaginationBar,
  StatusBadge,
  TableSkeleton,
} from "@/components/admin/AdminPrimitives";

interface SubscriptionItem {
  id: string;
  userId: string;
  userEmail: string;
  userStatus: string;
  planId: string | null;
  planName: string | null;
  planPriceUsd: number | null;
  billingInterval: string | null;
  rawStatus: string;
  effectiveStatus: "ACTIVE" | "EXPIRED" | "INACTIVE" | "CANCELED" | "SUSPENDED";
  source: string;
  currentPeriodEnd: string | null;
  updatedAt: string;
  latestPayment: {
    id: string;
    provider: string;
    providerReference: string | null;
    amount: number;
    status: string;
  } | null;
}

interface PlanOption {
  id: string;
  name: string;
  priceUsd: number;
  billingInterval: string;
}

export function AdminSubscriptionsClient() {
  const [items, setItems] = useState<SubscriptionItem[]>([]);
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: 25,
    total: 0,
    totalPages: 1,
  });

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [sourceFilter, setSourceFilter] = useState("ALL");
  const [planFilter, setPlanFilter] = useState("ALL");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<FeedbackBanner | null>(null);

  // Reconcile Overdue Modal
  const [reconcileOpen, setReconcileOpen] = useState(false);
  const [reconciling, setReconciling] = useState(false);

  // Manage Single Subscription Modal
  const [editingSub, setEditingSub] = useState<SubscriptionItem | null>(null);
  const [action, setAction] = useState<
    "EXTEND" | "GRANT" | "SET_EXPIRY" | "CANCEL" | "REVOKE"
  >("EXTEND");
  const [planId, setPlanId] = useState("monthly");
  const [durationDays, setDurationDays] = useState("30");
  const [expiresAt, setExpiresAt] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setPage(1);
      setSearch(searchInput.trim());
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    adminFetch<PlanOption[]>("/api/admin/plans")
      .then((res) => setPlans(res.data))
      .catch(() => null);
  }, []);

  const loadSubscriptions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        status: statusFilter,
        source: sourceFilter,
        planId: planFilter,
      });
      if (search) qs.set("search", search);

      const res = await adminFetch<
        SubscriptionItem[],
        { pagination: PaginationMeta }
      >(`/api/admin/subscriptions?${qs.toString()}`);

      setItems(res.data);
      if (res.meta?.pagination) setPagination(res.meta.pagination);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load subscriptions."
      );
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, statusFilter, sourceFilter, planFilter, search]);

  useEffect(() => {
    loadSubscriptions();
  }, [loadSubscriptions]);

  const handleReconcile = async (auditReason: string) => {
    setReconciling(true);
    setFeedback(null);
    try {
      const res = await adminFetch<{ reconciledCount: number }>(
        "/api/admin/subscriptions/reconcile",
        {
          method: "POST",
          body: auditReason ? { reason: auditReason } : {},
        }
      );
      setReconcileOpen(false);
      setFeedback({
        type: "success",
        text:
          res.data.reconciledCount > 0
            ? `Reconciled ${res.data.reconciledCount} overdue expired subscription(s) to INACTIVE.`
            : "All active subscriptions are already up to date — 0 overdue records found.",
      });
      await loadSubscriptions();
    } catch (err) {
      setFeedback({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Failed to reconcile expired subscriptions.",
      });
      setReconcileOpen(false);
    } finally {
      setReconciling(false);
    }
  };

  const handleSaveSubscription = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSub) return;
    setSaving(true);
    setFeedback(null);
    try {
      const payload: Record<string, unknown> = {
        action,
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      };
      if (action === "GRANT" || action === "EXTEND") {
        payload.planId = planId;
        payload.durationDays = Number.parseInt(durationDays, 10) || 30;
      } else if (action === "SET_EXPIRY") {
        if (!expiresAt) throw new Error("Select a future expiry date.");
        payload.planId = planId;
        payload.expiresAt = new Date(expiresAt).toISOString();
      }

      await adminFetch(
        `/api/admin/users/${encodeURIComponent(editingSub.userId)}/subscription`,
        { method: "POST", body: payload }
      );
      setFeedback({
        type: "success",
        text: `Updated subscription (${action}) for ${editingSub.userEmail}.`,
      });
      setEditingSub(null);
      setReason("");
      await loadSubscriptions();
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to update subscription.",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-white">
            Subscriptions &amp; Access Monitoring
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Monitor active, overdue expired, canceled, and manual VIP clearances with linked payment references.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <ExportButtons resource="subscriptions" onResult={setFeedback} />
          <button
            type="button"
            onClick={() => setReconcileOpen(true)}
            className="btn-primary px-3.5 py-2 text-xs cursor-pointer"
          >
            <CheckCheck className="h-3.5 w-3.5" />
            Reconcile Expired
          </button>
        </div>
      </div>

      <AdminToastBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

      {/* Filters */}
      <div className="card p-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="relative md:col-span-4">
            <Search className="h-4 w-4 text-slate-500 absolute left-3 top-2.5 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search subscriber email or UID..."
              className="w-full rounded-xl border border-white/10 bg-ink-850 pl-9 pr-3 py-2 text-xs text-white placeholder:text-slate-500 outline-none focus:border-gold-400"
            />
          </div>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => {
              setPage(1);
              setStatusFilter(e.target.value);
            }}
            className="md:col-span-3 rounded-xl border border-white/10 bg-ink-850 px-3 py-2 text-xs text-slate-200 outline-none focus:border-gold-400"
          >
            <option value="ALL">All Statuses</option>
            <option value="ACTIVE">Active (Unexpired)</option>
            <option value="EXPIRED">Expired (Past Due / Revoked)</option>
            <option value="INACTIVE">Inactive</option>
            <option value="CANCELED">Canceled</option>
          </select>

          <select
            aria-label="Filter by source"
            value={sourceFilter}
            onChange={(e) => {
              setPage(1);
              setSourceFilter(e.target.value);
            }}
            className="md:col-span-2 rounded-xl border border-white/10 bg-ink-850 px-3 py-2 text-xs text-slate-200 outline-none focus:border-gold-400"
          >
            <option value="ALL">All Sources</option>
            <option value="MANUAL_OVERRIDE">Manual VIP</option>
            <option value="PAYBILL">Paybill</option>
            <option value="NOWPAYMENTS">NOWPayments</option>
            <option value="INTASEND">IntaSend</option>
            <option value="PAYSTACK">Paystack</option>
            <option value="STRIPE">Gateway / Legacy</option>
            <option value="REFERRAL">Referral</option>
          </select>

          <div className="md:col-span-3 flex items-center gap-1.5">
            <select
              aria-label="Filter by plan"
              value={planFilter}
              onChange={(e) => {
                setPage(1);
                setPlanFilter(e.target.value);
              }}
              className="flex-1 rounded-xl border border-white/10 bg-ink-850 px-2.5 py-2 text-xs text-slate-200 outline-none focus:border-gold-400"
            >
              <option value="ALL">All Plans</option>
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={loadSubscriptions}
              disabled={loading}
              aria-label="Refresh subscriptions"
              className="rounded-xl border border-white/10 bg-ink-850 p-2 text-slate-300 hover:text-white cursor-pointer"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadSubscriptions} />}

      {/* Table */}
      <div className="card overflow-hidden">
        {loading && items.length === 0 ? (
          <TableSkeleton rows={8} cols={6} />
        ) : items.length === 0 ? (
          <EmptyState
            title="No matching subscriptions"
            description="Try changing the status, source, or plan filter."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/[0.06] text-slate-400 uppercase text-[10px] tracking-wider bg-ink-950/40">
                    <th className="px-4 py-3">Subscriber</th>
                    <th className="px-4 py-3">Plan</th>
                    <th className="px-4 py-3">Effective Status</th>
                    <th className="px-4 py-3">Source</th>
                    <th className="px-4 py-3">Period Expiry</th>
                    <th className="px-4 py-3">Latest Payment Ref</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {items.map((sub) => (
                    <tr key={sub.id} className="hover:bg-white/[0.02]">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-white">
                          {sub.userEmail}
                        </div>
                        {sub.userStatus !== "ACTIVE" && (
                          <StatusBadge value={sub.userStatus} />
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-200">
                        <div>{sub.planName || "Unassigned"}</div>
                        {sub.planPriceUsd !== null && (
                          <div className="text-[10px] font-mono text-slate-500">
                            {formatUsd(sub.planPriceUsd)}/{sub.billingInterval}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge value={sub.effectiveStatus} />
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge value={sub.source} />
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-300 whitespace-nowrap">
                        {formatDateShort(sub.currentPeriodEnd)}
                      </td>
                      <td className="px-4 py-3">
                        {sub.latestPayment ? (
                          <div className="space-y-0.5">
                            <div className="font-mono text-[11px] text-white truncate max-w-[180px]">
                              {sub.latestPayment.providerReference ||
                                sub.latestPayment.id.slice(0, 12)}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              {sub.latestPayment.provider} ·{" "}
                              {formatUsd(sub.latestPayment.amount)} (
                              {sub.latestPayment.status})
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-500">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingSub(sub);
                            setAction(
                              sub.effectiveStatus === "ACTIVE"
                                ? "EXTEND"
                                : "GRANT"
                            );
                            setPlanId(sub.planId || "monthly");
                            setDurationDays("30");
                            setReason("");
                          }}
                          className="rounded-lg border border-gold-400/30 bg-gold-400/10 px-2.5 py-1 text-[10px] font-bold text-gold-200 hover:bg-gold-400/20 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <ShieldCheck className="h-3 w-3" />
                          Manage
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <PaginationBar
              pagination={pagination}
              loading={loading}
              onPageChange={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
            />
          </>
        )}
      </div>

      {/* Reconcile Expired Confirmation */}
      <ConfirmModal
        open={reconcileOpen}
        title="Reconcile Overdue Expired Subscriptions"
        description="This batch action transitions all subscriptions currently marked ACTIVE whose currentPeriodEnd timestamp is in the past to INACTIVE (preserving their expiry dates for audit history)."
        confirmLabel="Reconcile Now"
        variant="primary"
        submitting={reconciling}
        onConfirm={handleReconcile}
        onCancel={() => setReconcileOpen(false)}
      />

      {/* Manage Subscription Modal */}
      <ModalDialog
        open={Boolean(editingSub)}
        title="Update Subscription Access"
        subtitle={editingSub?.userEmail}
        onClose={() => !saving && setEditingSub(null)}
      >
        <form onSubmit={handleSaveSubscription} className="space-y-4 text-xs">
          <div>
            <label className="label">Action</label>
            <select
              value={action}
              onChange={(e) => setAction(e.target.value as any)}
              className="input text-xs py-2"
            >
              <option value="EXTEND">Extend / Add Days</option>
              <option value="GRANT">Grant Manual VIP</option>
              <option value="SET_EXPIRY">Set Specific Expiry Date</option>
              <option value="CANCEL">Mark Canceled</option>
              <option value="REVOKE">Revoke Immediately</option>
            </select>
          </div>
          {(action === "GRANT" ||
            action === "EXTEND" ||
            action === "SET_EXPIRY") && (
            <div>
              <label className="label">Plan</label>
              <select
                value={planId}
                onChange={(e) => setPlanId(e.target.value)}
                className="input text-xs py-2"
              >
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({formatUsd(p.priceUsd)}/{p.billingInterval})
                  </option>
                ))}
              </select>
            </div>
          )}
          {(action === "GRANT" || action === "EXTEND") && (
            <div>
              <label className="label">Duration (Days)</label>
              <input
                type="number"
                min={1}
                max={3650}
                required
                value={durationDays}
                onChange={(e) => setDurationDays(e.target.value)}
                className="input text-xs py-2 font-mono"
              />
            </div>
          )}
          {action === "SET_EXPIRY" && (
            <div>
              <label className="label">Expiry Date &amp; Time *</label>
              <input
                type="datetime-local"
                required
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className="input text-xs py-2 font-mono"
              />
            </div>
          )}
          <div>
            <label className="label">Audit Reason</label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Reason for subscription modification..."
              className="input text-xs py-2"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-white/[0.06]">
            <button
              type="button"
              onClick={() => setEditingSub(null)}
              disabled={saving}
              className="btn-secondary px-4 py-2 text-xs cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="btn-primary px-4 py-2 text-xs cursor-pointer"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Save Changes
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
