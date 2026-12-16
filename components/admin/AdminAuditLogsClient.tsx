"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronDown, ChevronRight, RefreshCw, Search } from "lucide-react";
import {
  adminFetch,
  formatDateTime,
  PaginationMeta,
} from "@/components/admin/admin-api";
import {
  AdminToastBanner,
  EmptyState,
  ErrorBanner,
  ExportButtons,
  FeedbackBanner,
  PaginationBar,
  StatusBadge,
  TableSkeleton,
} from "@/components/admin/AdminPrimitives";

interface AuditLogRow {
  id: string;
  adminUserId: string | null;
  adminEmail: string;
  targetUserId: string | null;
  targetEmail: string | null;
  action: string;
  reason: string;
  entityType: string | null;
  entityId: string | null;
  metadata: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: string;
}

interface ActionBucket {
  action: string;
  count: number;
}

export function AdminAuditLogsClient() {
  const [items, setItems] = useState<AuditLogRow[]>([]);
  const [actions, setActions] = useState<ActionBucket[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: 25,
    total: 0,
    totalPages: 1,
  });

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [actionFilter, setActionFilter] = useState("ALL");
  const [entityTypeFilter, setEntityTypeFilter] = useState("ALL");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<FeedbackBanner | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setPage(1);
      setSearch(searchInput.trim());
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const loadAudits = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        action: actionFilter,
        entityType: entityTypeFilter,
      });
      if (search) qs.set("search", search);
      if (dateFrom) qs.set("dateFrom", dateFrom);
      if (dateTo) qs.set("dateTo", dateTo);

      const res = await adminFetch<
        AuditLogRow[],
        { pagination: PaginationMeta; availableActions: ActionBucket[] }
      >(`/api/admin/audit-logs?${qs.toString()}`);

      setItems(res.data);
      if (res.meta?.pagination) setPagination(res.meta.pagination);
      if (res.meta?.availableActions) setActions(res.meta.availableActions);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load audit trail."
      );
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, actionFilter, entityTypeFilter, search, dateFrom, dateTo]);

  useEffect(() => {
    loadAudits();
  }, [loadAudits]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-white">
            Immutable Administrative Audit Trail
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Complete forensic record of all administrative overrides, role changes, payment approvals, refunds, settings changes, and exports.
          </p>
        </div>
        <ExportButtons resource="audit-logs" onResult={setFeedback} />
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
              placeholder="Search actor, target email, reason, or entity ID..."
              className="w-full rounded-xl border border-white/10 bg-ink-850 pl-9 pr-3 py-2 text-xs text-white placeholder:text-slate-500 outline-none focus:border-gold-400"
            />
          </div>

          <select
            aria-label="Filter by action"
            value={actionFilter}
            onChange={(e) => {
              setPage(1);
              setActionFilter(e.target.value);
            }}
            className="md:col-span-3 rounded-xl border border-white/10 bg-ink-850 px-3 py-2 text-xs text-slate-200 outline-none focus:border-gold-400"
          >
            <option value="ALL">All Actions</option>
            {actions.map((a) => (
              <option key={a.action} value={a.action}>
                {a.action} ({a.count})
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by entity type"
            value={entityTypeFilter}
            onChange={(e) => {
              setPage(1);
              setEntityTypeFilter(e.target.value);
            }}
            className="md:col-span-2 rounded-xl border border-white/10 bg-ink-850 px-3 py-2 text-xs text-slate-200 outline-none focus:border-gold-400"
          >
            <option value="ALL">All Entities</option>
            <option value="USER">USER</option>
            <option value="SUBSCRIPTION">SUBSCRIPTION</option>
            <option value="PAYMENT">PAYMENT</option>
            <option value="PLAN">PLAN</option>
            <option value="REFERRAL">REFERRAL</option>
            <option value="TRADE_SETUP">TRADE_SETUP</option>
            <option value="SYSTEM_SETTING">SYSTEM_SETTING</option>
          </select>

          <div className="md:col-span-3 flex items-center gap-1.5">
            <input
              type="date"
              aria-label="From date"
              value={dateFrom}
              onChange={(e) => {
                setPage(1);
                setDateFrom(e.target.value);
              }}
              className="w-full rounded-xl border border-white/10 bg-ink-850 px-2 py-2 text-[11px] text-slate-200 outline-none focus:border-gold-400"
            />
            <input
              type="date"
              aria-label="To date"
              value={dateTo}
              onChange={(e) => {
                setPage(1);
                setDateTo(e.target.value);
              }}
              className="w-full rounded-xl border border-white/10 bg-ink-850 px-2 py-2 text-[11px] text-slate-200 outline-none focus:border-gold-400"
            />
            <button
              type="button"
              onClick={loadAudits}
              disabled={loading}
              aria-label="Refresh audit logs"
              className="rounded-xl border border-white/10 bg-ink-850 p-2 text-slate-300 hover:text-white cursor-pointer shrink-0"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadAudits} />}

      {/* Table */}
      <div className="card overflow-hidden">
        {loading && items.length === 0 ? (
          <TableSkeleton rows={8} cols={5} />
        ) : items.length === 0 ? (
          <EmptyState
            title="No audit events match your filters"
            description="Adjust search keywords, action filter, or date boundaries."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/[0.06] text-slate-400 uppercase text-[10px] tracking-wider bg-ink-950/40">
                    <th className="px-4 py-3 w-8" />
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">Actor</th>
                    <th className="px-4 py-3">Target / Entity</th>
                    <th className="px-4 py-3">Action</th>
                    <th className="px-4 py-3">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {items.map((row) => {
                    const isExpanded = expandedId === row.id;
                    const hasDetails = Boolean(row.metadata || row.ipAddress || row.entityId);
                    return (
                      <tr key={row.id} className="hover:bg-white/[0.02] align-top">
                        <td className="px-3 py-3">
                          {hasDetails && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedId(isExpanded ? null : row.id)
                              }
                              aria-label="Toggle audit metadata"
                              className="text-slate-400 hover:text-white cursor-pointer"
                            >
                              {isExpanded ? (
                                <ChevronDown className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5" />
                              )}
                            </button>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono text-[11px] text-slate-400 whitespace-nowrap">
                          {formatDateTime(row.createdAt)}
                        </td>
                        <td className="px-4 py-3 font-semibold text-white">
                          {row.adminEmail}
                        </td>
                        <td className="px-4 py-3 text-slate-300">
                          <div>{row.targetEmail || row.entityType || "System"}</div>
                          {row.entityId && (
                            <div className="font-mono text-[10px] text-slate-500">
                              {row.entityType}: {row.entityId.slice(0, 18)}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge value={row.action} />
                        </td>
                        <td className="px-4 py-3 text-slate-300 max-w-md">
                          <p>{row.reason}</p>
                          {isExpanded && hasDetails && (
                            <div className="mt-2 rounded-lg border border-white/10 bg-ink-950 p-2.5 font-mono text-[10px] text-slate-300 space-y-1">
                              {row.ipAddress && (
                                <div>
                                  <span className="text-slate-500">IP:</span>{" "}
                                  {row.ipAddress}
                                </div>
                              )}
                              {row.metadata && (
                                <pre className="overflow-x-auto whitespace-pre-wrap break-all text-gold-200/90">
                                  {JSON.stringify(row.metadata, null, 2)}
                                </pre>
                              )}
                            </div>
                          )}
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
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
            />
          </>
        )}
      </div>
    </div>
  );
}
