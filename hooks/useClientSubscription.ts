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

const AUTH_HINT_STORAGE_KEY = "xauusd_auth_hint_v2";
const SESSION_CACHE_KEY = "xauusd_sub_snapshot_v1";
const JWT_RENEW_STORAGE_KEY = "xauusd_jwt_renewed_at_v1";
const MIN_REFRESH_INTERVAL_MS = 60_000; // 60s cooldown for active Pro subscribers
const UNSUBSCRIBED_REFRESH_COOLDOWN_MS = 10_000; // 10s cooldown for logged-in Free users awaiting activation
const ANON_CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 12h cache for confirmed anonymous visitors
const JWT_SLIDING_RENEW_MS = 12 * 60 * 60 * 1000; // Extend HttpOnly NextAuth cookie every 12h

const BOT_UA_REGEX = /bot|crawler|spider|crawling|headless|lighthouse|pingdom|uptimerobot/i;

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

function isAutomatedBot(): boolean {
  if (typeof navigator === "undefined") return true;
  if (navigator.webdriver) return true;
  return BOT_UA_REGEX.test(navigator.userAgent || "");
}

export function hasLoggedInCookie(): boolean {
  if (typeof document === "undefined") return false;
  try {
    return document.cookie
      .split(";")
      .some((part) => part.trim() === "xauusd_logged_in=1");
  } catch {
    return false;
  }
}

export function getClientSubscriptionSnapshot(): ClientSubscriptionState {
  return storeState;
}

export function subscribeClientSubscription(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Clears cached anonymous/free subscription snapshots without marking the user signed out.
 * Called right before sign-in or after payment completion so the next read fetches live DB truth.
 */
export function clearClientSubscriptionCache() {
  lastFetchedAt = 0;
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(SESSION_CACHE_KEY);
    window.localStorage.removeItem(AUTH_HINT_STORAGE_KEY);
  } catch {}
}

export function setClientAuthHint(loggedIn: boolean) {
  if (typeof window === "undefined") return;
  try {
    if (loggedIn) {
      window.localStorage.setItem(AUTH_HINT_STORAGE_KEY, "1");
      window.sessionStorage.removeItem(SESSION_CACHE_KEY);
      lastFetchedAt = 0;
    } else {
      window.localStorage.setItem(AUTH_HINT_STORAGE_KEY, `0:${Date.now()}`);
      window.sessionStorage.removeItem(SESSION_CACHE_KEY);
      document.cookie =
        "xauusd_logged_in=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax";
      storeState = { ...DEFAULT_STATE, loaded: true };
      lastFetchedAt = Date.now();
      notifyListeners();
    }
  } catch {}
}

/**
 * Determines whether the browser should check `/api/subscription/status`:
 * - `true` if `xauusd_logged_in=1` cookie or `localStorage === "1"` (known signed-in user)
 * - `true` ONCE if `localStorage` has no entry yet (`null`) and visitor is a real browser
 *   (crucial so pre-existing users holding an `HttpOnly` NextAuth session cookie are automatically
 *   detected and never shown as logged out on static/ISR pages!)
 * - `false` for bots or browsers already confirmed unauthenticated (`0:<timestamp>`) within 12h.
 */
export function shouldVerifySessionOnClient(): boolean {
  if (typeof window === "undefined" || isAutomatedBot()) return false;
  try {
    if (hasLoggedInCookie()) return true;
    if (window.sessionStorage.getItem(SESSION_CACHE_KEY)) return true;

    const hint = window.localStorage.getItem(AUTH_HINT_STORAGE_KEY);
    if (hint === "1") return true;
    if (hint && hint.startsWith("0:")) {
      const ts = Number(hint.slice(2));
      if (Number.isFinite(ts) && Date.now() - ts < ANON_CACHE_TTL_MS) {
        return false;
      }
    }
    // Unknown state (first visit after deploy): check once to discover any HttpOnly NextAuth cookie
    return true;
  } catch {
    return false;
  }
}

/**
 * Triggers NextAuth's `/api/auth/session` endpoint at most once every 12 hours for
 * authenticated users so NextAuth rotates & extends the rolling 30-day HttpOnly JWT cookie
 * (Server Components cannot write `Set-Cookie`, so active `/dashboard` users otherwise wouldn't slide).
 */
