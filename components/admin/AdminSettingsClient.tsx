"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, RefreshCw, RotateCcw, Save, Settings } from "lucide-react";
import { adminFetch, formatDateTime } from "@/components/admin/admin-api";
import {
  AdminToastBanner,
  ErrorBanner,
  FeedbackBanner,
  TableSkeleton,
} from "@/components/admin/AdminPrimitives";

interface SystemSettingItem {
  key: string;
  value: string;
  valueType: "STRING" | "NUMBER" | "BOOLEAN" | "JSON";
  category: string;
  label: string;
  description: string | null;
  isPublic: boolean;
  updatedAt: string;
}

export function AdminSettingsClient() {
  const [settings, setSettings] = useState<SystemSettingItem[]>([]);
  const [draftValues, setDraftValues] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<FeedbackBanner | null>(null);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminFetch<SystemSettingItem[]>("/api/admin/settings");
      setSettings(res.data);
      const nextDraft: Record<string, string> = {};
      for (const s of res.data) {
        nextDraft[s.key] = s.value;
      }
      setDraftValues(nextDraft);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load system settings."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const changedEntries = useMemo(() => {
    return settings
      .filter((s) => (draftValues[s.key] ?? "") !== s.value)
      .map((s) => ({ key: s.key, value: draftValues[s.key] ?? "" }));
  }, [settings, draftValues]);

  const groupedSettings = useMemo(() => {
    const groups: Record<string, SystemSettingItem[]> = {};
    for (const s of settings) {
      if (!groups[s.category]) groups[s.category] = [];
      groups[s.category].push(s);
    }
    return Object.entries(groups);
  }, [settings]);

  const handleResetUnsaved = () => {
    const resetMap: Record<string, string> = {};
    for (const s of settings) resetMap[s.key] = s.value;
    setDraftValues(resetMap);
    setReason("");
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (changedEntries.length === 0) return;
    setSaving(true);
    setFeedback(null);
    try {
      await adminFetch("/api/admin/settings", {
        method: "PATCH",
        body: {
          settings: changedEntries,
          reason: reason.trim() || undefined,
        },
      });
      setReason("");
      setFeedback({
        type: "success",
        text: `Saved ${changedEntries.length} configuration setting(s) to PostgreSQL and recorded audit log.`,
      });
      await loadSettings();
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to save settings.",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-white">
            System Configuration &amp; Settings
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Database-backed platform configuration validated by type and tracked in the immutable audit trail.
          </p>
        </div>

        <button
          type="button"
          onClick={loadSettings}
          disabled={loading}
          className="btn-secondary px-3 py-2 text-xs cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Reload
        </button>
      </div>

      <AdminToastBanner feedback={feedback} onDismiss={() => setFeedback(null)} />
      {error && <ErrorBanner message={error} onRetry={loadSettings} />}

      {loading && settings.length === 0 ? (
        <div className="card">
          <TableSkeleton rows={6} cols={2} />
        </div>
      ) : (
        <form onSubmit={handleSave} className="space-y-6">
          {groupedSettings.map(([category, items]) => (
            <div key={category} className="card overflow-hidden">
              <div className="border-b border-white/[0.06] bg-ink-850 px-5 py-3.5 flex items-center gap-2">
                <Settings className="h-4 w-4 text-gold-300" />
                <h2 className="text-xs font-bold uppercase tracking-wider text-white">
                  {category} Settings
                </h2>
              </div>

              <div className="divide-y divide-white/[0.05]">
                {items.map((item) => {
                  const val = draftValues[item.key] ?? "";
                  const isDirty = val !== item.value;

                  return (
                    <div
                      key={item.key}
                      className={`p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-4 items-center ${
                        isDirty ? "bg-gold-500/[0.04]" : ""
                      }`}
                    >
                      <div className="lg:col-span-6 space-y-0.5">
                        <div className="flex items-center gap-2">
                          <label
                            htmlFor={`setting-${item.key}`}
                            className="text-xs font-semibold text-white"
                          >
                            {item.label}
                          </label>
                          {isDirty && (
                            <span className="rounded bg-gold-400/20 px-1.5 py-0.5 text-[9px] font-bold uppercase text-gold-200">
                              Modified
                            </span>
                          )}
                        </div>
                        {item.description && (
                          <p className="text-[11px] text-slate-400">
                            {item.description}
                          </p>
                        )}
                        <div className="text-[10px] font-mono text-slate-500">
                          {item.key} · Updated {formatDateTime(item.updatedAt)}
                        </div>
                      </div>

                      <div className="lg:col-span-6">
                        {item.valueType === "BOOLEAN" ? (
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              id={`setting-${item.key}`}
                              onClick={() =>
                                setDraftValues((prev) => ({
                                  ...prev,
                                  [item.key]: val === "true" ? "false" : "true",
                                }))
                              }
                              className={`relative inline-flex h-6 w-11 items-center rounded-full transition cursor-pointer ${
                                val === "true" ? "bg-gold-400" : "bg-ink-700"
                              }`}
                            >
                              <span
                                className={`inline-block h-4 w-4 transform rounded-full bg-ink-950 transition ${
                                  val === "true" ? "translate-x-6" : "translate-x-1"
                                }`}
                              />
                            </button>
                            <span className="font-mono text-xs text-slate-200">
                              {val === "true" ? "ENABLED (true)" : "DISABLED (false)"}
                            </span>
                          </div>
                        ) : (
                          <input
                            id={`setting-${item.key}`}
                            type={item.valueType === "NUMBER" ? "number" : "text"}
                            step={item.valueType === "NUMBER" ? "any" : undefined}
                            value={val}
                            onChange={(e) =>
                              setDraftValues((prev) => ({
                                ...prev,
                                [item.key]: e.target.value,
                              }))
                            }
                            className="input text-xs py-2 font-mono"
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}

          {/* Sticky Save Bar */}
          <div className="card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-gold-400/25">
            <div className="flex-1 max-w-md">
              <input
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Optional audit reason for settings change..."
                disabled={changedEntries.length === 0 || saving}
                className="input text-xs py-2"
              />
            </div>

            <div className="flex items-center gap-2.5">
              <span className="text-xs text-slate-400 font-mono">
                {changedEntries.length} unsaved change
                {changedEntries.length === 1 ? "" : "s"}
              </span>
              <button
                type="button"
                disabled={changedEntries.length === 0 || saving}
                onClick={handleResetUnsaved}
                className="btn-secondary px-3 py-2 text-xs cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </button>
              <button
                type="submit"
                disabled={changedEntries.length === 0 || saving}
                className="btn-primary px-4 py-2 text-xs cursor-pointer"
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                Save Changes
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}
