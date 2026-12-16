"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, DollarSign, Gift, RefreshCw, Search, Users } from "lucide-react";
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
  PaginationBar,
  StatusBadge,
  TableSkeleton,
} from "@/components/admin/AdminPrimitives";

interface ReferralItem {
  id: string;
  referrerId: string;
  referrerEmail: string;
  referrerCode: string | null;
  referredUserId: string;
  referredUserEmail: string | null;
  paymentId: string | null;
  commissionUsd: number;
  rewardDays: number;
  status: "PENDING" | "GRANTED" | "PAID_OUT";
  grantedAt: string | null;
  createdAt: string;
}

interface ReferralSummary {
  totalReferrers: number;
  totalConvertedCount: number;
  totalRewardDays: number;
  pendingCommissionUsd: number;
  owedCommissionUsd: number;
  paidOutCommissionUsd: number;
}

export function AdminReferralsClient() {
  const [items, setItems] = useState<ReferralItem[]>([]);
  const [summary, setSummary] = useState<ReferralSummary | null>(null);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: 25,
    total: 0,
    totalPages: 1,
  });

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<FeedbackBanner | null>(null);

  const [pendingUpdate, setPendingUpdate] = useState<{
    item: ReferralItem;
    nextStatus: "PENDING" | "GRANTED" | "PAID_OUT";
  } | null>(null);
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setPage(1);
      setSearch(searchInput.trim());
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const loadReferrals = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: "25",
        status: statusFilter,
      });
      if (search) qs.set("search", search);

      const res = await adminFetch<
        ReferralItem[],
        { pagination: PaginationMeta; summary: ReferralSummary }
      >(`/api/admin/referrals?${qs.toString()}`);

      setItems(res.data);
      if (res.meta?.pagination) setPagination(res.meta.pagination);
      if (res.meta?.summary) setSummary(res.meta.summary);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load referral ledger."
      );
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, search]);

  useEffect(() => {
    loadReferrals();
  }, [loadReferrals]);

  const handleConfirmUpdate = async (reason: string) => {
    if (!pendingUpdate) return;
    setUpdating(true);
    setFeedback(null);
    try {
      await adminFetch(
        `/api/admin/referrals/${encodeURIComponent(pendingUpdate.item.id)}`,
        {
          method: "PATCH",
          body: {
            status: pendingUpdate.nextStatus,
            reason: reason || undefined,
          },
        }
      );
      setFeedback({
        type: "success",
        text: `Updated referral commission for ${pendingUpdate.item.referrerEmail} to ${pendingUpdate.nextStatus}.`,
      });
      setPendingUpdate(null);
      await loadReferrals();
    } catch (err) {
      setFeedback({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Failed to update referral status.",
      });
      setPendingUpdate(null);
    } finally {
      setUpdating(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-white">
            Referral Program &amp; Commission Payouts
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Track partner referrals, verify conversions, and mark owed commissions as paid out with audit logging.
          </p>
        </div>
        <ExportButtons resource="referrals" onResult={setFeedback} />
      </div>

      <AdminToastBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

      {/* Global Referral KPIs */}
      {summary && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="card p-4 space-y-1">
            <div className="text-xs text-slate-400 flex items-center justify-between">
              <span>Active Referrers</span>
              <Users className="h-4 w-4 text-gold-300" />
            </div>
            <div className="font-display text-2xl font-bold text-white tabular-nums">
              {summary.totalReferrers}
            </div>
          </div>
          <div className="card p-4 space-y-1">
            <div className="text-xs text-slate-400 flex items-center justify-between">
              <span>Converted Referrals</span>
              <Gift className="h-4 w-4 text-bull-400" />
            </div>
            <div className="font-display text-2xl font-bold text-bull-300 tabular-nums">
              {summary.totalConvertedCount}
            </div>
            <div className="text-[11px] text-slate-400">
              +{summary.totalRewardDays} bonus days issued
            </div>
          </div>
          <div className="card p-4 space-y-1">
            <div className="text-xs text-slate-400 flex items-center justify-between">
              <span>Commission Owed</span>
              <DollarSign className="h-4 w-4 text-gold-300" />
            </div>
            <div className="font-display text-2xl font-bold text-gold-300 tabular-nums">
              {formatUsd(summary.owedCommissionUsd)}
            </div>
          </div>
          <div className="card p-4 space-y-1">
            <div className="text-xs text-slate-400 flex items-center justify-between">
              <span>Total Paid Out</span>
              <CheckCircle2 className="h-4 w-4 text-bull-400" />
            </div>
            <div className="font-display text-2xl font-bold text-white tabular-nums">
              {formatUsd(summary.paidOutCommissionUsd)}
            </div>
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="card p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-slate-500 absolute left-3 top-2.5 pointer-events-none" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search referrer email, referred user ID, or payment ID..."
            className="w-full rounded-xl border border-white/10 bg-ink-850 pl-9 pr-3 py-2 text-xs text-white placeholder:text-slate-500 outline-none focus:border-gold-400"
          />
        </div>
        <select
          aria-label="Filter by referral status"
          value={statusFilter}
          onChange={(e) => {
            setPage(1);
            setStatusFilter(e.target.value);
          }}
          className="rounded-xl border border-white/10 bg-ink-850 px-3 py-2 text-xs text-slate-200 outline-none focus:border-gold-400"
        >
          <option value="ALL">All Statuses</option>
          <option value="GRANTED">Granted (Owed)</option>
          <option value="PAID_OUT">Paid Out</option>
          <option value="PENDING">Pending</option>
        </select>
        <button
          type="button"
          onClick={loadReferrals}
          disabled={loading}
          className="btn-secondary px-3 py-2 text-xs cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadReferrals} />}

      {/* Table */}
      <div className="card overflow-hidden">
        {loading && items.length === 0 ? (
          <TableSkeleton rows={5} cols={7} />
        ) : items.length === 0 ? (
          <EmptyState
            title="No referral earnings found"
            description="Referral commissions appear automatically when referred users complete a subscription payment."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/[0.06] text-slate-400 uppercase text-[10px] tracking-wider bg-ink-950/40">
                    <th className="px-4 py-3">Referrer</th>
                    <th className="px-4 py-3">Referred Member</th>
                    <th className="px-4 py-3">Commission</th>
                    <th className="px-4 py-3">Reward</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3 text-right">Payout Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {items.map((r) => (
                    <tr key={r.id} className="hover:bg-white/[0.02]">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-white">
                          {r.referrerEmail}
                        </div>
                        {r.referrerCode && (
                          <div className="text-[10px] font-mono text-slate-500">
                            Code: {r.referrerCode}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-300">
                        {r.referredUserEmail || (
                          <span className="font-mono text-[11px] text-slate-400">
                            {r.referredUserId}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono font-bold text-gold-300">
                        {formatUsd(r.commissionUsd)}
                      </td>
                      <td className="px-4 py-3 font-mono text-bull-300">
                        +{r.rewardDays}d
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge value={r.status} />
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-400 whitespace-nowrap">
                        {formatDateShort(r.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {r.status === "GRANTED" ? (
                          <button
                            type="button"
                            onClick={() =>
                              setPendingUpdate({ item: r, nextStatus: "PAID_OUT" })
                            }
                            className="rounded-lg bg-gold-400/15 border border-gold-400/35 px-2.5 py-1 text-[11px] font-bold text-gold-200 hover:bg-gold-400/25 cursor-pointer"
                          >
                            Mark Paid Out
                          </button>
                        ) : r.status === "PENDING" ? (
                          <button
                            type="button"
                            onClick={() =>
                              setPendingUpdate({ item: r, nextStatus: "GRANTED" })
                            }
                            className="rounded-lg bg-bull-400/15 border border-bull-400/35 px-2.5 py-1 text-[11px] font-bold text-bull-300 hover:bg-bull-400/25 cursor-pointer"
                          >
                            Mark Granted
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-500 font-mono">
                            Settled
                          </span>
                        )}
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
            />
          </>
        )}
      </div>

      <ConfirmModal
        open={Boolean(pendingUpdate)}
        title={
          pendingUpdate?.nextStatus === "PAID_OUT"
            ? "Mark Referral Commission Paid Out"
            : "Update Referral Status"
        }
        description={
          pendingUpdate
            ? `Transition ${formatUsd(pendingUpdate.item.commissionUsd)} commission for ${pendingUpdate.item.referrerEmail} from ${pendingUpdate.item.status} to ${pendingUpdate.nextStatus}?`
            : ""
        }
        confirmLabel="Confirm Status Update"
        variant="primary"
        reasonLabel="Payout Reference / Audit Note"
        reasonPlaceholder="e.g., Paid via USDT TRC20 tx hash or M-Pesa ref..."
        submitting={updating}
        onConfirm={handleConfirmUpdate}
        onCancel={() => setPendingUpdate(null)}
      />
    </div>
  );
}
