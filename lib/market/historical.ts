import { Candle, Ticker24h } from "./types";

export type ChartTimeframe = "1M" | "5M" | "15M";

const BYBIT_INTERVAL: Record<ChartTimeframe, string> = {
  "1M": "1",
  "5M": "5",
  "15M": "15",
};

const BINANCE_INTERVAL: Record<ChartTimeframe, string> = {
  "1M": "1m",
  "5M": "5m",
  "15M": "15m",
};

const TIMEFRAME_MINUTES: Record<ChartTimeframe, number> = {
  "1M": 1,
  "5M": 5,
  "15M": 15,
};

const BROWSER_CACHE_TTL_MS = 60_000;

const browserCandlesCache = new Map<string, { candles: Candle[]; expiresAt: number }>();
const browserCandlesInFlight = new Map<string, Promise<Candle[]>>();

let browserStatsCache: { stats: Ticker24h; expiresAt: number } | null = null;
let browserStatsInFlight: Promise<Ticker24h> | null = null;

type BinanceRawKline = [
  number, // 0: Open time (ms)
  string, // 1: Open
  string, // 2: High
  string, // 3: Low
  string, // 4: Close
  string, // 5: Volume
  number, // 6: Close time
  string, // 7: Quote asset volume
  number, // 8: Number of trades
  string, // 9: Taker buy base asset volume
  string, // 10: Taker buy quote asset volume
  string  // 11: Ignore
];

/**
 * Transforms raw Binance kline array into strictly-typed Candle array
 */
function parseBinanceKlines(raw: BinanceRawKline[]): Candle[] {
  if (!Array.isArray(raw)) {
    throw new Error("Invalid klines payload: expected array");
  }

  return raw.map((item) => {
    const openTimeMs = Number(item[0]);
    const open = parseFloat(item[1]);
    const high = parseFloat(item[2]);
    const low = parseFloat(item[3]);
    const close = parseFloat(item[4]);
    const volume = parseFloat(item[5]);

    return {
      time: Math.floor(openTimeMs / 1000), // UTC seconds
      open: isNaN(open) ? 0 : open,
      high: isNaN(high) ? 0 : high,
      low: isNaN(low) ? 0 : low,
      close: isNaN(close) ? 0 : close,
      volume: isNaN(volume) ? 0 : volume,
    };
  });
}

/**
 * Transforms Bybit linear kline array into strictly-typed Candle array (sorted ascending)
 */
function parseBybitKlines(list: string[][]): Candle[] {
  if (!Array.isArray(list)) {
    throw new Error("Invalid Bybit klines payload: expected array");
  }

  return list
    .map((item) => {
      const openTimeMs = Number(item[0]);
      const open = parseFloat(item[1]);
      const high = parseFloat(item[2]);
      const low = parseFloat(item[3]);
      const close = parseFloat(item[4]);
      const volume = parseFloat(item[5]);

      return {
        time: Math.floor(openTimeMs / 1000), // UTC seconds
        open: isNaN(open) ? 0 : open,
        high: isNaN(high) ? 0 : high,
        low: isNaN(low) ? 0 : low,
        close: isNaN(close) ? 0 : close,
        volume: isNaN(volume) ? 0 : volume,
      };
    })
    .filter((c) => c.close > 0)
    .sort((a, b) => a.time - b.time);
}

/**
 * Generates realistic synthetic historical candles around standard gold pricing
 * if both external exchange endpoints are blocked by the ISP or network firewall.
 */
export function generateFallbackCandles(
  count = 100,
  basePrice = 4060.0,
  intervalMinutes = 1
): Candle[] {
  const candles: Candle[] = [];
  const stepSeconds = (intervalMinutes || 1) * 60;
  const now = Math.floor(Date.now() / (stepSeconds * 1000)) * stepSeconds;
  let current = basePrice - 8.5;

  for (let i = count - 1; i >= 0; i--) {
    const time = now - i * stepSeconds;
    const meanReversion = (basePrice - current) * 0.04;
    const wave = Math.sin(i / 8) * 1.4;
    const noise = (Math.random() - 0.49) * 2.0;
    const change = meanReversion + wave + noise;

    const open = Number(current.toFixed(2));
    const close = Number((open + change).toFixed(2));
    const wickHigh = Math.abs(Math.random() * 1.6);
    const wickLow = Math.abs(Math.random() * 1.6);
    const high = Number((Math.max(open, close) + wickHigh).toFixed(2));
    const low = Number((Math.min(open, close) - wickLow).toFixed(2));
    const volume = Number((25 + Math.random() * 75).toFixed(2));

    candles.push({ time, open, high, low, close, volume });
    current = close;
  }

  return candles;
}

