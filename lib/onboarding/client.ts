/**
 * Browser-side persistence for the onboarding tour.
 * Database (via /api/onboarding) is the source of truth; localStorage is only a
 * per-user fallback cache so a failed save never causes the tour to nag again.
 */
import {
  ONBOARDING_VERSION,
  localCacheKey,
  parseLocalCache,
  type DismissMethod,
  type LocalOnboardingCache,
  type OnboardingStatus,
  type ServerLookup,
} from "./state";

type FetchLike = typeof fetch;

export interface SaveOutcome {
  status: OnboardingStatus;
  dismissMethod?: DismissMethod;
  lastStep: number;
}

function safeStorage(kind: "local" | "session"): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    return kind === "local" ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

export function readLocalCache(userId: string): LocalOnboardingCache | null {
  const ls = safeStorage("local");
  return ls ? parseLocalCache(ls.getItem(localCacheKey(userId))) : null;
}

export function writeLocalCache(userId: string, value: LocalOnboardingCache): void {
  try {
    safeStorage("local")?.setItem(localCacheKey(userId), JSON.stringify(value));
  } catch {}
}

export function readSession(key: string): string | null {
  try {
    return safeStorage("session")?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export function writeSession(key: string, value: string | null): void {
  try {
    const ss = safeStorage("session");
    if (!ss) return;
    if (value === null) ss.removeItem(key);
    else ss.setItem(key, value);
  } catch {}
}

/** Remove every in-progress tour marker in this tab (used on sign-out). */
export function clearAllSessionProgress(): void {
  try {
    const ss = safeStorage("session");
    if (!ss) return;
    const keys: string[] = [];
    for (let i = 0; i < ss.length; i++) {
      const k = ss.key(i);
      if (k && k.startsWith("xauusd.onboarding.progress")) keys.push(k);
    }
    keys.forEach((k) => ss.removeItem(k));
  } catch {}
}

export async function fetchServerState(fetchImpl: FetchLike = fetch, timeoutMs = 6000): Promise<ServerLookup> {
  try {
    const res = await fetchImpl("/api/onboarding", {
      method: "GET",
      cache: "no-store",
      credentials: "same-origin",
      signal: typeof AbortSignal !== "undefined" && "timeout" in AbortSignal ? AbortSignal.timeout(timeoutMs) : undefined,
    });
    if (!res.ok) return { ok: false };
    const data = await res.json();
    const s = data?.state;
    if (s && (s.status === "COMPLETED" || s.status === "DISMISSED")) {
      return {
        ok: true,
        state: {
          status: s.status,
          version: Number(s.version) || 1,
          lastStep: Number(s.lastStep) || 0,
          updatedAt: String(s.updatedAt ?? ""),
        },
      };
    }
    return { ok: true, state: null };
  } catch {
    return { ok: false };
  }
}

export async function postServerState(outcome: SaveOutcome, fetchImpl: FetchLike = fetch): Promise<boolean> {
  try {
    const res = await fetchImpl("/api/onboarding", {
      method: "POST",
      cache: "no-store",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...outcome, version: ONBOARDING_VERSION }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Persist the outcome: write the local cache immediately (unsynced), then try
 * the server with one delayed retry. Resolves to true when the server confirmed.
 */
export async function persistOutcome(
  userId: string,
  outcome: SaveOutcome,
  opts: { fetchImpl?: FetchLike; retryDelayMs?: number } = {}
): Promise<boolean> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const retryDelayMs = opts.retryDelayMs ?? 2500;

  writeLocalCache(userId, { status: outcome.status, version: ONBOARDING_VERSION, at: Date.now(), synced: false });

  let ok = await postServerState(outcome, fetchImpl);
  if (!ok && retryDelayMs >= 0) {
    await new Promise((r) => setTimeout(r, retryDelayMs));
    ok = await postServerState(outcome, fetchImpl);
  }
  if (ok) {
    writeLocalCache(userId, { status: outcome.status, version: ONBOARDING_VERSION, at: Date.now(), synced: true });
  }
  return ok;
}