function maybeRenewSlidingJwtCookie() {
  if (typeof window === "undefined") return;
  try {
    const lastRenewed = Number(window.localStorage.getItem(JWT_RENEW_STORAGE_KEY) || "0");
    if (Date.now() - lastRenewed < JWT_SLIDING_RENEW_MS) return;
    window.localStorage.setItem(JWT_RENEW_STORAGE_KEY, String(Date.now()));
    void fetch("/api/auth/session", {
      cache: "no-store",
      credentials: "same-origin",
    }).catch(() => null);
  } catch {}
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
    if (!parsed?.state) return false;

    // Never trust a cached unauthenticated snapshot if the logged-in cookie is now present
    if (!parsed.state.authenticated && hasLoggedInCookie()) {
      window.sessionStorage.removeItem(SESSION_CACHE_KEY);
      return false;
    }

    const ttlMs = parsed.state.isSubscribed
      ? MIN_REFRESH_INTERVAL_MS
      : UNSUBSCRIBED_REFRESH_COOLDOWN_MS;
    if (Date.now() - parsed.savedAt < ttlMs) {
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

  if (!authenticated) {
    storeState = {
      ...DEFAULT_STATE,
      ...partial,
      authenticated: false,
      loaded: true,
    };
  } else {
    storeState = {
      ...storeState,
      ...partial,
      authenticated: true,
      loaded: true,
    };
  }
  lastFetchedAt = Date.now();

  if (typeof window !== "undefined") {
    if (authenticated) {
      try {
        window.localStorage.setItem(AUTH_HINT_STORAGE_KEY, "1");
      } catch {}
      persistSessionSnapshot(storeState);
      maybeRenewSlidingJwtCookie();
    } else if (!hasLoggedInCookie()) {
      try {
        window.localStorage.setItem(AUTH_HINT_STORAGE_KEY, `0:${Date.now()}`);
        window.sessionStorage.removeItem(SESSION_CACHE_KEY);
      } catch {}
    }
  }
  notifyListeners();
}

/**
 * Deduplicated, visibility-aware refresh against `/api/subscription/status`.
 * Bypasses cooldown immediately when `force` is set OR when `xauusd_logged_in=1` cookie
 * indicates a fresh login transition that the client store hasn't picked up yet.
 */
export async function refreshClientSubscription(options?: {
  force?: boolean;
}): Promise<ClientSubscriptionState> {
  if (typeof window === "undefined") return storeState;

  const authTransitionDetected = hasLoggedInCookie() && !storeState.authenticated;
  const force = Boolean(options?.force) || authTransitionDetected;

  if (
    !force &&
    typeof document !== "undefined" &&
    document.visibilityState !== "visible"
  ) {
    return storeState;
  }

  const now = Date.now();
  const cooldownMs =
    storeState.authenticated && !storeState.isSubscribed
      ? UNSUBSCRIBED_REFRESH_COOLDOWN_MS
      : MIN_REFRESH_INTERVAL_MS;

  if (!force && lastFetchedAt > 0 && now - lastFetchedAt < cooldownMs) {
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
      // On 5xx / transient DB error, keep existing client state instead of flashing Free
      if (!res.ok) return storeState;
      const data = await res.json();

      const authenticated = Boolean(data.authenticated);
      const next: ClientSubscriptionState = authenticated
        ? {
            loaded: true,
            authenticated: true,
            userId: data.userId ?? null,
            email: data.email ?? null,
            role: data.role ?? "USER",
            isSubscribed: Boolean(data.isSubscribed),
            isExpired: Boolean(data.isExpired),
            status: data.status ?? "INACTIVE",
            planId: data.planId ?? null,
            previousPlanId: data.previousPlanId ?? null,
            planName: data.planName ?? null,
            currentPeriodEnd: data.currentPeriodEnd ?? null,
            daysExpired: data.daysExpired ?? null,
            daysRemaining: data.daysRemaining ?? null,
          }
        : { ...DEFAULT_STATE, loaded: true };

      storeState = next;
      lastFetchedAt = Date.now();

      if (authenticated) {
        try {
          window.localStorage.setItem(AUTH_HINT_STORAGE_KEY, "1");
        } catch {}
        persistSessionSnapshot(next);
        maybeRenewSlidingJwtCookie();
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
    if (
      initialSeed &&
      (initialSeed.userId || initialSeed.email || initialSeed.authenticated !== undefined)
    ) {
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
    } else if (hasLoggedInCookie() && !storeState.authenticated) {
      // Fresh login transition: bypass stale anonymous cache and fetch live DB truth
      void refreshClientSubscription({ force: true });
    } else {
      const restored = loadCachedSessionSnapshot();
      if (restored) {
        setState(storeState);
      } else if (shouldVerifySessionOnClient()) {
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
