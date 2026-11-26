/**
 * Pure, framework-free onboarding state logic.
 * Kept free of React/DOM so it can be unit-tested in the Node test environment.
 */

/** Bump to re-show the tour to users who completed an older version. */
export const ONBOARDING_VERSION = 1;

export type OnboardingStatus = "COMPLETED" | "DISMISSED";
export type DismissMethod = "SKIP" | "CLOSE";

export interface ServerOnboardingState {
  status: OnboardingStatus;
  version: number;
  lastStep: number;
  updatedAt: string;
}

/** Result of asking the server for the user's onboarding record. */
export type ServerLookup =
  | { ok: true; state: ServerOnboardingState | null }
  | { ok: false };

/** Local, per-user cache of the last outcome (secondary to the database). */
export interface LocalOnboardingCache {
  status: OnboardingStatus;
  version: number;
  at: number;
  /** false until the server has confirmed the write. */
  synced: boolean;
}

export interface AutoStartDecision {
  autoStart: boolean;
  /** True when the local cache holds an outcome the server has not stored yet. */
  needsResync: boolean;
}

/**
 * Decide whether the tour should open automatically.
 *
 * - Server is the source of truth (cross-device).
 * - If the server has no record but this browser holds an unsynced outcome
 *   (e.g. an earlier save failed), do NOT reopen; re-send it instead.
 * - If the server is unreachable, fail safe: never auto-open (prevents nagging
 *   returning users during an outage). The guide remains manually available.
 */
export function decideAutoStart(
  server: ServerLookup,
  local: LocalOnboardingCache | null,
  currentVersion: number = ONBOARDING_VERSION
): AutoStartDecision {
  const localDone = !!local && local.version >= currentVersion;

  if (!server.ok) {
    return { autoStart: false, needsResync: false };
  }

  const record = server.state;
  if (record && record.version >= currentVersion) {
    return { autoStart: false, needsResync: false };
  }

  if (localDone && !local!.synced) {
    return { autoStart: false, needsResync: true };
  }

  return { autoStart: true, needsResync: false };
}

/* ------------------------------ Navigation ------------------------------ */

export interface TourNavState {
  index: number;
  total: number;
  /** +1 when moving forward, -1 when moving back; drives transition direction. */
  direction: 1 | -1;
}

export type TourNavAction =
  | { type: "next" }
  | { type: "back" }
  | { type: "goto"; index: number };

export function clampStep(index: number, total: number): number {
  if (!Number.isFinite(index) || total <= 0) return 0;
  return Math.min(Math.max(0, Math.trunc(index)), total - 1);
}

/** Bounded, idempotent step reducer: rapid clicks can never overshoot. */
export function tourNavReducer(state: TourNavState, action: TourNavAction): TourNavState {
  switch (action.type) {
    case "next": {
      const index = clampStep(state.index + 1, state.total);
      return index === state.index ? state : { ...state, index, direction: 1 };
    }
    case "back": {
      const index = clampStep(state.index - 1, state.total);
      return index === state.index ? state : { ...state, index, direction: -1 };
    }
    case "goto": {
      const index = clampStep(action.index, state.total);
      if (index === state.index) return state;
      return { ...state, index, direction: index > state.index ? 1 : -1 };
    }
    default:
      return state;
  }
}

/* ------------------------------- Storage -------------------------------- */

const LOCAL_PREFIX = "xauusd.onboarding.v1";
const SESSION_PREFIX = "xauusd.onboarding.progress";

export const localCacheKey = (userId: string) => `${LOCAL_PREFIX}:${userId}`;
export const sessionProgressKey = (userId: string | null | undefined) =>
  `${SESSION_PREFIX}:${userId || "anonymous"}`;

export function parseLocalCache(raw: string | null): LocalOnboardingCache | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    if (
      v &&
      (v.status === "COMPLETED" || v.status === "DISMISSED") &&
      typeof v.version === "number" &&
      typeof v.at === "number" &&
      typeof v.synced === "boolean"
    ) {
      return v as LocalOnboardingCache;
    }
  } catch {}
  return null;
}

export function parseSessionProgress(raw: string | null, total: number): number | null {
  if (raw === null || raw === "") return null;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0 || n >= total) return null;
  return n;
}
