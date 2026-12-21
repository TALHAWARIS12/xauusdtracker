import { NextRequest, NextResponse } from "next/server";
import { Candle } from "@/lib/market/types";

const CDN_CACHE_HEADERS = {
  "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
} as const;

const MEMORY_TTL_MS = 30_000;

const BINANCE_INTERVAL_MAP: Record<string, string> = {
  "1M": "1m",
  "5M": "5m",
  "15M": "15m",
};

const BYBIT_INTERVAL_MAP: Record<string, string> = {
  "1M": "1",
  "5M": "5",
  "15M": "15",
};

interface CandlesPayload {
  candles: Candle[];
  source: string;
  timeframe: string;
  count: number;
}

const candlesMemoryCache = new Map<string, { payload: CandlesPayload; expiresAt: number }>();
const inFlightCandles = new Map<string, Promise<CandlesPayload | null>>();

function normalizeTimeframe(raw: string | null): "1M" | "5M" | "15M" {
  const upper = (raw || "1M").toUpperCase();
  if (upper === "5M" || upper === "15M") return upper;
  return "1M";
}

function normalizeLimit(raw: string | null): number {
  const parsed = parseInt(raw || "150", 10);
  if (!Number.isFinite(parsed)) return 150;
  if (parsed <= 100) return Math.max(30, parsed);
  if (parsed <= 150) return 150;
  return 200;
}

async function resolveUpstreamCandles(
  timeframe: "1M" | "5M" | "15M",
  limit: number
): Promise<CandlesPayload | null> {
  const binanceInterval = BINANCE_INTERVAL_MAP[timeframe] || "1m";

  // 1. Try Binance Futures Official Klines (XAUUSDT)
  try {
    const fapiUrl = `https://fapi.binance.com/fapi/v1/klines?symbol=XAUUSDT&interval=${binanceInterval}&limit=${limit}`;
    const res = await fetch(fapiUrl, {
      cache: "no-store",
      signal: AbortSignal.timeout(3500),
    });

    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) {
        const candles: Candle[] = data
          .map((item: (number | string)[]) => ({
            time: Math.floor(Number(item[0]) / 1000),
            open: parseFloat(String(item[1])),
            high: parseFloat(String(item[2])),
            low: parseFloat(String(item[3])),
            close: parseFloat(String(item[4])),
            volume: parseFloat(String(item[5])) || 0,
          }))
          .filter((c: Candle) => Number.isFinite(c.close) && c.close > 0)
          .sort((a: Candle, b: Candle) => a.time - b.time);

        if (candles.length > 0) {
          return {
            candles,
            source: "Binance Futures Official (XAUUSDT)",
            timeframe,
            count: candles.length,
          };
        }
      }
    }
  } catch (err) {
    console.warn("Server API: Binance Futures klines unavailable, trying Bybit...", err);
  }

  // 2. Try Bybit XAUUSDT (Direct Institutional Spot/Index Track)
  const bybitInterval = BYBIT_INTERVAL_MAP[timeframe] || "1";
  const bybitUrl = `https://api.bybit.com/v5/market/kline?category=linear&symbol=XAUUSDT&interval=${bybitInterval}&limit=${limit}`;

  try {
    const res = await fetch(bybitUrl, {
      cache: "no-store",
      signal: AbortSignal.timeout(3500),
    });

    if (res.ok) {
      const data = await res.json();
      if (data?.retCode === 0 && Array.isArray(data?.result?.list) && data.result.list.length > 0) {
        const candles: Candle[] = data.result.list
          .map((item: string[]) => ({
            time: Math.floor(Number(item[0]) / 1000),
            open: parseFloat(item[1]),
            high: parseFloat(item[2]),
            low: parseFloat(item[3]),
            close: parseFloat(item[4]),
            volume: parseFloat(item[5]) || 0,
          }))
          .filter((c: Candle) => Number.isFinite(c.close) && c.close > 0)
          .sort((a: Candle, b: Candle) => a.time - b.time);

        if (candles.length > 0) {
          return {
            candles,
            source: "Bybit Institutional Gold (XAUUSDT)",
            timeframe,
            count: candles.length,
          };
        }
      }
    }
  } catch (err) {
    console.warn("Server API: Bybit klines unavailable, falling back to Binance mirror...", err);
  }

  // 3. Try Binance Public Vision Mirror (PAXGUSDT)
  try {
    const binanceUrl = `https://data-api.binance.vision/api/v3/klines?symbol=PAXGUSDT&interval=${binanceInterval}&limit=${limit}`;
    const res = await fetch(binanceUrl, {
      cache: "no-store",
      signal: AbortSignal.timeout(3500),
    });

    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) {
        const candles: Candle[] = data
          .map((item: (number | string)[]) => ({
            time: Math.floor(Number(item[0]) / 1000),
            open: parseFloat(String(item[1])),
            high: parseFloat(String(item[2])),
            low: parseFloat(String(item[3])),
            close: parseFloat(String(item[4])),
            volume: parseFloat(String(item[5])) || 0,
          }))
          .filter((c: Candle) => Number.isFinite(c.close) && c.close > 0)
          .sort((a: Candle, b: Candle) => a.time - b.time);

        if (candles.length > 0) {
          return {
            candles,
            source: "Binance Bullion Engine (PAXG/USDT)",
            timeframe,
            count: candles.length,
          };
        }
      }
    }
  } catch (err) {
    console.warn("Server API: Binance mirror klines unavailable:", err);
  }

  return null;
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const timeframe = normalizeTimeframe(searchParams.get("timeframe"));
  const limit = normalizeLimit(searchParams.get("limit"));
  const cacheKey = `${timeframe}:${limit}`;

  const now = Date.now();
  const cached = candlesMemoryCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return NextResponse.json(cached.payload, { headers: CDN_CACHE_HEADERS });
  }

  let pending = inFlightCandles.get(cacheKey);
  if (!pending) {
    pending = resolveUpstreamCandles(timeframe, limit).finally(() => {
      inFlightCandles.delete(cacheKey);
    });
    inFlightCandles.set(cacheKey, pending);
  }

  const payload = await pending;

  if (payload) {
    candlesMemoryCache.set(cacheKey, {
      payload,
      expiresAt: Date.now() + MEMORY_TTL_MS,
    });
    return NextResponse.json(payload, { headers: CDN_CACHE_HEADERS });
  }

  return NextResponse.json(
    { error: "Unable to retrieve real-time market candles from upstream providers" },
    { status: 502, headers: { "Cache-Control": "no-store" } }
  );
}