/**
 * Aggregates 1-minute candles into higher timeframes (e.g., 5-minute or 15-minute bars).
 */
export function aggregateCandles(candles: Candle[], timeframeMinutes = 1): Candle[] {
  if (!candles || candles.length === 0 || timeframeMinutes <= 1) {
    return candles;
  }

  const intervalSeconds = timeframeMinutes * 60;
  const groups = new Map<number, Candle[]>();

  for (const c of candles) {
    const bucketTime = Math.floor(c.time / intervalSeconds) * intervalSeconds;
    const group = groups.get(bucketTime) || [];
    group.push(c);
    groups.set(bucketTime, group);
  }

  const aggregated: Candle[] = [];
  for (const [bucketTime, group] of groups.entries()) {
    group.sort((a, b) => a.time - b.time);
    const open = group[0].open;
    const close = group[group.length - 1].close;
    let high = -Infinity;
    let low = Infinity;
    let volume = 0;

    for (const c of group) {
      if (c.high > high) high = c.high;
      if (c.low < low) low = c.low;
      volume += c.volume;
    }

    aggregated.push({
      time: bucketTime,
      open,
      high: Number(high.toFixed(2)),
      low: Number(low.toFixed(2)),
      close,
      volume: Number(volume.toFixed(2)),
    });
  }

  return aggregated.sort((a, b) => a.time - b.time);
}

async function fetchHistoricalCandlesUncached(
  timeframe: ChartTimeframe,
  requestedLimit: number,
  isBrowser: boolean
): Promise<Candle[]> {
  const binanceInterval = BINANCE_INTERVAL[timeframe] || "1m";

  // Tier 1: Binance Futures Official Klines (XAUUSDT) — direct CORS-enabled public endpoint
  try {
    const fapiUrl = `https://fapi.binance.com/fapi/v1/klines?symbol=XAUUSDT&interval=${binanceInterval}&limit=${requestedLimit}`;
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

        if (candles.length > 0) return candles;
      }
    }
  } catch {}

  // Tier 2: Bybit Direct XAUUSDT Linear Klines
  const bybitInterval = BYBIT_INTERVAL[timeframe] || "1";
  const bybitUrl = `https://api.bybit.com/v5/market/kline?category=linear&symbol=XAUUSDT&interval=${bybitInterval}&limit=${requestedLimit}`;

  try {
    const res = await fetch(bybitUrl, {
      cache: "no-store",
      signal: AbortSignal.timeout(3500),
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.retCode === 0 && Array.isArray(data?.result?.list)) {
        const candles = parseBybitKlines(data.result.list);
        if (candles.length > 0) return candles;
      }
    }
  } catch {}

  // Tier 3: Binance PAXGUSDT (Global Non-Geo-Blocked Public Vision Mirror)
  const mirrorBinanceUrl = `https://data-api.binance.vision/api/v3/klines?symbol=PAXGUSDT&interval=${binanceInterval}&limit=${requestedLimit}`;

  try {
    const res = await fetch(mirrorBinanceUrl, {
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
    if (res.ok) {
      const data: BinanceRawKline[] = await res.json();
      const candles = parseBinanceKlines(data);
      if (candles.length > 0) return candles;
    }
  } catch {}

  // Tier 4 (Browser Fallback Only): CDN-cached Next.js API (/api/market/candles)
  if (isBrowser) {
    try {
      const res = await fetch(
        `/api/market/candles?timeframe=${timeframe}&limit=${requestedLimit}`,
        { signal: AbortSignal.timeout(3500) }
      );
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.candles) && data.candles.length >= 20) {
          return data.candles;
        }
      }
    } catch {}
  } else {
    // Server-side secondary Binance mirror fallback
    const primaryBinanceUrl = `https://api.binance.com/api/v3/klines?symbol=PAXGUSDT&interval=${binanceInterval}&limit=${requestedLimit}`;
    try {
      const res = await fetch(primaryBinanceUrl, {
        cache: "no-store",
        signal: AbortSignal.timeout(3000),
      });
      if (res.ok) {
        const data: BinanceRawKline[] = await res.json();
        const candles = parseBinanceKlines(data);
        if (candles.length > 0) return candles;
      }
    } catch {}
  }

  // Tier 5: Fallback Candles
  return generateFallbackCandles(requestedLimit, 4060.0, TIMEFRAME_MINUTES[timeframe]);
}

/**
 * Fetches historical candles for gold with direct public exchange feeds first,
 * shared 60s in-memory + in-flight deduplication in the browser, and CDN-cached
 * `/api/market/candles` only when direct exchange endpoints are blocked by firewall.
 */
