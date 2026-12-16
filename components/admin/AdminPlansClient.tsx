"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Check,
  Edit3,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { adminFetch, formatUsd } from "@/components/admin/admin-api";
import {
  AdminToastBanner,
  ConfirmModal,
  EmptyState,
  ErrorBanner,
  FeedbackBanner,
  ModalDialog,
  StatusBadge,
  TableSkeleton,
} from "@/components/admin/AdminPrimitives";

interface PlanItem {
  id: string;
  name: string;
  priceUsd: number;
  billingInterval: "day" | "week" | "month" | "year";
  features: string[];
  active: boolean;
  totalSubscriptions: number;
  activeSubscriptions: number;
  updatedAt: string;
}

export function AdminPlansClient() {
  const [plans, setPlans] = useState<PlanItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<FeedbackBanner | null>(null);

  // Create / Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<PlanItem | null>(null);
  const [planId, setPlanId] = useState("");
  const [name, setName] = useState("");
  const [priceUsd, setPriceUsd] = useState("48");
  const [interval, setInterval] = useState<"day" | "week" | "month" | "year">(
    "month"
  );
  const [featuresText, setFeaturesText] = useState("");
  const [active, setActive] = useState(true);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  // Delete Confirmation
  const [deletingPlan, setDeletingPlan] = useState<PlanItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadPlans = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminFetch<PlanItem[]>("/api/admin/plans");
      setPlans(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load plans.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPlans();
  }, [loadPlans]);

  const openCreateModal = () => {
    setEditingPlan(null);
    setPlanId("");
    setName("");
    setPriceUsd("48");
    setInterval("month");
    setFeaturesText("Full zero-delay market telemetry\nLive liquidation pools");
    setActive(true);
    setReason("");
    setModalOpen(true);
  };

  const openEditModal = (plan: PlanItem) => {
    setEditingPlan(plan);
    setPlanId(plan.id);
    setName(plan.name);
    setPriceUsd(String(plan.priceUsd));
    setInterval(plan.billingInterval);
    setFeaturesText(plan.features.join("\n"));
    setActive(plan.active);
    setReason("");
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const parsedPrice = Number.parseFloat(priceUsd);
      if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
        throw new Error("Price must be a positive number.");
      }
      const features = featuresText
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean);

      if (editingPlan) {
        await adminFetch(`/api/admin/plans/${encodeURIComponent(editingPlan.id)}`, {
          method: "PATCH",
          body: {
            name: name.trim(),
            priceUsd: parsedPrice,
            billingInterval: interval,
            features,
            active,
            reason: reason.trim() || undefined,
          },
        });
        setFeedback({
          type: "success",
          text: `Updated plan '${name.trim()}' successfully.`,
        });
      } else {
        await adminFetch("/api/admin/plans", {
          method: "POST",
          body: {
            ...(planId.trim() ? { id: planId.trim().toLowerCase() } : {}),
            name: name.trim(),
            priceUsd: parsedPrice,
            billingInterval: interval,
            features,
            active,
            reason: reason.trim() || undefined,
          },
        });
        setFeedback({
          type: "success",
          text: `Created new plan '${name.trim()}' successfully.`,
        });
      }

      setModalOpen(false);
      await loadPlans();
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to save plan.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (auditReason: string) => {
    if (!deletingPlan) return;
    setDeleting(true);
    setFeedback(null);
    try {
      await adminFetch(`/api/admin/plans/${encodeURIComponent(deletingPlan.id)}`, {
        method: "DELETE",
        body: auditReason ? { reason: auditReason } : {},
      });
      setFeedback({
        type: "success",
        text: `Deleted unused plan '${deletingPlan.name}'.`,
      });
      setDeletingPlan(null);
      await loadPlans();
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to delete plan.",
      });
      setDeletingPlan(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-white">
            Subscription Plans &amp; Pricing
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Configure plan pricing, billing intervals, included features, and active availability in PostgreSQL.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadPlans}
            disabled={loading}
            className="btn-secondary px-3 py-2 text-xs cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="btn-primary px-4 py-2 text-xs cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            New Plan
          </button>
        </div>
      </div>

      <AdminToastBanner feedback={feedback} onDismiss={() => setFeedback(null)} />
      {error && <ErrorBanner message={error} onRetry={loadPlans} />}

      {loading && plans.length === 0 ? (
        <TableSkeleton rows={4} cols={3} />
      ) : plans.length === 0 ? (
        <div className="card">
          <EmptyState
            title="No subscription plans configured"
            description="Create your first pricing tier to start assigning subscriptions."
            action={
              <button
                type="button"
                onClick={openCreateModal}
                className="btn-primary px-4 py-2 text-xs cursor-pointer"
              >
                Create Plan
              </button>
            }
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {plans.map((plan) => (
            <div
              key={plan.id}
              className="card p-5 flex flex-col justify-between space-y-4"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <Layers className="h-4 w-4 text-gold-300" />
                      <h2 className="font-display text-base font-bold text-white">
                        {plan.name}
                      </h2>
                    </div>
                    <div className="font-mono text-[10px] text-slate-500 mt-0.5">
                      ID: {plan.id}
                    </div>
                  </div>
                  <StatusBadge
                    value={plan.active ? "ACTIVE" : "INACTIVE"}
                    label={plan.active ? "Active" : "Inactive"}
                  />
                </div>

                <div className="flex items-baseline gap-1.5 border-y border-white/[0.06] py-3">
                  <span className="font-display text-3xl font-extrabold text-gold-300 tabular-nums">
                    {formatUsd(plan.priceUsd)}
                  </span>
                  <span className="text-xs text-slate-400">
                    / {plan.billingInterval}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-center text-[11px]">
                  <div className="rounded-lg bg-ink-950/60 border border-white/[0.05] p-2">
                    <div className="font-mono font-bold text-bull-300 text-sm">
                      {plan.activeSubscriptions}
                    </div>
                    <div className="text-slate-400">Active Pro</div>
                  </div>
                  <div className="rounded-lg bg-ink-950/60 border border-white/[0.05] p-2">
                    <div className="font-mono font-bold text-white text-sm">
                      {plan.totalSubscriptions}
                    </div>
                    <div className="text-slate-400">Total Linked</div>
                  </div>
                </div>

                <div className="space-y-1.5 pt-1">
                  {plan.features.length === 0 ? (
                    <p className="text-xs text-slate-500">No features listed.</p>
                  ) : (
                    plan.features.map((feat, idx) => (
                      <div
                        key={idx}
                        className="flex items-start gap-2 text-xs text-slate-300"
                      >
                        <Check className="h-3.5 w-3.5 text-bull-400 shrink-0 mt-0.5" />
                        <span>{feat}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-white/[0.06]">
                <button
                  type="button"
                  onClick={() => openEditModal(plan)}
                  className="flex-1 btn-secondary py-1.5 px-3 text-xs cursor-pointer"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  Edit Plan
                </button>
                <button
                  type="button"
                  onClick={() => setDeletingPlan(plan)}
                  title={
                    plan.totalSubscriptions > 0
                      ? "Plan has linked subscriptions — deactivate instead"
                      : "Delete unused plan"
                  }
                  className="rounded-xl border border-bear-400/30 bg-bear-500/10 p-2 text-bear-300 hover:bg-bear-500/20 transition cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create / Edit Plan Modal */}
      <ModalDialog
        open={modalOpen}
        title={editingPlan ? `Edit Plan: ${editingPlan.name}` : "Create Subscription Plan"}
        onClose={() => !saving && setModalOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-4 text-xs">
          {!editingPlan && (
            <div>
              <label className="label">
                Custom Plan Slug ID (optional, e.g., quarterly)
              </label>
              <input
                type="text"
                value={planId}
                onChange={(e) => setPlanId(e.target.value)}
                placeholder="Auto-generated CUID if blank"
                className="input text-xs py-2 font-mono"
              />
            </div>
          )}
          <div>
            <label className="label">Plan Name *</label>
            <input
              type="text"
              required
              minLength={2}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Quarterly Pro"
              className="input text-xs py-2"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Price (USD) *</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={priceUsd}
                onChange={(e) => setPriceUsd(e.target.value)}
                className="input text-xs py-2 font-mono"
              />
            </div>
            <div>
              <label className="label">Billing Interval *</label>
              <select
                value={interval}
                onChange={(e) => setInterval(e.target.value as any)}
                className="input text-xs py-2"
              >
                <option value="day">day</option>
                <option value="week">week</option>
                <option value="month">month</option>
                <option value="year">year</option>
              </select>
            </div>
          </div>
          <div>
            <label className="label">Included Features (one per line)</label>
            <textarea
              rows={5}
              value={featuresText}
              onChange={(e) => setFeaturesText(e.target.value)}
              className="input text-xs py-2"
            />
          </div>
          <label className="flex items-center gap-2 text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
              className="accent-gold-400"
            />
            <span>Plan is active and available</span>
          </label>
          <div>
            <label className="label">Audit Reason</label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Reason for pricing/plan update..."
              className="input text-xs py-2"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-white/[0.06]">
            <button
              type="button"
              disabled={saving}
              onClick={() => setModalOpen(false)}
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
              {editingPlan ? "Save Plan" : "Create Plan"}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Delete Plan Confirm */}
      <ConfirmModal
        open={Boolean(deletingPlan)}
        title="Delete Subscription Plan"
        description={
          deletingPlan
            ? `Delete '${deletingPlan.name}' (${deletingPlan.id})? Plans referenced by existing subscriptions are protected by the backend and must be deactivated instead.`
            : ""
        }
        confirmLabel="Delete Plan"
        variant="danger"
        submitting={deleting}
        onConfirm={handleDelete}
        onCancel={() => setDeletingPlan(null)}
      />
    </div>
  );
}
