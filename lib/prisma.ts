import { PrismaClient } from "@prisma/client";

/**
 * Ensures Neon / Supabase PgBouncer pooler URLs include `pgbouncer=true`
 * so Prisma disables session-scoped prepared statements that otherwise collide
 * across recycled backend connections on warm serverless containers.
 */
export function resolvePrismaDatabaseUrl(rawUrl?: string): string | undefined {
  if (!rawUrl) return undefined;
  const cleaned = rawUrl.trim().replace(/^["']+|["']+$/g, "").trim();
  if (!cleaned) return undefined;

  try {
    const parsed = new URL(cleaned);
    const host = parsed.hostname.toLowerCase();
    if (
      (host.includes("-pooler.") || host.includes("pooler.")) &&
      !parsed.searchParams.has("pgbouncer")
    ) {
      parsed.searchParams.set("pgbouncer", "true");
    }
    if (!parsed.searchParams.has("connect_timeout")) {
      parsed.searchParams.set("connect_timeout", "15");
    }
    return parsed.toString();
  } catch {
    return cleaned;
  }
}

const prismaClientSingleton = () => {
  const url = resolvePrismaDatabaseUrl(process.env.DATABASE_URL);
  return new PrismaClient(url ? { datasources: { db: { url } } } : undefined);
};

declare const globalThis: {
  prismaGlobal: ReturnType<typeof prismaClientSingleton> | undefined;
} & typeof global;

export const prisma = globalThis.prismaGlobal ?? prismaClientSingleton();

globalThis.prismaGlobal = prisma;

export default prisma;
