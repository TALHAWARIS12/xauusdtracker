"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Inbox,
  Loader2,
  RefreshCw,
  X,
  XCircle,
} from "lucide-react";
import { downloadAdminExport, PaginationMeta } from "@/components/admin/admin-api";

export interface FeedbackBanner {
  type: "success" | "error" | "warning";
  text: string;
}

export function AdminToastBanner({
  feedback,
  onDismiss,
}: {
  feedback: FeedbackBanner | null;
  onDismiss: () => void;
}) {
  if (!feedback) return null;
  const styles =
    feedback.type === "success"
      ? "bg-bull-500/10 border-bull-400/35 text-bull-300"
      : feedback.type === "warning"
      ? "bg-gold-500/10 border-gold-400/35 text-gold-200"
      : "bg-bear-500/10 border-bear-400/35 text-bear-300";

  return (
    <div
      role="status"
      className={`rounded-xl border px-4 py-3 text-xs flex items-start justify-between gap-3 animate-fade-in ${styles}`}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        {feedback.type === "success" ? (
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
        ) : feedback.type === "warning" ? (
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
        ) : (
          <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
        )}
        <span className="leading-relaxed break-words">{feedback.text}</span>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="opacity-70 hover:opacity-100 transition shrink-0 cursor-pointer"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

export function StatusBadge({
  value,
  label,
}: {
  value: string;
  label?: string;
}) {
  const upper = (value || "").toUpperCase();
  let tone = "bg-white/[0.04] text-slate-300 border-white/10";

  if (
    [
      "ACTIVE",
      "COMPLETED",
      "NOMINAL",
      "GRANTED",
      "BULLISH",
      "VERIFIED",
      "ENABLED",
    ].includes(upper)
  ) {
    tone = "bg-bull-400/15 text-bull-300 border-bull-400/30";
  } else if (
    [
      "PENDING",
      "DEGRADED",
      "ADMIN",
      "MANUAL_OVERRIDE",
      "PAID_OUT",
      "PAYBILL",
      "WARNING",
    ].includes(upper)
  ) {
    tone = "bg-gold-400/15 text-gold-300 border-gold-400/35";
  } else if (
    [
      "SUSPENDED",
      "FAILED",
      "CANCELED",
      "EXPIRED",
      "REFUNDED",
      "DOWN",
      "INVALIDATED",
      "BEARISH",
      "CRITICAL",
    ].includes(upper)
  ) {
    tone = "bg-bear-400/15 text-bear-300 border-bear-400/30";
  }

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider whitespace-nowrap ${tone}`}
    >
      {label ?? value}
    </span>
  );
}

export function ModalDialog({
  open,
  title,
  subtitle,
  onClose,
  children,
  maxWidth = "max-w-lg",
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full ${maxWidth} max-h-[90vh] flex flex-col rounded-2xl border border-white/10 bg-ink-900 shadow-2xl overflow-hidden animate-scale-in`}
      >
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.08] bg-ink-850 px-5 py-4">
          <div className="min-w-0">
            <h2 className="font-display text-base font-bold text-white truncate">
              {title}
            </h2>
            {subtitle && (
              <p className="text-xs text-slate-400 mt-0.5">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/[0.06] hover:text-white transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  variant = "danger",
  requireReason = false,
  reasonLabel = "Audit Reason",
  reasonPlaceholder = "Enter administrative reason...",
  submitting = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  variant?: "danger" | "primary";
  requireReason?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  submitting?: boolean;
  onConfirm: (reason: string) => void | Promise<void>;
  onCancel: () => void;
}) {
  const [reason, setReason] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setReason("");
      setLocalError(null);
    }
  }, [open]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (requireReason && reason.trim().length < 3) {
      setLocalError("Please provide an audit reason (at least 3 characters).");
      return;
    }
    setLocalError(null);
    onConfirm(reason.trim());
  };

  return (
    <ModalDialog open={open} title={title} onClose={submitting ? () => {} : onCancel}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <p className="text-sm text-slate-300 leading-relaxed">{description}</p>

        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            {reasonLabel} {requireReason ? <span className="text-bear-300">*</span> : "(optional)"}
          </label>
          <textarea
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={reasonPlaceholder}
            disabled={submitting}
            className="w-full rounded-xl border border-white/10 bg-ink-850 px-3 py-2 text-xs text-white placeholder:text-slate-500 outline-none focus:border-gold-400"
          />
          {localError && (
            <p className="text-xs text-bear-300 mt-1">{localError}</p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-white/[0.06]">
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            className="btn-secondary px-4 py-2 text-xs cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition cursor-pointer disabled:opacity-50 ${
              variant === "danger"
                ? "bg-bear-500 hover:bg-bear-400 text-white"
                : "bg-gradient-to-b from-gold-300 to-gold-500 text-ink-950 hover:brightness-110"
            }`}
          >
            {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{confirmLabel}</span>
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}

export function PaginationBar({
  pagination,
  onPageChange,
  onPageSizeChange,
  loading = false,
}: {
  pagination: PaginationMeta;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  loading?: boolean;
}) {
  const start =
    pagination.total === 0 ? 0 : (pagination.page - 1) * pagination.pageSize + 1;
  const end = Math.min(
    pagination.total,
    pagination.page * pagination.pageSize
  );

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-white/[0.06] px-4 py-3 text-xs text-slate-400">
      <div className="flex items-center gap-3 flex-wrap">
        <span className="tabular-nums">
          Showing <strong className="text-white">{start.toLocaleString()}</strong>–
          <strong className="text-white">{end.toLocaleString()}</strong> of{" "}
          <strong className="text-white">{pagination.total.toLocaleString()}</strong>
        </span>
        {onPageSizeChange && (
          <select
            aria-label="Rows per page"
            value={pagination.pageSize}
            disabled={loading}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            className="rounded-lg border border-white/10 bg-ink-850 px-2 py-1 text-xs text-slate-200 outline-none focus:border-gold-400"
          >
            {[10, 25, 50, 100].map((size) => (
              <option key={size} value={size}>
                {size} / page
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={loading || pagination.page <= 1}
          onClick={() => onPageChange(pagination.page - 1)}
          className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/[0.08] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          Prev
        </button>
        <span className="px-2 tabular-nums text-slate-300">
          Page <strong>{pagination.page}</strong> / {pagination.totalPages}
        </span>
        <button
          type="button"
          disabled={loading || pagination.page >= pagination.totalPages}
          onClick={() => onPageChange(pagination.page + 1)}
          className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/[0.08] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
        >
          Next
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

export function TableSkeleton({
  rows = 6,
  cols = 6,
}: {
  rows?: number;
  cols?: number;
}) {
  return (
    <div className="p-4 space-y-3">
      {Array.from({ length: rows }).map((_, rIdx) => (
        <div
          key={rIdx}
          className="grid gap-3"
          style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: cols }).map((__, cIdx) => (
            <div key={cIdx} className="skeleton h-6 rounded-md" />
          ))}
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center py-12 px-4 text-center space-y-2.5">
      <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-white/[0.03] text-slate-400">
        <Inbox className="w-5 h-5" />
      </div>
      <h3 className="text-sm font-semibold text-white">{title}</h3>
      <p className="text-xs text-slate-400 max-w-sm">{description}</p>
      {action && <div className="pt-2">{action}</div>}
    </div>
  );
}

export function ErrorBanner({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="rounded-xl border border-bear-400/35 bg-bear-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex items-start gap-2.5 text-xs text-bear-200">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-bear-300" />
        <span>{message}</span>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1.5 rounded-lg border border-bear-400/40 bg-bear-500/20 px-3 py-1.5 text-xs font-semibold text-white hover:bg-bear-500/30 transition cursor-pointer shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Retry
        </button>
      )}
    </div>
  );
}

export function ExportButtons({
  resource,
  onResult,
}: {
  resource: "users" | "payments" | "subscriptions" | "referrals" | "audit-logs";
  onResult?: (feedback: FeedbackBanner) => void;
}) {
  const [exporting, setExporting] = useState<"csv" | "json" | null>(null);

  const handleExport = async (format: "csv" | "json") => {
    setExporting(format);
    try {
      const res = await downloadAdminExport(resource, format, 2000);
      onResult?.({
        type: "success",
        text: `Exported ${res.rowCount.toLocaleString()} ${resource} record(s) to ${res.filename}.`,
      });
    } catch (err) {
      onResult?.({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to export data.",
      });
    } finally {
      setExporting(null);
    }
  };

  return (
    <div className="inline-flex items-center gap-1.5">
      <button
        type="button"
        disabled={exporting !== null}
        onClick={() => handleExport("csv")}
        className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:border-gold-400/40 hover:text-gold-200 transition cursor-pointer disabled:opacity-50"
      >
        {exporting === "csv" ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
        ) : (
          <Download className="w-3.5 h-3.5" />
        )}
        CSV
      </button>
      <button
        type="button"
        disabled={exporting !== null}
        onClick={() => handleExport("json")}
        className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:border-gold-400/40 hover:text-gold-200 transition cursor-pointer disabled:opacity-50"
      >
        {exporting === "json" ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
        ) : (
          <Download className="w-3.5 h-3.5" />
        )}
        JSON
      </button>
    </div>
  );
}

export function SparkBarChart({
  title,
  subtitle,
  data,
  valueFormatter = (v) => v.toLocaleString(),
  barClass = "from-gold-400 to-gold-300",
}: {
  title: string;
  subtitle?: string;
  data: Array<{ label: string; value: number; secondary?: string }>;
  valueFormatter?: (val: number) => string;
  barClass?: string;
}) {
  const maxVal = data.reduce((m, d) => Math.max(m, d.value), 0);
  const totalVal = data.reduce((s, d) => s + d.value, 0);

  return (
    <div className="card p-4 sm:p-5 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-white">{title}</h3>
          {subtitle && (
            <p className="text-[11px] text-slate-400 mt-0.5">{subtitle}</p>
          )}
        </div>
        <div className="text-right">
          <div className="font-mono text-base font-bold text-white tabular-nums">
            {valueFormatter(totalVal)}
          </div>
          <div className="text-[10px] uppercase tracking-wider text-slate-400">
            Period Total
          </div>
        </div>
      </div>

      {data.length === 0 ? (
        <div className="h-36 flex items-center justify-center rounded-xl border border-white/[0.05] bg-ink-950/60 text-xs text-slate-500">
          No database records in selected time window.
        </div>
      ) : (
        <div className="space-y-2">
          <div className="h-36 flex items-end gap-1.5 rounded-xl border border-white/[0.05] bg-ink-950/60 px-3 pt-4 pb-2">
            {data.map((d) => {
              const heightPct =
                maxVal > 0 ? Math.max(4, Math.round((d.value / maxVal) * 100)) : 4;
              return (
                <div
                  key={d.label}
                  className="group relative flex-1 h-full flex flex-col justify-end items-center min-w-[6px]"
                >
                  <div
                    className={`w-full rounded-t bg-gradient-to-t ${barClass} opacity-85 group-hover:opacity-100 transition-all`}
                    style={{ height: `${heightPct}%` }}
                    title={`${d.label}: ${valueFormatter(d.value)}${
                      d.secondary ? ` (${d.secondary})` : ""
                    }`}
                  />
                  <div className="pointer-events-none absolute -top-8 left-1/2 -translate-x-1/2 z-20 hidden group-hover:block whitespace-nowrap rounded-md border border-white/15 bg-ink-800 px-2 py-1 text-[10px] font-mono text-white shadow-lg">
                    {d.label}: {valueFormatter(d.value)}
                    {d.secondary ? ` · ${d.secondary}` : ""}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 px-1">
            <span>{data[0]?.label}</span>
            <span>{data[Math.floor(data.length / 2)]?.label}</span>
            <span>{data[data.length - 1]?.label}</span>
          </div>
        </div>
      )}
    </div>
  );
}
