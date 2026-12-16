"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Eye,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Smartphone,
  UserCheck,
  XCircle,
} from "lucide-react";
import {
  adminFetch,
  formatDateTime,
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

interface PaymentItem {
  id: string;
  userId: string;
  userEmail: string;
  provider: string;
  providerReference: string | null;
  amount: number;
  currency: string;
  status: "PENDING" | "COMPLETED" | "FAILED" | "REFUNDED";
  createdAt: string;
  confirmedAt: string | null;
  userSubscriptionStatus: string;
}

interface PaymentDetailResponse {
  id: string;
  userId: string;
  userEmail: string;
  userStatus: string;
  provider: string;
  providerReference: string | null;
  amount: number;
  currency: string;
  status: string;
  createdAt: string;
  confirmedAt: string | null;
  subscription: {
    id: string;
    planName: string | null;
    status: string;
    source: string;
    currentPeriodEnd: string | null;
  } | null;
}

interface PaymentsSummary {
  matchingCount: number;
  matchingAmountUsd: number;
}

export function AdminPaymentsClient() {
  const [pendingQueue, setPendingQueue] = useState<PaymentItem[]>([]);
  const [payments, setPayments] = useState<PaymentItem[]>([]);
  const [summary, setSummary] = useState<PaymentsSummary>({
    matchingCount: 0,
    matchingAmountUsd: 0,
  });
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: 25,
    total: 0,
    totalPages: 1,
  });

  // Ledger filters
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [providerFilter, setProviderFilter] = useState("ALL");
  const [excludeSandbox, setExcludeSandbox] = useState(true);
  const [sortBy, setSortBy] = useState<"createdAt" | "amount">("createdAt");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<FeedbackBanner | null>(null);

  // Direct email approval form
  const [directEmail, setDirectEmail] = useState("");
  const [directPlanId, setDirectPlanId] = useState("monthly");
  const [directRef, setDirectRef] = useState("");
  const [directNote, setDirectNote] = useState("");
  const [directSubmitting, setDirectSubmitting] = useState(false);

  // Payment detail modal
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailData, setDetailData] = useState<PaymentDetailResponse | null>(null);

  // Approve / Reject confirm state
  const [actionConfirm, setActionConfirm] = useState<{
    kind: "APPROVE" | "REJECT";
    payment: PaymentItem;
  } | null>(null);
  const [actionSubmitting, setActionSubmitting] = useState(false);

  // Refund modal
  const [refundPayment, setRefundPayment] = useState<PaymentItem | null>(null);
  const [refundReason, setRefundReason] = useState("");
  const [refundRevoke, setRefundRevoke] = useState(true);
  const [refunding, setRefunding] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setPage(1);
      setSearch(searchInput.trim());
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const loadPendingQueue = useCallback(async () => {
    try {
      const res = await adminFetch<PaymentItem[]>(
        "/api/admin/payments?status=PENDING&provider=PAYBILL,MANUAL&page=1&pageSize=50"
      );
      setPendingQueue(res.data);
    } catch {
      // Errors surfaced via main ledger load
    }
  }, []);

  const loadPayments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        status: statusFilter,
        provider: providerFilter,
        excludeSandbox: String(excludeSandbox),
        sortBy,
        sortDir,
      });
      if (search) qs.set("search", search);

      const res = await adminFetch<
        PaymentItem[],
        { pagination: PaginationMeta; summary: PaymentsSummary }
      >(`/api/admin/payments?${qs.toString()}`);

      setPayments(res.data);
      if (res.meta?.pagination) setPagination(res.meta.pagination);
      if (res.meta?.summary) setSummary(res.meta.summary);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load payment records."
      );
    } finally {
      setLoading(false);
    }
  }, [
    page,
    pageSize,
    statusFilter,
    providerFilter,
    excludeSandbox,
    sortBy,
    sortDir,
    search,
  ]);

  const refreshAll = useCallback(async () => {
    await Promise.all([loadPendingQueue(), loadPayments()]);
  }, [loadPendingQueue, loadPayments]);

  useEffect(() => {
    loadPendingQueue();
  }, [loadPendingQueue]);

  useEffect(() => {
    loadPayments();
  }, [loadPayments]);

  const handleOpenDetail = async (paymentId: string) => {
    setDetailOpen(true);
    setDetailLoading(true);
    setDetailData(null);
    try {
      const res = await adminFetch<PaymentDetailResponse>(
        `/api/admin/payments/${encodeURIComponent(paymentId)}`
      );
      setDetailData(res.data);
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to load payment detail.",
      });
      setDetailOpen(false);
    } finally {
      setDetailLoading(false);
    }
  };

  const handleConfirmApproveOrReject = async (noteOrReason: string) => {
    if (!actionConfirm) return;
    setActionSubmitting(true);
    setFeedback(null);
    const { kind, payment } = actionConfirm;
    try {
      if (kind === "APPROVE") {
        await adminFetch(
          `/api/admin/payments/${encodeURIComponent(payment.id)}/approve`,
          {
            method: "POST",
            body: noteOrReason ? { note: noteOrReason } : {},
          }
        );
        setFeedback({
          type: "success",
          text: `Approved ${formatUsd(payment.amount)} ${payment.provider} payment for ${payment.userEmail}. Subscription activated.`,
        });
      } else {
        await adminFetch(
          `/api/admin/payments/${encodeURIComponent(payment.id)}/reject`,
          {
            method: "POST",
            body: noteOrReason ? { reason: noteOrReason } : {},
          }
        );
        setFeedback({
          type: "success",
          text: `Rejected payment ${payment.providerReference || payment.id} for ${payment.userEmail}.`,
        });
      }
      setActionConfirm(null);
      await refreshAll();
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Payment action failed.",
      });
      setActionConfirm(null);
    } finally {
      setActionSubmitting(false);
    }
  };

  const handleDirectApprove = async (e: React.FormEvent) => {
    e.preventDefault();
    setDirectSubmitting(true);
    setFeedback(null);
    try {
      const res = await adminFetch<{
        email: string;
        planName: string;
        amountUsd: number;
        reference: string;
        createdNewAccount: boolean;
      }>("/api/admin/payments/direct-approve", {
        method: "POST",
        body: {
          email: directEmail.trim(),
          planId: directPlanId,
          reference: directRef.trim() || undefined,
          note: directNote.trim() || undefined,
        },
      });
      setFeedback({
        type: "success",
        text: `Directly approved ${res.data.planName} (${formatUsd(res.data.amountUsd)}) for ${res.data.email} · Ref: ${res.data.reference}${
          res.data.createdNewAccount ? " (new account created)" : ""
        }.`,
      });
      setDirectEmail("");
      setDirectRef("");
      setDirectNote("");
      await refreshAll();
    } catch (err) {
      setFeedback({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Failed to directly approve customer payment.",
      });
    } finally {
      setDirectSubmitting(false);
    }
  };

  const handleRefundSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundPayment) return;
    if (refundReason.trim().length < 3) {
      setFeedback({
        type: "error",
        text: "Refund reason must be at least 3 characters.",
      });
      return;
    }
    setRefunding(true);
    setFeedback(null);
    try {
      await adminFetch(
        `/api/admin/payments/${encodeURIComponent(refundPayment.id)}/refund`,
        {
          method: "POST",
          body: {
            reason: refundReason.trim(),
            revokeAccess: refundRevoke,
          },
        }
      );
      setFeedback({
        type: "success",
        text: `Marked ${formatUsd(refundPayment.amount)} payment for ${refundPayment.userEmail} as REFUNDED${
          refundRevoke ? " and revoked access" : ""
        }.`,
      });
      setRefundPayment(null);
      setRefundReason("");
      await refreshAll();
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to process refund.",
      });
    } finally {
      setRefunding(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-white">
            Payments &amp; Manual Paybill Reconciliation
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Verify M-Pesa Paybill (985050 · Acc: 0900644301) proofs, reconcile gateway records, and process refunds.
          </p>
        </div>

        <ExportButtons resource="payments" onResult={setFeedback} />
      </div>

      <AdminToastBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

      {/* Pending Manual / Paybill Queue + Direct Approval */}
      <div className="card border-gold-400/30 overflow-hidden">
        <div className="border-b border-white/[0.06] bg-ink-850 px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Smartphone className="h-4 w-4 text-bull-300" />
            <h2 className="text-sm font-semibold text-white">
              Pending Manual &amp; Paybill Verification Queue
            </h2>
            <StatusBadge
              value={pendingQueue.length > 0 ? "PENDING" : "COMPLETED"}
              label={`${pendingQueue.length} PENDING`}
            />
          </div>
          <span className="text-[11px] font-mono text-slate-400">
            Inbox: Support@xauusdtracker.com
          </span>
        </div>

        <div className="p-4 sm:p-5 space-y-5">
          {pendingQueue.length === 0 ? (
            <div className="rounded-xl border border-white/[0.05] bg-ink-950/50 py-5 text-center text-xs text-slate-400">
              No pending manual Paybill submissions waiting for approval.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/[0.06] text-slate-400 uppercase text-[10px] tracking-wider">
                    <th className="pb-2.5 pr-3">Submitted</th>
                    <th className="pb-2.5 px-3">Customer</th>
                    <th className="pb-2.5 px-3">Amount</th>
                    <th className="pb-2.5 px-3">Reference</th>
                    <th className="pb-2.5 pl-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {pendingQueue.map((p) => (
                    <tr key={p.id}>
                      <td className="py-3 pr-3 font-mono text-[11px] text-slate-400 whitespace-nowrap">
                        {formatDateTime(p.createdAt)}
                      </td>
                      <td className="py-3 px-3 font-semibold text-white">
                        {p.userEmail}
                      </td>
                      <td className="py-3 px-3 font-mono font-bold text-gold-300">
                        {formatUsd(p.amount)} {p.currency}
                      </td>
                      <td className="py-3 px-3 font-mono text-white select-all">
                        {p.providerReference || "Awaiting proof"}
                      </td>
                      <td className="py-3 pl-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setActionConfirm({ kind: "APPROVE", payment: p })
                            }
                            className="rounded-lg bg-bull-500 hover:bg-bull-400 text-ink-950 px-2.5 py-1.5 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <ShieldCheck className="h-3.5 w-3.5" />
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setActionConfirm({ kind: "REJECT", payment: p })
                            }
                            className="rounded-lg border border-bear-400/35 bg-bear-500/10 hover:bg-bear-500/20 text-bear-300 px-2.5 py-1.5 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Reject
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Direct Email Approval Form */}
          <form
            onSubmit={handleDirectApprove}
            className="rounded-xl border border-white/[0.08] bg-ink-950/70 p-4 space-y-3"
          >
            <div className="flex items-center gap-2 text-xs font-semibold text-gold-300">
              <UserCheck className="h-4 w-4" />
              Direct Paybill Approval by Customer Email
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              <input
                type="email"
                required
                value={directEmail}
                onChange={(e) => setDirectEmail(e.target.value)}
                placeholder="customer@email.com"
                className="rounded-xl border border-white/10 bg-ink-850 px-3 py-2 text-xs text-white placeholder:text-slate-500 outline-none focus:border-gold-400"
              />
              <select
                value={directPlanId}
                onChange={(e) => setDirectPlanId(e.target.value)}
                className="rounded-xl border border-white/10 bg-ink-850 px-3 py-2 text-xs text-white outline-none focus:border-gold-400"
              >
                <option value="monthly">Monthly Pro ($48 · 30d)</option>
                <option value="yearly">Yearly Pro ($188 · 365d)</option>
                <option value="weekly">Weekly Pass ($10 · 7d)</option>
              </select>
              <input
                type="text"
                value={directRef}
                onChange={(e) => setDirectRef(e.target.value)}
                placeholder="M-Pesa Ref (optional)"
                className="rounded-xl border border-white/10 bg-ink-850 px-3 py-2 text-xs text-white font-mono placeholder:text-slate-500 outline-none focus:border-gold-400"
              />
              <input
                type="text"
                value={directNote}
                onChange={(e) => setDirectNote(e.target.value)}
                placeholder="Verification note (optional)"
                className="rounded-xl border border-white/10 bg-ink-850 px-3 py-2 text-xs text-white placeholder:text-slate-500 outline-none focus:border-gold-400"
              />
              <button
                type="submit"
                disabled={directSubmitting}
                className="btn-primary py-2 px-3 text-xs cursor-pointer"
              >
                {directSubmitting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                Approve &amp; Activate
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Main Ledger Filter Bar */}
      <div className="card p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="relative md:col-span-4">
            <Search className="h-4 w-4 text-slate-500 absolute left-3 top-2.5 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search reference, order ID, or user email..."
              className="w-full rounded-xl border border-white/10 bg-ink-850 pl-9 pr-3 py-2 text-xs text-white placeholder:text-slate-500 outline-none focus:border-gold-400"
            />
          </div>

          <select
            aria-label="Filter by payment status"
            value={statusFilter}
            onChange={(e) => {
              setPage(1);
              setStatusFilter(e.target.value);
            }}
            className="md:col-span-2 rounded-xl border border-white/10 bg-ink-850 px-3 py-2 text-xs text-slate-200 outline-none focus:border-gold-400"
          >
            <option value="ALL">All Statuses</option>
            <option value="COMPLETED">Completed</option>
            <option value="PENDING">Pending</option>
            <option value="FAILED">Failed</option>
            <option value="REFUNDED">Refunded</option>
          </select>

          <select
            aria-label="Filter by provider"
            value={providerFilter}
            onChange={(e) => {
              setPage(1);
              setProviderFilter(e.target.value);
            }}
            className="md:col-span-2 rounded-xl border border-white/10 bg-ink-850 px-3 py-2 text-xs text-slate-200 outline-none focus:border-gold-400"
          >
            <option value="ALL">All Providers</option>
            <option value="PAYBILL">PAYBILL</option>
            <option value="NOWPAYMENTS">NOWPAYMENTS</option>
            <option value="INTASEND">INTASEND</option>
            <option value="PAYSTACK">PAYSTACK</option>
            <option value="STRIPE_SANDBOX">STRIPE_SANDBOX</option>
          </select>

          <select
            aria-label="Sort payments"
            value={`${sortBy}:${sortDir}`}
            onChange={(e) => {
              const [by, dir] = e.target.value.split(":") as [
                "createdAt" | "amount",
                "asc" | "desc"
              ];
              setSortBy(by);
              setSortDir(dir);
              setPage(1);
            }}
            className="md:col-span-2 rounded-xl border border-white/10 bg-ink-850 px-3 py-2 text-xs text-slate-200 outline-none focus:border-gold-400"
          >
            <option value="createdAt:desc">Newest First</option>
            <option value="createdAt:asc">Oldest First</option>
            <option value="amount:desc">Highest Amount</option>
            <option value="amount:asc">Lowest Amount</option>
          </select>

          <div className="md:col-span-2 flex items-center justify-between gap-2">
            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={excludeSandbox}
                onChange={(e) => {
                  setPage(1);
                  setExcludeSandbox(e.target.checked);
                }}
                className="rounded border-white/20 bg-ink-850 accent-gold-400"
              />
              Hide Sandbox
            </label>
            <button
              type="button"
              onClick={refreshAll}
              disabled={loading}
              aria-label="Refresh payments"
              className="rounded-xl border border-white/10 bg-ink-850 p-2 text-slate-300 hover:text-white cursor-pointer"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between text-xs text-slate-400 pt-1 border-t border-white/[0.05]">
          <span>
            Matching Transactions:{" "}
            <strong className="text-white font-mono">
              {summary.matchingCount.toLocaleString()}
            </strong>
          </span>
          <span>
            Matching Total:{" "}
            <strong className="text-gold-300 font-mono">
              {formatUsd(summary.matchingAmountUsd)}
            </strong>
          </span>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadPayments} />}

      {/* Payments Table */}
      <div className="card overflow-hidden">
        {loading && payments.length === 0 ? (
          <TableSkeleton rows={8} cols={7} />
        ) : payments.length === 0 ? (
          <EmptyState
            title="No matching payment records"
            description="Adjust search terms, provider, or status filters."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/[0.06] text-slate-400 uppercase text-[10px] tracking-wider bg-ink-950/40">
                    <th className="px-4 py-3">Reference &amp; Order</th>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Provider</th>
                    <th className="px-4 py-3">Amount</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Created</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {payments.map((p) => (
                    <tr key={p.id} className="hover:bg-white/[0.02]">
                      <td className="px-4 py-3">
                        <div className="font-mono font-semibold text-white truncate max-w-[200px]">
                          {p.providerReference || p.id}
                        </div>
                        <div className="font-mono text-[10px] text-slate-500">
                          ID: {p.id.slice(0, 12)}…
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-200">{p.userEmail}</td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-300">
                        {p.provider}
                      </td>
                      <td className="px-4 py-3 font-mono font-bold text-gold-300 whitespace-nowrap">
                        {formatUsd(p.amount)} {p.currency}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge value={p.status} />
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-400 whitespace-nowrap">
                        {formatDateTime(p.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenDetail(p.id)}
                            title="Inspect transaction details"
                            className="rounded-lg border border-white/10 bg-white/[0.03] p-1.5 text-slate-300 hover:text-white cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>

                          {p.status === "PENDING" && (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  setActionConfirm({ kind: "APPROVE", payment: p })
                                }
                                className="rounded-lg border border-bull-400/35 bg-bull-500/10 px-2 py-1 text-[10px] font-bold text-bull-300 hover:bg-bull-500/20 cursor-pointer"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setActionConfirm({ kind: "REJECT", payment: p })
                                }
                                className="rounded-lg border border-bear-400/35 bg-bear-500/10 px-2 py-1 text-[10px] font-bold text-bear-300 hover:bg-bear-500/20 cursor-pointer"
                              >
                                Reject
                              </button>
                            </>
                          )}

                          {p.status === "COMPLETED" && (
                            <button
                              type="button"
                              onClick={() => {
                                setRefundPayment(p);
                                setRefundReason("");
                                setRefundRevoke(true);
                              }}
                              className="rounded-lg border border-bear-400/30 bg-bear-500/10 px-2 py-1 text-[10px] font-bold text-bear-300 hover:bg-bear-500/20 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <RotateCcw className="h-3 w-3" />
                              Refund
                            </button>
                          )}
                        </div>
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

      {/* Payment Detail Modal */}
      <ModalDialog
        open={detailOpen}
        title="Transaction Reconciliation Detail"
        subtitle={detailData?.id}
        onClose={() => setDetailOpen(false)}
      >
        {detailLoading ? (
          <TableSkeleton rows={4} cols={2} />
        ) : detailData ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-white/[0.06] bg-ink-950/60 p-3">
                <div className="text-[10px] text-slate-400 uppercase">Customer</div>
                <div className="mt-1 text-white font-semibold">{detailData.userEmail}</div>
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-ink-950/60 p-3">
                <div className="text-[10px] text-slate-400 uppercase">Status</div>
                <div className="mt-1">
                  <StatusBadge value={detailData.status} />
                </div>
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-ink-950/60 p-3">
                <div className="text-[10px] text-slate-400 uppercase">Amount</div>
                <div className="mt-1 font-mono font-bold text-gold-300">
                  {formatUsd(detailData.amount)} {detailData.currency}
                </div>
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-ink-950/60 p-3">
                <div className="text-[10px] text-slate-400 uppercase">Provider</div>
                <div className="mt-1 font-mono text-white">{detailData.provider}</div>
              </div>
            </div>
            <div className="rounded-xl border border-white/[0.06] bg-ink-950/60 p-3 space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-400">Reference:</span>
                <span className="font-mono text-white">{detailData.providerReference || "—"}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Created:</span>
                <span className="font-mono text-slate-200">{formatDateTime(detailData.createdAt)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Confirmed:</span>
                <span className="font-mono text-slate-200">{formatDateTime(detailData.confirmedAt)}</span>
              </div>
              {detailData.subscription && (
                <div className="flex justify-between">
                  <span className="text-slate-400">User Subscription:</span>
                  <span className="font-mono text-bull-300">
                    {detailData.subscription.status} ({detailData.subscription.source})
                  </span>
                </div>
              )}
            </div>
          </div>
        ) : null}
      </ModalDialog>

      {/* Approve / Reject Confirm Modal */}
      <ConfirmModal
        open={Boolean(actionConfirm)}
        title={
          actionConfirm?.kind === "APPROVE"
            ? "Approve & Activate Payment"
            : "Reject Payment Record"
        }
        description={
          actionConfirm
            ? actionConfirm.kind === "APPROVE"
              ? `Mark ${formatUsd(actionConfirm.payment.amount)} ${actionConfirm.payment.provider} payment (${actionConfirm.payment.providerReference || actionConfirm.payment.id}) for ${actionConfirm.payment.userEmail} as COMPLETED and activate their Pro subscription?`
              : `Mark payment (${actionConfirm.payment.providerReference || actionConfirm.payment.id}) for ${actionConfirm.payment.userEmail} as FAILED without granting access?`
            : ""
        }
        confirmLabel={
          actionConfirm?.kind === "APPROVE" ? "Approve & Activate" : "Reject Payment"
        }
        variant={actionConfirm?.kind === "APPROVE" ? "primary" : "danger"}
        reasonLabel={
          actionConfirm?.kind === "APPROVE" ? "Verification Note" : "Rejection Reason"
        }
        submitting={actionSubmitting}
        onConfirm={handleConfirmApproveOrReject}
        onCancel={() => setActionConfirm(null)}
      />

      {/* Refund Payment Modal */}
      <ModalDialog
        open={Boolean(refundPayment)}
        title="Process Payment Refund"
        subtitle={
          refundPayment
            ? `${refundPayment.userEmail} · ${formatUsd(refundPayment.amount)} (${refundPayment.provider})`
            : undefined
        }
        onClose={() => !refunding && setRefundPayment(null)}
      >
        <form onSubmit={handleRefundSubmit} className="space-y-4 text-xs">
          <div>
            <label className="label">Refund Audit Reason *</label>
            <textarea
              rows={3}
              required
              minLength={3}
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              placeholder="Explain why this completed payment is being refunded..."
              className="input text-xs py-2"
            />
          </div>
          <label className="flex items-center gap-2 text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={refundRevoke}
              onChange={(e) => setRefundRevoke(e.target.checked)}
              className="accent-gold-400"
            />
            <span>Also revoke the customer&apos;s active subscription immediately</span>
          </label>
          <div className="flex justify-end gap-2 pt-2 border-t border-white/[0.06]">
            <button
              type="button"
              disabled={refunding}
              onClick={() => setRefundPayment(null)}
              className="btn-secondary px-4 py-2 text-xs cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={refunding}
              className="inline-flex items-center gap-2 rounded-xl bg-bear-500 hover:bg-bear-400 px-4 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
            >
              {refunding && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Confirm Refund
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
