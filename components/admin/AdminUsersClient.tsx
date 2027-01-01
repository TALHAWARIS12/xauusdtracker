"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Ban,
  Check,
  Copy,
  Eye,
  KeyRound,
  Loader2,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
} from "lucide-react";
import {
  adminFetch,
  formatDateShort,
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

interface UserListItem {
  id: string;
  email: string;
  role: "USER" | "ADMIN";
  status: "ACTIVE" | "SUSPENDED";
  lastLoginAt: string | null;
  suspendedAt: string | null;
  suspendedReason: string | null;
  createdAt: string;
  subscription: {
    id: string | null;
    planId: string | null;
    planName: string | null;
    rawStatus: string;
    effectiveStatus: "ACTIVE" | "EXPIRED" | "INACTIVE" | "CANCELED" | "SUSPENDED";
    source: string | null;
    currentPeriodEnd: string | null;
  };
  latestPayment: {
    id: string;
    provider: string;
    providerReference: string | null;
    amount: number;
    currency: string;
    status: string;
    createdAt: string;
  } | null;
  counts: {
    payments: number;
    referrals: number;
  };
  geo: {
    code: string;
    name: string;
    flag: string;
    region: string;
    verified: boolean;
  };
}

interface UserDetailResponse {
  id: string;
  email: string;
  role: "USER" | "ADMIN";
  status: "ACTIVE" | "SUSPENDED";
  tokenVersion: number;
  lastLoginAt: string | null;
  suspendedAt: string | null;
  suspendedReason: string | null;
  referralCode: string | null;
  referredByCode: string | null;
  createdAt: string;
  subscription: {
    id: string;
    planId: string | null;
    planName: string | null;
    priceUsd: number | null;
    billingInterval: string | null;
    rawStatus: string;
    effectiveStatus: string;
    source: string;
    currentPeriodEnd: string | null;
  } | null;
  payments: Array<{
    id: string;
    provider: string;
    providerReference: string | null;
    amount: number;
    currency: string;
    status: string;
    createdAt: string;
  }>;
  onboarding: {
    status: string;
    lastStep: number;
    version: number;
  } | null;
  referrals: Array<{ id: string; email: string; createdAt: string }>;
  auditTrail: Array<{
    id: string;
    adminEmail: string;
    action: string;
    reason: string;
    createdAt: string;
  }>;
}

interface PlanOption {
  id: string;
  name: string;
  priceUsd: number;
  billingInterval: string;
  active: boolean;
}

export function AdminUsersClient() {
  const [users, setUsers] = useState<UserListItem[]>([]);
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: 25,
    total: 0,
    totalPages: 1,
  });

  // Filters & sorting
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [subFilter, setSubFilter] = useState("ALL");
  const [sortBy, setSortBy] = useState<"createdAt" | "email" | "lastLoginAt">(
    "createdAt"
  );
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<FeedbackBanner | null>(null);

  // Create User Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [createEmail, setCreateEmail] = useState("");
  const [createPassword, setCreatePassword] = useState("");
  const [createRole, setCreateRole] = useState<"USER" | "ADMIN">("USER");
  const [createGrantDays, setCreateGrantDays] = useState("0");
  const [createPlanId, setCreatePlanId] = useState("monthly");
  const [createReason, setCreateReason] = useState("");
  const [creating, setCreating] = useState(false);
  const [generatedCreds, setGeneratedCreds] = useState<{
    email: string;
    password: string;
  } | null>(null);
  const [copiedPass, setCopiedPass] = useState(false);

  // Detail Modal
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailUser, setDetailUser] = useState<UserDetailResponse | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);

  // Subscription Management Modal
  const [subModalUser, setSubModalUser] = useState<UserListItem | null>(null);
  const [subAction, setSubAction] = useState<
    "GRANT" | "EXTEND" | "SET_EXPIRY" | "CANCEL" | "REVOKE"
  >("EXTEND");
  const [subPlanId, setSubPlanId] = useState("monthly");
  const [subDays, setSubDays] = useState("30");
  const [subExpiresAt, setSubExpiresAt] = useState("");
  const [subReason, setSubReason] = useState("");
  const [subSaving, setSubSaving] = useState(false);

  // Reset Password Modal
  const [resetUser, setResetUser] = useState<UserListItem | null>(null);
  const [resetCustomPass, setResetCustomPass] = useState("");
  const [resetReason, setResetReason] = useState("");
  const [resetting, setResetting] = useState(false);
  const [resetModalError, setResetModalError] = useState<string | null>(null);
  const [resetModalResult, setResetModalResult] = useState<{
    email: string;
    password: string;
  } | null>(null);

  // Confirmation Modal (Suspend/Activate, Role Change, Delete)
  const [confirmState, setConfirmState] = useState<{
    kind: "SUSPEND" | "ACTIVATE" | "PROMOTE" | "DEMOTE" | "DELETE";
    user: UserListItem;
  } | null>(null);
  const [confirmSubmitting, setConfirmSubmitting] = useState(false);

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setPage(1);
      setSearch(searchInput.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const loadPlans = useCallback(async () => {
    try {
      const res = await adminFetch<PlanOption[]>("/api/admin/plans");
      setPlans(res.data);
    } catch {
      // Non-blocking for user directory
    }
  }, []);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        role: roleFilter,
        status: statusFilter,
        subscription: subFilter,
        sortBy,
        sortDir,
      });
      if (search) qs.set("search", search);

      const res = await adminFetch<
        UserListItem[],
        { pagination: PaginationMeta }
      >(`/api/admin/users?${qs.toString()}`);

      setUsers(res.data);
      if (res.meta?.pagination) {
        setPagination(res.meta.pagination);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load user directory."
      );
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, roleFilter, statusFilter, subFilter, sortBy, sortDir, search]);

  useEffect(() => {
    loadPlans();
  }, [loadPlans]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const openUserDetail = async (userId: string) => {
    setDetailOpen(true);
    setDetailLoading(true);
    setDetailError(null);
    setDetailUser(null);
    try {
      const res = await adminFetch<UserDetailResponse>(
        `/api/admin/users/${encodeURIComponent(userId)}`
      );
      setDetailUser(res.data);
    } catch (err) {
      setDetailError(
        err instanceof Error ? err.message : "Failed to load user details."
      );
    } finally {
      setDetailLoading(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setFeedback(null);
    try {
      const grantDaysNum = Number.parseInt(createGrantDays, 10) || 0;
      const res = await adminFetch<{
        id: string;
        email: string;
        temporaryPassword?: string;
      }>("/api/admin/users", {
        method: "POST",
        body: {
          email: createEmail.trim(),
          ...(createPassword.trim() ? { password: createPassword.trim() } : {}),
          role: createRole,
          ...(grantDaysNum > 0
            ? { grantDays: grantDaysNum, planId: createPlanId }
            : {}),
          ...(createReason.trim() ? { reason: createReason.trim() } : {}),
        },
      });

      setCreateOpen(false);
      setCreateEmail("");
      setCreatePassword("");
      setCreateGrantDays("0");
      setCreateReason("");

      if (res.data.temporaryPassword) {
        setGeneratedCreds({
          email: res.data.email,
          password: res.data.temporaryPassword,
        });
      }
      setFeedback({
        type: "success",
        text: `Account created for ${res.data.email}.`,
      });
      await loadUsers();
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to create user.",
      });
    } finally {
      setCreating(false);
    }
  };

  const handleManageSubscription = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subModalUser) return;
    setSubSaving(true);
    setFeedback(null);

    try {
      const payload: Record<string, unknown> = {
        action: subAction,
        ...(subReason.trim() ? { reason: subReason.trim() } : {}),
      };
      if (subAction === "GRANT" || subAction === "EXTEND") {
        payload.planId = subPlanId;
        payload.durationDays = Number.parseInt(subDays, 10) || 30;
      } else if (subAction === "SET_EXPIRY") {
        if (!subExpiresAt) {
          throw new Error("Please select a future expiry date and time.");
        }
        payload.planId = subPlanId;
        payload.expiresAt = new Date(subExpiresAt).toISOString();
      }

      await adminFetch(
        `/api/admin/users/${encodeURIComponent(subModalUser.id)}/subscription`,
        { method: "POST", body: payload }
      );

      setFeedback({
        type: "success",
        text: `Subscription updated (${subAction}) for ${subModalUser.email}.`,
      });
      setSubModalUser(null);
      setSubReason("");
      await loadUsers();
    } catch (err) {
      setFeedback({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Failed to update subscription.",
      });
    } finally {
      setSubSaving(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetUser) return;

    const trimmedCustom = resetCustomPass.trim();
    if (
      trimmedCustom.length > 0 &&
      (trimmedCustom.length < 8 || trimmedCustom.length > 72)
    ) {
      setResetModalError(
        "Custom password must be between 8 and 72 characters (or leave blank to auto-generate)."
      );
      return;
    }

    setResetting(true);
    setResetModalError(null);
    setFeedback(null);
    try {
      const res = await adminFetch<{ newPassword: string; email: string }>(
        `/api/admin/users/${encodeURIComponent(resetUser.id)}/reset-password`,
        {
          method: "POST",
          body: {
            customPassword: trimmedCustom,
            reason: resetReason.trim() || undefined,
          },
        }
      );

      const creds = {
        email: res.data.email,
        password: res.data.newPassword,
      };
      setGeneratedCreds(creds);
      setResetModalResult(creds);
      setResetCustomPass("");
      setResetReason("");
      setFeedback({
        type: "success",
        text: `Password reset for ${res.data.email} and all active sessions revoked.`,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to reset password.";
      setResetModalError(message);
      setFeedback({
        type: "error",
        text: message,
      });
    } finally {
      setResetting(false);
    }
  };

  const handleConfirmAction = async (reason: string) => {
    if (!confirmState) return;
    setConfirmSubmitting(true);
    setFeedback(null);
    const { kind, user } = confirmState;

    try {
      if (kind === "DELETE") {
        await adminFetch(`/api/admin/users/${encodeURIComponent(user.id)}`, {
          method: "DELETE",
          body: reason ? { reason } : {},
        });
        setFeedback({
          type: "success",
          text: `Deleted user account ${user.email}.`,
        });
      } else {
        const body =
          kind === "SUSPEND"
            ? { status: "SUSPENDED", reason: reason || undefined }
            : kind === "ACTIVATE"
            ? { status: "ACTIVE", reason: reason || undefined }
            : kind === "PROMOTE"
            ? { role: "ADMIN", reason: reason || undefined }
            : { role: "USER", reason: reason || undefined };

        await adminFetch(`/api/admin/users/${encodeURIComponent(user.id)}`, {
          method: "PATCH",
          body,
        });
        setFeedback({
          type: "success",
          text: `Updated ${user.email} (${kind.toLowerCase()}) and invalidated active sessions.`,
        });
      }
      setConfirmState(null);
      await loadUsers();
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Administrative action failed.",
      });
      setConfirmState(null);
    } finally {
      setConfirmSubmitting(false);
    }
  };

  const copyText = (text: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(text).catch(() => null);
      setCopiedPass(true);
      setTimeout(() => setCopiedPass(false), 2000);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-white">
            Users &amp; Access Directory
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Server-paginated operator management with live role, suspension, passkey reset, and VIP subscription controls.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <ExportButtons resource="users" onResult={setFeedback} />
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="btn-primary px-4 py-2 text-xs cursor-pointer"
          >
            <UserPlus className="h-3.5 w-3.5" />
            Create User
          </button>
        </div>
      </div>

      <AdminToastBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

      {/* Generated Credentials Callout */}
      {generatedCreds && (
        <div className="rounded-xl border border-gold-400/40 bg-gold-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs space-y-1">
            <div className="font-semibold text-gold-200">
              One-Time Credentials for {generatedCreds.email}
            </div>
            <div className="font-mono text-white bg-ink-950/80 border border-white/10 rounded-lg px-3 py-1.5 inline-block select-all">
              {generatedCreds.password}
            </div>
            <p className="text-[11px] text-slate-400">
              Copy and deliver securely. This plaintext password will not be shown again.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => copyText(generatedCreds.password)}
              className="btn-secondary px-3 py-1.5 text-xs cursor-pointer"
            >
              {copiedPass ? (
                <>
                  <Check className="h-3.5 w-3.5 text-bull-300" /> Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" /> Copy
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => setGeneratedCreds(null)}
              className="btn-ghost text-xs cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Search, Filter & Sort Toolbar */}
      <div className="card p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="relative md:col-span-4">
            <Search className="h-4 w-4 text-slate-500 absolute left-3 top-2.5 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search email, user ID, or referral code..."
              className="w-full rounded-xl border border-white/10 bg-ink-850 pl-9 pr-3 py-2 text-xs text-white placeholder:text-slate-500 outline-none focus:border-gold-400"
            />
          </div>

          <select
            aria-label="Filter by role"
            value={roleFilter}
            onChange={(e) => {
              setPage(1);
              setRoleFilter(e.target.value);
            }}
            className="md:col-span-2 rounded-xl border border-white/10 bg-ink-850 px-3 py-2 text-xs text-slate-200 outline-none focus:border-gold-400"
          >
            <option value="ALL">All Roles</option>
            <option value="USER">Users</option>
            <option value="ADMIN">Admins</option>
          </select>

          <select
            aria-label="Filter by account status"
            value={statusFilter}
            onChange={(e) => {
              setPage(1);
              setStatusFilter(e.target.value);
            }}
            className="md:col-span-2 rounded-xl border border-white/10 bg-ink-850 px-3 py-2 text-xs text-slate-200 outline-none focus:border-gold-400"
          >
            <option value="ALL">All Accounts</option>
            <option value="ACTIVE">Active Accounts</option>
            <option value="SUSPENDED">Suspended</option>
          </select>

          <select
            aria-label="Filter by subscription status"
            value={subFilter}
            onChange={(e) => {
              setPage(1);
              setSubFilter(e.target.value);
            }}
            className="md:col-span-2 rounded-xl border border-white/10 bg-ink-850 px-3 py-2 text-xs text-slate-200 outline-none focus:border-gold-400"
          >
            <option value="ALL">All Subscriptions</option>
            <option value="ACTIVE">Active Pro</option>
            <option value="EXPIRED">Expired Overdue</option>
            <option value="INACTIVE">Inactive / Free</option>
            <option value="CANCELED">Canceled</option>
            <option value="MANUAL">Manual VIP</option>
          </select>

          <div className="md:col-span-2 flex items-center gap-1.5">
            <select
              aria-label="Sort users"
              value={`${sortBy}:${sortDir}`}
              onChange={(e) => {
                const [by, dir] = e.target.value.split(":") as [
                  "createdAt" | "email" | "lastLoginAt",
                  "asc" | "desc"
                ];
                setSortBy(by);
                setSortDir(dir);
                setPage(1);
              }}
              className="flex-1 rounded-xl border border-white/10 bg-ink-850 px-2.5 py-2 text-xs text-slate-200 outline-none focus:border-gold-400"
            >
              <option value="createdAt:desc">Newest</option>
              <option value="createdAt:asc">Oldest</option>
              <option value="email:asc">Email A–Z</option>
              <option value="lastLoginAt:desc">Recent Login</option>
            </select>
            <button
              type="button"
              onClick={loadUsers}
              disabled={loading}
              aria-label="Refresh users"
              className="rounded-xl border border-white/10 bg-ink-850 p-2 text-slate-300 hover:text-white cursor-pointer"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadUsers} />}

      {/* Users Table */}
      <div className="card overflow-hidden">
        {loading && users.length === 0 ? (
          <TableSkeleton rows={8} cols={7} />
        ) : users.length === 0 ? (
          <EmptyState
            title="No matching user accounts"
            description="Adjust your search query or status filters to view matching operators."
            action={
              <button
                type="button"
                onClick={() => {
                  setSearchInput("");
                  setRoleFilter("ALL");
                  setStatusFilter("ALL");
                  setSubFilter("ALL");
                  setPage(1);
                }}
                className="btn-secondary px-3 py-1.5 text-xs cursor-pointer"
              >
                Clear Filters
              </button>
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/[0.06] text-slate-400 uppercase text-[10px] tracking-wider bg-ink-950/40">
                    <th className="px-4 py-3">Account &amp; Origin</th>
                    <th className="px-4 py-3">Role / Status</th>
                    <th className="px-4 py-3">Subscription</th>
                    <th className="px-4 py-3">Expiry</th>
                    <th className="px-4 py-3">Last Login</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {users.map((u) => (
                    <tr
                      key={u.id}
                      className="hover:bg-white/[0.02] transition-colors"
                    >
                      <td className="px-4 py-3">
                        <div className="font-semibold text-white">{u.email}</div>
                        <div className="text-[10px] font-mono text-slate-500 flex items-center gap-2 mt-0.5">
                          <span>{u.id.slice(0, 12)}…</span>
                          <span>
                            {u.geo.flag} {u.geo.name}
                          </span>
                          <span>· Joined {formatDateShort(u.createdAt)}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <StatusBadge value={u.role} />
                          <StatusBadge value={u.status} />
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <StatusBadge value={u.subscription.effectiveStatus} />
                          {u.subscription.source && (
                            <span className="text-[10px] font-mono text-slate-400">
                              {u.subscription.source}
                            </span>
                          )}
                        </div>
                        {u.subscription.planName && (
                          <div className="text-[10px] text-slate-500 mt-0.5">
                            {u.subscription.planName}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-300 tabular-nums whitespace-nowrap">
                        {formatDateShort(u.subscription.currentPeriodEnd)}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-400 whitespace-nowrap">
                        {u.lastLoginAt ? (
                          formatDateShort(u.lastLoginAt)
                        ) : u.subscription.effectiveStatus === "ACTIVE" ? (
                          <span
                            className="text-gold-300"
                            title="Pro subscription is active, but user has not signed into this account yet"
                          >
                            Never (not signed in)
                          </span>
                        ) : (
                          "Never"
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1 flex-wrap justify-end">
                          <button
                            type="button"
                            onClick={() => openUserDetail(u.id)}
                            title="Inspect user profile & history"
                            className="rounded-lg border border-white/10 bg-white/[0.03] p-1.5 text-slate-300 hover:border-gold-400/40 hover:text-white transition cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setSubModalUser(u);
                              setSubAction(
                                u.subscription.effectiveStatus === "ACTIVE"
                                  ? "EXTEND"
                                  : "GRANT"
                              );
                              setSubPlanId(u.subscription.planId || "monthly");
                              setSubDays("30");
                              setSubReason("");
                            }}
                            title="Manage subscription (Grant / Extend / Revoke)"
                            className="rounded-lg border border-gold-400/30 bg-gold-400/10 px-2 py-1 text-[10px] font-bold text-gold-200 hover:bg-gold-400/20 transition inline-flex items-center gap-1 cursor-pointer"
                          >
                            <ShieldCheck className="h-3 w-3" />
                            Access
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setResetUser(u);
                              setResetCustomPass("");
                              setResetReason("");
                              setResetModalError(null);
                              setResetModalResult(null);
                            }}
                            title="Reset passkey & revoke active sessions"
                            className="rounded-lg border border-white/10 bg-white/[0.03] p-1.5 text-slate-300 hover:border-gold-400/40 hover:text-gold-200 transition cursor-pointer"
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              setConfirmState({
                                kind: u.role === "ADMIN" ? "DEMOTE" : "PROMOTE",
                                user: u,
                              })
                            }
                            title={
                              u.role === "ADMIN"
                                ? "Demote to USER"
                                : "Promote to ADMIN"
                            }
                            className="rounded-lg border border-white/10 bg-white/[0.03] p-1.5 text-slate-300 hover:border-gold-400/40 hover:text-gold-200 transition cursor-pointer"
                          >
                            <Shield className="h-3.5 w-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              setConfirmState({
                                kind:
                                  u.status === "ACTIVE" ? "SUSPEND" : "ACTIVATE",
                                user: u,
                              })
                            }
                            title={
                              u.status === "ACTIVE"
                                ? "Suspend account"
                                : "Reactivate account"
                            }
                            className={`rounded-lg border p-1.5 transition cursor-pointer ${
                              u.status === "ACTIVE"
                                ? "border-bear-400/25 bg-bear-500/10 text-bear-300 hover:bg-bear-500/20"
                                : "border-bull-400/25 bg-bull-500/10 text-bull-300 hover:bg-bull-500/20"
                            }`}
                          >
                            {u.status === "ACTIVE" ? (
                              <Ban className="h-3.5 w-3.5" />
                            ) : (
                              <UserCheck className="h-3.5 w-3.5" />
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              setConfirmState({ kind: "DELETE", user: u })
                            }
                            title="Delete non-paying user account"
                            className="rounded-lg border border-white/10 bg-white/[0.02] p-1.5 text-slate-400 hover:border-bear-400/40 hover:text-bear-300 transition cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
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

      {/* Create User Modal */}
      <ModalDialog
        open={createOpen}
        title="Create Operator Account"
        subtitle="Creates a user in PostgreSQL with optional immediate VIP clearance."
        onClose={() => !creating && setCreateOpen(false)}
      >
        <form onSubmit={handleCreateUser} className="space-y-4 text-xs">
          <div>
            <label className="label">Email Address *</label>
            <input
              type="email"
              required
              value={createEmail}
              onChange={(e) => setCreateEmail(e.target.value)}
              placeholder="operator@example.com"
              className="input text-xs py-2"
            />
          </div>
          <div>
            <label className="label">
              Initial Password (leave blank to auto-generate strong passkey)
            </label>
            <input
              type="text"
              minLength={8}
              maxLength={72}
              value={createPassword}
              onChange={(e) => setCreatePassword(e.target.value)}
              placeholder="Auto-generated if empty (min 8 chars)"
              className="input text-xs py-2 font-mono"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Role</label>
              <select
                value={createRole}
                onChange={(e) => setCreateRole(e.target.value as "USER" | "ADMIN")}
                className="input text-xs py-2"
              >
                <option value="USER">USER</option>
                <option value="ADMIN">ADMIN</option>
              </select>
            </div>
            <div>
              <label className="label">Initial VIP Grant (Days)</label>
              <input
                type="number"
                min={0}
                max={3650}
                value={createGrantDays}
                onChange={(e) => setCreateGrantDays(e.target.value)}
                className="input text-xs py-2 font-mono"
              />
            </div>
          </div>
          {Number(createGrantDays) > 0 && (
            <div>
              <label className="label">Assigned Plan</label>
              <select
                value={createPlanId}
                onChange={(e) => setCreatePlanId(e.target.value)}
                className="input text-xs py-2"
              >
                {plans.length === 0 ? (
                  <>
                    <option value="monthly">Monthly Pro</option>
                    <option value="yearly">Yearly Pro</option>
                  </>
                ) : (
                  plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({formatUsd(p.priceUsd)}/{p.billingInterval})
                    </option>
                  ))
                )}
              </select>
            </div>
          )}
          <div>
            <label className="label">Audit Reason</label>
            <input
              type="text"
              value={createReason}
              onChange={(e) => setCreateReason(e.target.value)}
              placeholder="e.g., VIP onboarding or institutional seat"
              className="input text-xs py-2"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-white/[0.06]">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              disabled={creating}
              className="btn-secondary px-4 py-2 text-xs cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="btn-primary px-4 py-2 text-xs cursor-pointer"
            >
              {creating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Create Account
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* User Detail Inspection Modal */}
      <ModalDialog
        open={detailOpen}
        title={detailUser ? detailUser.email : "Operator Details"}
        subtitle={detailUser ? `UID: ${detailUser.id}` : "Loading account record..."}
        onClose={() => setDetailOpen(false)}
        maxWidth="max-w-2xl"
      >
        {detailLoading ? (
          <TableSkeleton rows={5} cols={2} />
        ) : detailError ? (
          <ErrorBanner message={detailError} />
        ) : detailUser ? (
          <div className="space-y-5 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="rounded-xl border border-white/[0.06] bg-ink-950/60 p-3">
                <div className="text-[10px] text-slate-400 uppercase">Role &amp; Status</div>
                <div className="mt-1.5 flex items-center gap-1.5">
                  <StatusBadge value={detailUser.role} />
                  <StatusBadge value={detailUser.status} />
                </div>
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-ink-950/60 p-3">
                <div className="text-[10px] text-slate-400 uppercase">Subscription</div>
                <div className="mt-1.5 flex items-center gap-1.5">
                  <StatusBadge
                    value={detailUser.subscription?.effectiveStatus || "INACTIVE"}
                  />
                  <span className="font-mono text-[10px] text-slate-400">
                    {detailUser.subscription?.planName || "Free"}
                  </span>
                </div>
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-ink-950/60 p-3">
                <div className="text-[10px] text-slate-400 uppercase">Period Expiry</div>
                <div className="mt-1.5 font-mono text-white">
                  {formatDateShort(detailUser.subscription?.currentPeriodEnd)}
                </div>
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-ink-950/60 p-3">
                <div className="text-[10px] text-slate-400 uppercase">Last Login</div>
                <div className="mt-1 font-mono text-slate-200">
                  {detailUser.lastLoginAt
                    ? formatDateTime(detailUser.lastLoginAt)
                    : "Not recorded"}
                </div>
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-ink-950/60 p-3">
                <div className="text-[10px] text-slate-400 uppercase">Token Version</div>
                <div className="mt-1 font-mono text-slate-200">
                  v{detailUser.tokenVersion}
                </div>
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-ink-950/60 p-3">
                <div className="text-[10px] text-slate-400 uppercase">Onboarding</div>
                <div className="mt-1 font-mono text-slate-200">
                  {detailUser.onboarding
                    ? `${detailUser.onboarding.status} (step ${detailUser.onboarding.lastStep})`
                    : "Not started"}
                </div>
              </div>
            </div>

            {detailUser.suspendedReason && (
              <div className="rounded-xl border border-bear-400/30 bg-bear-500/10 p-3 text-bear-200">
                <strong>Suspension Reason:</strong> {detailUser.suspendedReason}
              </div>
            )}

            {/* Payments History */}
            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Payments ({detailUser.payments.length})
              </h3>
              {detailUser.payments.length === 0 ? (
                <p className="text-slate-500">No payment transactions recorded.</p>
              ) : (
                <div className="rounded-xl border border-white/[0.06] overflow-hidden">
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-ink-950/70 text-slate-400">
                      <tr>
                        <th className="px-3 py-2">Ref</th>
                        <th className="px-3 py-2">Provider</th>
                        <th className="px-3 py-2">Amount</th>
                        <th className="px-3 py-2">Status</th>
                        <th className="px-3 py-2">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.04]">
                      {detailUser.payments.map((p) => (
                        <tr key={p.id}>
                          <td className="px-3 py-2 font-mono text-white">
                            {p.providerReference || p.id.slice(0, 12)}
                          </td>
                          <td className="px-3 py-2 text-slate-300">{p.provider}</td>
                          <td className="px-3 py-2 font-mono text-gold-300">
                            {formatUsd(p.amount)}
                          </td>
                          <td className="px-3 py-2">
                            <StatusBadge value={p.status} />
                          </td>
                          <td className="px-3 py-2 font-mono text-slate-400">
                            {formatDateShort(p.createdAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* User Audit Trail */}
            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Audit History ({detailUser.auditTrail.length})
              </h3>
              {detailUser.auditTrail.length === 0 ? (
                <p className="text-slate-500">No admin actions logged for this account.</p>
              ) : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {detailUser.auditTrail.map((a) => (
                    <div
                      key={a.id}
                      className="rounded-lg border border-white/[0.05] bg-ink-950/60 px-3 py-2 flex items-start justify-between gap-2"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-2">
                          <StatusBadge value={a.action} />
                          <span className="text-slate-300">{a.adminEmail}</span>
                        </div>
                        <p className="text-[11px] text-slate-400">{a.reason}</p>
                      </div>
                      <span className="font-mono text-[10px] text-slate-500 shrink-0">
                        {formatDateShort(a.createdAt)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </ModalDialog>

      {/* Manage Subscription Modal */}
      <ModalDialog
        open={Boolean(subModalUser)}
        title="Manage User Subscription"
        subtitle={
          subModalUser
            ? `${subModalUser.email} · Current: ${subModalUser.subscription.effectiveStatus}${
                subModalUser.subscription.currentPeriodEnd
                  ? ` (until ${formatDateShort(subModalUser.subscription.currentPeriodEnd)})`
                  : ""
              }`
            : undefined
        }
        onClose={() => !subSaving && setSubModalUser(null)}
      >
        <form onSubmit={handleManageSubscription} className="space-y-4 text-xs">
          <div>
            <label className="label">Action</label>
            <select
              value={subAction}
              onChange={(e) => setSubAction(e.target.value as any)}
              className="input text-xs py-2"
            >
              <option value="EXTEND">
                Extend Active / Grant Access (+Days from current expiry)
              </option>
              <option value="GRANT">Grant Manual VIP (+Days)</option>
              <option value="SET_EXPIRY">Set Explicit Expiry Date</option>
              <option value="CANCEL">Mark Subscription Canceled</option>
              <option value="REVOKE">Revoke Access Immediately (INACTIVE)</option>
            </select>
          </div>

          {(subAction === "GRANT" ||
            subAction === "EXTEND" ||
            subAction === "SET_EXPIRY") && (
            <div>
              <label className="label">Subscription Plan</label>
              <select
                value={subPlanId}
                onChange={(e) => setSubPlanId(e.target.value)}
                className="input text-xs py-2"
              >
                {plans.length === 0 ? (
                  <>
                    <option value="monthly">Monthly Pro ($48/mo)</option>
                    <option value="yearly">Yearly Pro ($188/yr)</option>
                  </>
                ) : (
                  plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({formatUsd(p.priceUsd)}/{p.billingInterval})
                    </option>
                  ))
                )}
              </select>
            </div>
          )}

          {(subAction === "GRANT" || subAction === "EXTEND") && (
            <div>
              <label className="label">Duration (Days)</label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={3650}
                  required
                  value={subDays}
                  onChange={(e) => setSubDays(e.target.value)}
                  className="input text-xs py-2 font-mono flex-1"
                />
                {[7, 30, 90, 365].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setSubDays(String(preset))}
                    className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-2 font-mono text-[11px] text-slate-200 hover:border-gold-400/40 cursor-pointer"
                  >
                    +{preset}d
                  </button>
                ))}
              </div>
            </div>
          )}

          {subAction === "SET_EXPIRY" && (
            <div>
              <label className="label">New Expiry Date &amp; Time *</label>
              <input
                type="datetime-local"
                required
                value={subExpiresAt}
                onChange={(e) => setSubExpiresAt(e.target.value)}
                className="input text-xs py-2 font-mono"
              />
            </div>
          )}

          <div>
            <label className="label">Audit Reason</label>
            <textarea
              rows={2}
              value={subReason}
              onChange={(e) => setSubReason(e.target.value)}
              placeholder="Document why access is being modified..."
              className="input text-xs py-2"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-white/[0.06]">
            <button
              type="button"
              onClick={() => setSubModalUser(null)}
              disabled={subSaving}
              className="btn-secondary px-4 py-2 text-xs cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={subSaving}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                subAction === "REVOKE" || subAction === "CANCEL"
                  ? "bg-bear-500 text-white hover:bg-bear-400"
                  : "bg-gradient-to-b from-gold-300 to-gold-500 text-ink-950"
              }`}
            >
              {subSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Apply Change
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Reset Passkey Modal */}
      <ModalDialog
        open={Boolean(resetUser)}
        title={resetModalResult ? "Password Reset Complete" : "Reset Operator Passkey"}
        subtitle={
          resetUser
            ? `${resetUser.email} · Immediately invalidates all active sessions.`
            : undefined
        }
        onClose={() => {
          if (resetting) return;
          setResetUser(null);
          setResetModalError(null);
          setResetModalResult(null);
        }}
      >
        {resetModalResult ? (
          <div className="space-y-4 text-xs">
            <div className="rounded-xl border border-bull-400/35 bg-bull-500/10 p-3.5 text-bull-200">
              Password updated for{" "}
              <span className="font-semibold text-white">
                {resetModalResult.email}
              </span>
              . All previous sessions have been revoked.
            </div>
            <div className="space-y-1.5">
              <label className="label">New Password (copy and send to customer)</label>
              <div className="flex items-center gap-2">
                <div className="flex-1 font-mono text-sm text-white bg-ink-950 border border-gold-400/40 rounded-xl px-3.5 py-2.5 select-all break-all">
                  {resetModalResult.password}
                </div>
                <button
                  type="button"
                  onClick={() => copyText(resetModalResult.password)}
                  className="btn-primary px-3.5 py-2.5 text-xs shrink-0 cursor-pointer"
                >
                  {copiedPass ? (
                    <>
                      <Check className="h-3.5 w-3.5" /> Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" /> Copy
                    </>
                  )}
                </button>
              </div>
              <p className="text-[11px] text-slate-400">
                This plaintext password will not be shown again once dismissed.
              </p>
            </div>
            <div className="flex justify-end pt-2 border-t border-white/[0.06]">
              <button
                type="button"
                onClick={() => {
                  setResetUser(null);
                  setResetModalError(null);
                  setResetModalResult(null);
                }}
                className="btn-secondary px-4 py-2 text-xs cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleResetPassword} className="space-y-4 text-xs">
            {resetModalError && (
              <div
                role="alert"
                className="rounded-xl border border-bear-400/40 bg-bear-500/10 p-3 text-bear-200 leading-relaxed"
              >
                {resetModalError}
              </div>
            )}
            <div>
              <label className="label">
                Custom New Password (leave blank to generate high-entropy passkey)
              </label>
              <input
                type="text"
                maxLength={72}
                value={resetCustomPass}
                onChange={(e) => {
                  setResetCustomPass(e.target.value);
                  if (resetModalError) setResetModalError(null);
                }}
                placeholder="Optional custom password (8-72 chars)"
                className="input text-xs py-2 font-mono"
              />
            </div>
            <div>
              <label className="label">Audit Reason</label>
              <input
                type="text"
                value={resetReason}
                onChange={(e) => setResetReason(e.target.value)}
                placeholder="e.g., Support ticket #412 password recovery"
                className="input text-xs py-2"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-white/[0.06]">
              <button
                type="button"
                onClick={() => {
                  setResetUser(null);
                  setResetModalError(null);
                  setResetModalResult(null);
                }}
                disabled={resetting}
                className="btn-secondary px-4 py-2 text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={resetting}
                className="btn-primary px-4 py-2 text-xs cursor-pointer"
              >
                {resetting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Reset Passkey
              </button>
            </div>
          </form>
        )}
      </ModalDialog>

      {/* Confirmation Dialog for Suspend / Activate / Role / Delete */}
      <ConfirmModal
        open={Boolean(confirmState)}
        title={
          confirmState?.kind === "SUSPEND"
            ? "Suspend User Account"
            : confirmState?.kind === "ACTIVATE"
            ? "Reactivate User Account"
            : confirmState?.kind === "PROMOTE"
            ? "Grant Administrator Privileges"
            : confirmState?.kind === "DEMOTE"
            ? "Demote Administrator"
            : "Delete User Account"
        }
        description={
          confirmState
            ? confirmState.kind === "SUSPEND"
              ? `Suspending ${confirmState.user.email} blocks sign-in, invalidates existing sessions, and suspends premium access immediately.`
              : confirmState.kind === "ACTIVATE"
              ? `Reactivating ${confirmState.user.email} restores sign-in and account access.`
              : confirmState.kind === "PROMOTE"
              ? `Promoting ${confirmState.user.email} grants full ADMIN back-office privileges.`
              : confirmState.kind === "DEMOTE"
              ? `Demoting ${confirmState.user.email} removes all ADMIN privileges and invalidates active admin sessions.`
              : `Permanently delete ${confirmState.user.email}? Accounts with completed financial records are protected and cannot be hard-deleted.`
            : ""
        }
        confirmLabel={
          confirmState?.kind === "ACTIVATE" || confirmState?.kind === "PROMOTE"
            ? "Confirm"
            : confirmState?.kind === "DELETE"
            ? "Delete Account"
            : confirmState?.kind === "SUSPEND"
            ? "Suspend Account"
            : "Demote Admin"
        }
        variant={
          confirmState?.kind === "ACTIVATE" || confirmState?.kind === "PROMOTE"
            ? "primary"
            : "danger"
        }
        requireReason={
          confirmState?.kind === "SUSPEND" || confirmState?.kind === "DELETE"
        }
        submitting={confirmSubmitting}
        onConfirm={handleConfirmAction}
        onCancel={() => setConfirmState(null)}
      />
    </div>
  );
}
