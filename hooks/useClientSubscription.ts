"use client";

import { useEffect, useState, useCallback } from "react";

export interface ClientSubscriptionState {
  loaded: boolean;
  authenticated: boolean;
  userId: string | null;
  email: string | null;
  role: "USER" | "ADMIN" | null;
  isSubscribed: boolean;
  isExpired: boolean;
  status: string;
  planId: string | null;
  previousPlanId: string | null;
  planName: string | null;
  currentPeriodEnd: string | null;
  daysExpired: number | null;
  daysRemaining: number | null;
}

const AUTH_HINT_STORAGE_KEY = "xauusd_auth_hint_v1";
const SESSION_CACHE_KEY = "xauusd_sub_snapshot_v1";
const MIN_REFRESH_INTERVAL_MS = 60_000; // Strictly >= 60s minimum cooldown

const DEFAULT_STATE: ClientSubscriptionState = {
  loaded: false,
  authenticated: false,
  userId: null,
  email: null,
  role: null,
  isSubscribed: false,
  isExpired: false,
  status: "INACTIVE",
  planId: null,
  previousPlanId: null,
  planName: null,
  currentPeriodEnd: null,
  daysExpired: null,
  daysRemaining: null,
};

let storeState: ClientSubscriptionState = { ...DEFAULT_STATE };
let lastFetchedAt = 0;
let inFlightPromise: Promise<ClientSubscriptionState> | null = null;
const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((l) => l());
}

export function setClientAuthHint(loggedIn: boolean) {
  if (typeof window === "undefined") return;
  try {
    if (loggedIn) {
      window.localStorage.setItem(AUTH_HINT_STORAGE_KEY, "1");
    } else {
      window.localStorage.removeItem(AUTH_HINT_STORAGE_KEY);
      window.sessionStorage.removeItem(SESSION_CACHE_KEY);
      document.cookie =
        "xauusd_logged_in=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax";
      storeState = { ...DEFAULT_STATE, loaded: true };
      lastFetchedAt = Date.now();
      notifyListeners();
    }
  } catch {}
}

function hasClientAuthHint(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (document.cookie.includes("xauusd_logged_in=1")) return true;
    if (window.localStorage.getItem(AUTH_HINT_STORAGE_KEY) === "1") return true;
    if (window.sessionStorage.getItem(SESSION_CACHE_KEY)) return true;
  } catch {}
  return false;
}

function loadCachedSessionSnapshot(): boolean {
  if (typeof window === "undefined" || storeState.loaded) return false;
  try {
    const raw = window.sessionStorage.getItem(SESSION_CACHE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as {
      state: ClientSubscriptionState;
      savedAt: number;
    };
    if (parsed?.state && Date.now() - parsed.savedAt < MIN_REFRESH_INTERVAL_MS) {
      storeState = { ...parsed.state, loaded: true };
      lastFetchedAt = parsed.savedAt;
      return true;
    }
  } catch {}
  return false;
}

function persistSessionSnapshot(next: ClientSubscriptionState) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      SESSION_CACHE_KEY,
      JSON.stringify({ state: next, savedAt: Date.now() })
    );
  } catch {}
}

/**
 * Hydrates the shared client subscription store directly from Server Component props
 * (e.g., on `/dashboard`, `/account`, or `/checkout`) without firing an extra API request.
 */
export function hydrateClientSubscription(partial: Partial<ClientSubscriptionState>) {
  const authenticated =
    partial.authenticated ?? Boolean(partial.userId || partial.email);
  storeState = {
    ...storeState,
    ...partial,
    authenticated,
    loaded: true,
  };
  lastFetchedAt = Date.now();

  if (typeof window !== "undefined") {
    if (authenticated) {
      try {
        window.localStorage.setItem(AUTH_HINT_STORAGE_KEY, "1");
      } catch {}
      persistSessionSnapshot(storeState);
    }
  }
  notifyListeners();
}

/**
 * Deduplicated, visibility-aware refresh against `/api/subscription/status`.
 * Enforces a strict 60-second minimum interval across all mounted components unless `force` is set.
 */
export async function refreshClientSubscription(options?: {
  force?: boolean;
}): Promise<ClientSubscriptionState> {
  if (typeof window === "undefined") return storeState;

  const force = Boolean(options?.force);
  if (
    !force &&
    typeof document !== "undefined" &&
    document.visibilityState !== "visible"
  ) {
    return storeState;
  }

  const now = Date.now();
  if (!force && lastFetchedAt > 0 && now - lastFetchedAt < MIN_REFRESH_INTERVAL_MS) {
    return storeState;
  }

  if (inFlightPromise) {
    return inFlightPromise;
  }

  inFlightPromise = (async () => {
    try {
      const res = await fetch("/api/subscription/status", {
        cache: "no-store",
        credentials: "same-origin",
      });
      if (!res.ok) return storeState;
      const data = await res.json();

      const authenticated = Boolean(data.authenticated);
      const next: ClientSubscriptionState = {
        loaded: true,
        authenticated,
        userId: data.userId ?? storeState.userId ?? null,
        email: data.email ?? storeState.email ?? null,
        role: data.role ?? storeState.role ?? null,
        isSubscribed: Boolean(data.isSubscribed),
        isExpired: Boolean(data.isExpired),
        status: data.status ?? "INACTIVE",
        planId: data.planId ?? null,
        previousPlanId: data.previousPlanId ?? null,
        planName: data.planName ?? null,
        currentPeriodEnd: data.currentPeriodEnd ?? null,
        daysExpired: data.daysExpired ?? null,
        daysRemaining: data.daysRemaining ?? null,
      };

      storeState = next;
      lastFetchedAt = Date.now();

      if (authenticated) {
        try {
          window.localStorage.setItem(AUTH_HINT_STORAGE_KEY, "1");
        } catch {}
        persistSessionSnapshot(next);
      } else {
        setClientAuthHint(false);
      }

      notifyListeners();
      return next;
    } catch {
      return storeState;
    } finally {
      inFlightPromise = null;
    }
  })();

  return inFlightPromise;
}

export function useClientSubscription(initialSeed?: Partial<ClientSubscriptionState>) {
  const [state, setState] = useState<ClientSubscriptionState>(() => {
    if (initialSeed && (initialSeed.userId || initialSeed.email || initialSeed.authenticated !== undefined)) {
      return {
        ...storeState,
        ...initialSeed,
        authenticated:
          initialSeed.authenticated ?? Boolean(initialSeed.userId || initialSeed.email),
        loaded: true,
      };
    }
    return storeState;
  });

  useEffect(() => {
    if (initialSeed && (initialSeed.userId || initialSeed.email)) {
      hydrateClientSubscription(initialSeed);
    } else {
      const restored = loadCachedSessionSnapshot();
      if (restored) {
        setState(storeState);
      } else if (hasClientAuthHint()) {
        void refreshClientSubscription();
      } else if (!storeState.loaded) {
        storeState = { ...DEFAULT_STATE, loaded: true };
        setState(storeState);
      }
    }

    const listener = () => setState(storeState);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSeed?.userId, initialSeed?.isSubscribed, initialSeed?.isExpired]);

  const refresh = useCallback(
    (force = false) => refreshClientSubscription({ force }),
    []
  );

  return { ...state, refresh };
}
