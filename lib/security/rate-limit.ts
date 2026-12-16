/**
 * Sliding-window in-memory rate limiter for sensitive auth and admin endpoints.
 * Uses bounded storage with periodic pruning to prevent unbounded memory growth.
 */

export interface RateLimitConfig {
  /** Maximum number of allowed requests inside the window */
  limit: number;
  /** Window duration in milliseconds */
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
}

interface Bucket {
  timestamps: number[];
  expiresAt: number;
}

const MAX_BUCKETS = 10_000;
const buckets = new Map<string, Bucket>();
let lastPruneAt = Date.now();

function pruneExpired(now: number) {
  if (now - lastPruneAt < 60_000 && buckets.size < MAX_BUCKETS) {
    return;
  }
  lastPruneAt = now;
  for (const [key, bucket] of buckets.entries()) {
    if (bucket.expiresAt <= now || bucket.timestamps.length === 0) {
      buckets.delete(key);
    }
  }
  // Hard cap protection under high-cardinality traffic
  if (buckets.size > MAX_BUCKETS) {
    const excess = buckets.size - MAX_BUCKETS;
    let removed = 0;
    for (const key of buckets.keys()) {
      buckets.delete(key);
      removed += 1;
      if (removed >= excess) break;
    }
  }
}

export function checkRateLimit(
  bucketKey: string,
  config: RateLimitConfig
): RateLimitResult {
  const now = Date.now();
  pruneExpired(now);

  const windowStart = now - config.windowMs;
  const existing = buckets.get(bucketKey);
  const validTimestamps = existing
    ? existing.timestamps.filter((ts) => ts > windowStart)
    : [];

  if (validTimestamps.length >= config.limit) {
    const oldestInWindow = validTimestamps[0] ?? now;
    const resetAt = oldestInWindow + config.windowMs;
    const retryAfterSeconds = Math.max(1, Math.ceil((resetAt - now) / 1000));
    buckets.set(bucketKey, {
      timestamps: validTimestamps,
      expiresAt: resetAt,
    });
    return {
      allowed: false,
      limit: config.limit,
      remaining: 0,
      resetAt,
      retryAfterSeconds,
    };
  }

  validTimestamps.push(now);
  const resetAt = (validTimestamps[0] ?? now) + config.windowMs;
  buckets.set(bucketKey, {
    timestamps: validTimestamps,
    expiresAt: now + config.windowMs,
  });

  return {
    allowed: true,
    limit: config.limit,
    remaining: Math.max(0, config.limit - validTimestamps.length),
    resetAt,
    retryAfterSeconds: 0,
  };
}

/**
 * Clears all rate-limit buckets (primarily for deterministic automated testing).
 */
export function resetRateLimitStore(): void {
  buckets.clear();
}

export function extractClientIp(headers?: Headers | null): string {
  if (!headers) return "unknown";
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);
  return "unknown";
}

export function rateLimitHeaders(result: RateLimitResult): Record<string, string> {
  const base: Record<string, string> = {
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": String(result.remaining),
    "X-RateLimit-Reset": String(Math.ceil(result.resetAt / 1000)),
  };
  if (!result.allowed) {
    base["Retry-After"] = String(result.retryAfterSeconds);
  }
  return base;
}

export const RATE_LIMIT_PRESETS = {
  /** Login attempts per email/IP: 10 per 15 minutes */
  AUTH_LOGIN: { limit: 10, windowMs: 15 * 60 * 1000 },
  /** Password change attempts per user: 5 per 15 minutes */
  AUTH_PASSWORD_CHANGE: { limit: 5, windowMs: 15 * 60 * 1000 },
  /** Admin read endpoints: 120 requests per minute */
  ADMIN_READ: { limit: 120, windowMs: 60 * 1000 },
  /** Admin mutation endpoints: 60 requests per minute */
  ADMIN_WRITE: { limit: 60, windowMs: 60 * 1000 },
  /** Sensitive admin mutations (password reset, delete, role change): 20 per 5 minutes */
  ADMIN_SENSITIVE: { limit: 20, windowMs: 5 * 60 * 1000 },
  /** Admin CSV/JSON exports: 15 per 5 minutes */
  ADMIN_EXPORT: { limit: 15, windowMs: 5 * 60 * 1000 },
} as const;
