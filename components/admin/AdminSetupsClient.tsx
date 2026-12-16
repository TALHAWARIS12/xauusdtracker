"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  TrendingUp,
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
  FeedbackBanner,
  ModalDialog,
  PaginationBar,
  StatusBadge,
  TableSkeleton,
} from "@/components/admin/AdminPrimitives";

interface SetupItem {
  id: string;
  category: "TRADING_SETUP" | "COMMUNITY_WIN";
  symbol: string;
  timeframe: string;
  direction: "BULLISH" | "BEARISH";
  entryMin: number;
  entryMax: number;
  stopLoss: number;
  takeProfit: number;
  riskReward: number;
  score: number;
  rationale: string;
  communityPost: {
    traderName?: string;
    location?: string;
    profitUsd?: number;
    comment?: string;
    badge?: string;
  } | null;
  status: "ACTIVE" | "INVALIDATED" | "COMPLETED";
  createdAt: string;
}

export function AdminSetupsClient() {
  const [items, setItems] = useState<SetupItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: 25,
    total: 0,
    totalPages: 1,
  });

  const [category, setCategory] = useState<"ALL" | "TRADING_SETUP" | "COMMUNITY_WIN">(
    "ALL"
  );
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [directionFilter, setDirectionFilter] = useState("ALL");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<FeedbackBanner | null>(null);

  // Create Setup Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [timeframe, setTimeframe] = useState("15M");
  const [direction, setDirection] = useState<"BULLISH" | "BEARISH">("BULLISH");
  const [entryMin, setEntryMin] = useState("2710");
  const [entryMax, setEntryMax] = useState("2715");
  const [stopLoss, setStopLoss] = useState("2698");
  const [takeProfit, setTakeProfit] = useState("2745");
  const [riskReward, setRiskReward] = useState("2.4");
  const [score, setScore] = useState("85");
  const [rationale, setRationale] = useState("");
  const [creating, setCreating] = useState(false);

  // Inline status update tracking
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  // Delete Confirm
  const [deletingItem, setDeletingItem] = useState<SetupItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setPage(1);
      setSearch(searchInput.trim());
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const loadSetups = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: "25",
        category,
        status: statusFilter,
        direction: directionFilter,
      });
      if (search) qs.set("search", search);

      const res = await adminFetch<SetupItem[], { pagination: PaginationMeta }>(
        `/api/admin/setups?${qs.toString()}`
      );
      setItems(res.data);
      if (res.meta?.pagination) setPagination(res.meta.pagination);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load trade setups."
      );
    } finally {
      setLoading(false);
    }
  }, [page, category, statusFilter, directionFilter, search]);

  useEffect(() => {
    loadSetups();
  }, [loadSetups]);

  const handleCreateSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setFeedback(null);
    try {
      await adminFetch("/api/admin/setups", {
        method: "POST",
        body: {
          symbol: "XAUUSD",
          timeframe,
          direction,
          entryMin: Number.parseFloat(entryMin),
          entryMax: Number.parseFloat(entryMax),
          stopLoss: Number.parseFloat(stopLoss),
          takeProfit: Number.parseFloat(takeProfit),
          riskReward: Number.parseFloat(riskReward),
          score: Number.parseInt(score, 10),
          rationale: rationale.trim(),
          status: "ACTIVE",
        },
      });
      setCreateOpen(false);
      setRationale("");
      setFeedback({
        type: "success",
        text: `Published ${direction} XAUUSD (${timeframe}) trade setup.`,
      });
      await loadSetups();
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to create trade setup.",
      });
    } finally {
      setCreating(false);
    }
  };

  const handleStatusChange = async (
    item: SetupItem,
    nextStatus: "ACTIVE" | "COMPLETED" | "INVALIDATED"
  ) => {
    if (item.status === nextStatus) return;
    setUpdatingId(item.id);
    setFeedback(null);
    try {
      await adminFetch(`/api/admin/setups/${encodeURIComponent(item.id)}`, {
        method: "PATCH",
        body: { status: nextStatus },
      });
      setFeedback({
        type: "success",
        text: `Updated setup status to ${nextStatus}.`,
      });
      await loadSetups();
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to update status.",
      });
    } finally {
      setUpdatingId(null);
    }
  };

  const handleConfirmDelete = async (reason: string) => {
    if (!deletingItem) return;
    setDeleting(true);
    setFeedback(null);
    try {
      await adminFetch(
        `/api/admin/setups/${encodeURIComponent(deletingItem.id)}`,
        {
          method: "DELETE",
          body: reason ? { reason } : {},
        }
      );
      setFeedback({
        type: "success",
        text:
          deletingItem.category === "COMMUNITY_WIN"
            ? "Removed moderated community profit post."
            : "Deleted trade setup record.",
      });
      setDeletingItem(null);
      await loadSetups();
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to delete record.",
      });
      setDeletingItem(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-white">
            Trade Setups &amp; Community Wall Moderation
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Publish or close XAUUSD setups and moderate user-submitted community profit wall posts.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="btn-primary px-4 py-2 text-xs cursor-pointer self-start sm:self-auto"
        >
          <Plus className="h-3.5 w-3.5" />
          Publish Setup
        </button>
      </div>

      <AdminToastBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

      {/* Category Switcher + Filters */}
      <div className="card p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: "ALL", label: "All Records" },
              { id: "TRADING_SETUP", label: "XAUUSD Trade Setups" },
              { id: "COMMUNITY_WIN", label: "Community Profit Wall" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setPage(1);
                setCategory(tab.id);
              }}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                category === tab.id
                  ? "bg-gold-400 text-ink-950"
                  : "border border-white/10 bg-white/[0.03] text-slate-300 hover:text-white"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="relative md:col-span-5">
            <Search className="h-4 w-4 text-slate-500 absolute left-3 top-2.5 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search rationale, trader name, or timeframe..."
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
            <option value="ACTIVE">Active</option>
            <option value="COMPLETED">Completed</option>
            <option value="INVALIDATED">Invalidated</option>
          </select>
          <select
            aria-label="Filter by direction"
            value={directionFilter}
            onChange={(e) => {
              setPage(1);
              setDirectionFilter(e.target.value);
            }}
            className="md:col-span-3 rounded-xl border border-white/10 bg-ink-850 px-3 py-2 text-xs text-slate-200 outline-none focus:border-gold-400"
          >
            <option value="ALL">All Directions</option>
            <option value="BULLISH">Bullish / Long</option>
            <option value="BEARISH">Bearish / Short</option>
          </select>
          <button
            type="button"
            onClick={loadSetups}
            disabled={loading}
            aria-label="Refresh setups"
            className="md:col-span-1 rounded-xl border border-white/10 bg-ink-850 p-2 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadSetups} />}

      <div className="card overflow-hidden">
        {loading && items.length === 0 ? (
          <TableSkeleton rows={6} cols={6} />
        ) : items.length === 0 ? (
          <EmptyState
            title="No records found"
            description="No trade setups or community posts match the selected filters."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/[0.06] text-slate-400 uppercase text-[10px] tracking-wider bg-ink-950/40">
                    <th className="px-4 py-3">Type &amp; Direction</th>
                    <th className="px-4 py-3">Levels / Profit</th>
                    <th className="px-4 py-3">Details / Rationale</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Created</th>
                    <th className="px-4 py-3 text-right">Moderate</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {items.map((item) => {
                    const isCommunity = item.category === "COMMUNITY_WIN";
                    return (
                      <tr key={item.id} className="hover:bg-white/[0.02]">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <StatusBadge
                              value={isCommunity ? "PENDING" : "ACTIVE"}
                              label={isCommunity ? "COMMUNITY" : `${item.symbol} ${item.timeframe}`}
                            />
                            <StatusBadge value={item.direction} />
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono text-[11px]">
                          {isCommunity ? (
                            <span className="font-bold text-bull-300">
                              +{formatUsd(item.communityPost?.profitUsd ?? item.entryMin)}
                            </span>
                          ) : (
                            <div className="space-y-0.5 text-slate-300">
                              <div>
                                Entry: {item.entryMin}–{item.entryMax}
                              </div>
                              <div className="text-[10px] text-slate-400">
                                SL {item.stopLoss} · TP {item.takeProfit} · R:R 1:{item.riskReward}
                              </div>
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 max-w-md">
                          {isCommunity ? (
                            <div>
                              <div className="font-semibold text-white">
                                {item.communityPost?.traderName || "Community Trader"}{" "}
                                <span className="text-[10px] text-slate-400 font-normal">
                                  ({item.communityPost?.location || "Global"})
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-400 truncate">
                                {item.communityPost?.comment || "Profit post"}
                              </p>
                            </div>
                          ) : (
                            <p className="text-slate-300 line-clamp-2">
                              {item.rationale}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {isCommunity ? (
                            <StatusBadge value={item.status} />
                          ) : (
                            <select
                              aria-label="Update setup status"
                              value={item.status}
                              disabled={updatingId === item.id}
                              onChange={(e) =>
                                handleStatusChange(item, e.target.value as any)
                              }
                              className="rounded-lg border border-white/10 bg-ink-850 px-2 py-1 text-[11px] font-semibold text-white outline-none focus:border-gold-400"
                            >
                              <option value="ACTIVE">ACTIVE</option>
                              <option value="COMPLETED">COMPLETED</option>
                              <option value="INVALIDATED">INVALIDATED</option>
                            </select>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono text-[11px] text-slate-400 whitespace-nowrap">
                          {formatDateTime(item.createdAt)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => setDeletingItem(item)}
                            title="Delete record"
                            className="rounded-lg border border-bear-400/25 bg-bear-500/10 p-1.5 text-bear-300 hover:bg-bear-500/20 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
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

      {/* Create Trade Setup Modal */}
      <ModalDialog
        open={createOpen}
        title="Publish XAUUSD Trade Setup"
        subtitle="Creates a rule-documented trade setup snapshot stored in PostgreSQL."
        onClose={() => !creating && setCreateOpen(false)}
      >
        <form onSubmit={handleCreateSetup} className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Timeframe</label>
              <select
                value={timeframe}
                onChange={(e) => setTimeframe(e.target.value)}
                className="input text-xs py-2"
              >
                {["1M", "5M", "15M", "30M", "1H", "4H", "1D"].map((tf) => (
                  <option key={tf} value={tf}>
                    {tf}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Direction</label>
              <select
                value={direction}
                onChange={(e) => setDirection(e.target.value as any)}
                className="input text-xs py-2"
              >
                <option value="BULLISH">BULLISH</option>
                <option value="BEARISH">BEARISH</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Entry Min *</label>
              <input
                type="number"
                step="0.01"
                required
                value={entryMin}
                onChange={(e) => setEntryMin(e.target.value)}
                className="input text-xs py-2 font-mono"
              />
            </div>
            <div>
              <label className="label">Entry Max *</label>
              <input
                type="number"
                step="0.01"
                required
                value={entryMax}
                onChange={(e) => setEntryMax(e.target.value)}
                className="input text-xs py-2 font-mono"
              />
            </div>
            <div>
              <label className="label">Stop Loss *</label>
              <input
                type="number"
                step="0.01"
                required
                value={stopLoss}
                onChange={(e) => setStopLoss(e.target.value)}
                className="input text-xs py-2 font-mono"
              />
            </div>
            <div>
              <label className="label">Take Profit *</label>
              <input
                type="number"
                step="0.01"
                required
                value={takeProfit}
                onChange={(e) => setTakeProfit(e.target.value)}
                className="input text-xs py-2 font-mono"
              />
            </div>
            <div>
              <label className="label">Risk:Reward *</label>
              <input
                type="number"
                step="0.01"
                min="0.1"
                required
                value={riskReward}
                onChange={(e) => setRiskReward(e.target.value)}
                className="input text-xs py-2 font-mono"
              />
            </div>
            <div>
              <label className="label">Score (0–100) *</label>
              <input
                type="number"
                min={0}
                max={100}
                required
                value={score}
                onChange={(e) => setScore(e.target.value)}
                className="input text-xs py-2 font-mono"
              />
            </div>
          </div>

          <div>
            <label className="label">Setup Rationale (min 10 chars) *</label>
            <textarea
              rows={3}
              required
              minLength={10}
              value={rationale}
              onChange={(e) => setRationale(e.target.value)}
              placeholder="Explain EMA trend, RSI momentum, liquidity zone, and ATR context..."
              className="input text-xs py-2"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-white/[0.06]">
            <button
              type="button"
              disabled={creating}
              onClick={() => setCreateOpen(false)}
              className="btn-secondary px-4 py-2 text-xs cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="btn-primary px-4 py-2 text-xs cursor-pointer"
            >
              {creating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <TrendingUp className="h-3.5 w-3.5" />
              )}
              Publish Setup
            </button>
          </div>
        </form>
      </ModalDialog>

      <ConfirmModal
        open={Boolean(deletingItem)}
        title={
          deletingItem?.category === "COMMUNITY_WIN"
            ? "Remove Community Profit Post"
            : "Delete Trade Setup"
        }
        description={
          deletingItem?.category === "COMMUNITY_WIN"
            ? `Permanently delete the community profit post by ${deletingItem.communityPost?.traderName || "trader"}? This moderation action is logged in the audit trail.`
            : "Permanently delete this trade setup snapshot from the database?"
        }
        confirmLabel="Delete Permanently"
        variant="danger"
        submitting={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeletingItem(null)}
      />
    </div>
  );
}
