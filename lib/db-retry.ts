export const TRANSIENT_PRISMA_CODES = new Set([
  "P1001",
  "P1002",
  "P1008",
  "P1017",
  "P2024",
  "P2028",
]);

const TRANSIENT_DB_MESSAGE_RE =
  /prepared statement|Server has closed the connection|Connection terminated|Can't reach database|Transaction already closed|Timed out fetching a new connection|Connection pool|Unable to start a transaction|ECONNRESET|ETIMEDOUT|ECONNREFUSED|socket hang up/i;

export function isTransientDbError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;

  const code = "code" in error ? String((error as { code?: unknown }).code) : "";
  if (TRANSIENT_PRISMA_CODES.has(code)) return true;

  const name = "name" in error ? String((error as { name?: unknown }).name) : "";
  if (name === "PrismaClientInitializationError") return true;

  const msg =
    "message" in error ? String((error as { message?: unknown }).message) : "";
  return TRANSIENT_DB_MESSAGE_RE.test(msg);
}

export async function withDbRetry<T>(
  fn: () => Promise<T>,
  options?: { retries?: number; delayMs?: number }
): Promise<T> {
  const retries = options?.retries ?? 1;
  const delayMs = options?.delayMs ?? 250;

  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= retries || !isTransientDbError(err)) {
        throw err;
      }
      attempt += 1;
      await new Promise((resolve) => setTimeout(resolve, delayMs * attempt));
    }
  }
}