export async function fetchHistoricalCandles(
  timeframe: ChartTimeframe = "1M",
  limit = 150
): Promise<Candle[]> {
  const isBrowser = typeof window !== "undefined";
  const requestedLimit = Math.min(Math.max(limit, 30), 200);

  if (!isBrowser) {
    return fetchHistoricalCandlesUncached(timeframe, requestedLimit, false);
  }

  const key = `${timeframe}:${requestedLimit}`;
  const cached = browserCandlesCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.candles;
  }

  let pending = browserCandlesInFlight.get(key);
  if (!pending) {
    pending = fetchHistoricalCandlesUncached(timeframe, requestedLimit, true).then(
      (candles) => {
        if (candles.length > 0) {
          browserCandlesCache.set(key, {
            candles,
            expiresAt: Date.now() + BROWSER_CACHE_TTL_MS,
          });
        }
        return candles;
      }
    ).finally(() => {
      browserCandlesInFlight.delete(key);
    });
    browserCandlesInFlight.set(key, pending);
  }

  return pending;
}

async function fetch24hStatsUncached(isBrowser: boolean): Promise<Ticker24h> {
  // Tier 1: Binance Futures Official Ticker (XAUUSDT)
  try {
    const fapiRes = await fetch("https://fapi.binance.com/fapi/v1/ticker/24hr?symbol=XAUUSDT", {
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
    if (fapiRes.ok) {
      const data = await fapiRes.json();
      const open = parseFloat(data.openPrice);
      const high = parseFloat(data.highPrice);
      const low = parseFloat(data.lowPrice);
      const vol = parseFloat(data.volume);
      if (Number.isFinite(open) && open > 1000) {
        return {
          openPrice: open,
          highPrice: high,
          lowPrice: low,
          volume: vol,
        };
      }
    }
  } catch {}

  // Tier 2: Bybit XAUUSDT Linear Ticker
  try {
    const res = await fetch(
      "https://api.bybit.com/v5/market/tickers?category=linear&symbol=XAUUSDT",
      { cache: "no-store", signal: AbortSignal.timeout(3000) }
    );
    if (res.ok) {
      const data = await res.json();
      const t = data?.result?.list?.[0];
      if (t) {
        const last = parseFloat(t.lastPrice);
        const open = parseFloat(t.prevPrice24h) || last;
        const high = parseFloat(t.highPrice24h) || last;
        const low = parseFloat(t.lowPrice24h) || last;
        const vol = parseFloat(t.volume24h) || 0;
        if (Number.isFinite(last) && last > 1000) {
          return {
            openPrice: open,
            highPrice: high,
            lowPrice: low,
            volume: vol,
          };
        }
      }
    }
  } catch {}

  // Tier 3: Binance Vision Mirror (Global Non-Geo-Blocked)
  try {
    const res = await fetch(
      "https://data-api.binance.vision/api/v3/ticker/24hr?symbol=PAXGUSDT",
      { cache: "no-store", signal: AbortSignal.timeout(3000) }
    );
    if (res.ok) {
      const raw = await res.json();
      const openPrice = parseFloat(raw.openPrice);
      if (Number.isFinite(openPrice) && openPrice > 0) {
        return {
          openPrice,
          highPrice: parseFloat(raw.highPrice) || openPrice,
          lowPrice: parseFloat(raw.lowPrice) || openPrice,
          volume: parseFloat(raw.volume) || 0,
        };
      }
    }
  } catch {}

  // Tier 4 (Browser Fallback Only): CDN-cached Internal Proxy API
  if (isBrowser) {
    try {
      const res = await fetch("/api/market/ticker", {
        signal: AbortSignal.timeout(3000),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.stats24h) {
          return data.stats24h;
        }
      }
    } catch {}
  }

  // Tier 5: Fallback stats
  return {
    openPrice: 4085.0,
    highPrice: 4120.0,
    lowPrice: 4052.0,
    volume: 24500,
  };
}

/**
 * Fetches 24-hour high, low, open, volume stats for Gold with 60s client deduplication.
 */
export async function fetch24hStats(): Promise<Ticker24h> {
  const isBrowser = typeof window !== "undefined";
  if (!isBrowser) {
    return fetch24hStatsUncached(false);
  }

  if (browserStatsCache && browserStatsCache.expiresAt > Date.now()) {
    return browserStatsCache.stats;
  }

  if (!browserStatsInFlight) {
    browserStatsInFlight = fetch24hStatsUncached(true)
      .then((stats) => {
        browserStatsCache = {
          stats,
          expiresAt: Date.now() + BROWSER_CACHE_TTL_MS,
        };
        return stats;
      })
      .finally(() => {
        browserStatsInFlight = null;
      });
  }

  return browserStatsInFlight;
}
