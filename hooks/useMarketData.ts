"use client";

import { useEffect, useState } from "react";
import {
  Candle,
  ConnectionMode,
  LiveOrderBook,
  LiveOrderFlow,
  MarketDataState,
  OrderBookLevel,
} from "@/lib/market/types";
import {
  ChartTimeframe,
  fetch24hStats,
  fetchHistoricalCandles,
  generateFallbackCandles,
} from "@/lib/market/historical";
import {
  calculateLiquidityZones,
  calculateSwingLevels,
  calculateVolumeDistribution,
} from "@/lib/market/liquidity-engine";

const WS_ENDPOINTS = [
  {
    url: "wss://fstream.binance.com/stream?streams=xauusdt@ticker/xauusdt@markPrice/xauusdt@depth10@100ms/xauusdt@aggTrade/xauusdt@kline_1m/xauusdt@kline_5m/xauusdt@kline_15m",
    label: "Binance Futures WebSocket (XAUUSDT)",
  },
  {
    url: "wss://data-stream.binance.vision/stream?streams=paxgusdt@ticker/paxgusdt@depth10@100ms/paxgusdt@aggTrade/paxgusdt@kline_1m/paxgusdt@kline_5m/paxgusdt@kline_15m",
    label: "Binance Bullion WebSocket (PAXG/XAU)",
  },
] as const;

// Minimum 30s REST fallback polling when WebSockets are offline; 60s minimum on internal /api/market/ticker
const REST_FALLBACK_POLL_MS = 30_000;
const INTERNAL_API_MIN_INTERVAL_MS = 60_000;
const STATS_REFRESH_MS = 60_000;
const MAX_CANDLES = 150;

// Benchmark seed initialized at ~$4,050 with zero mock ratios
const SEED_CANDLES = generateFallbackCandles(150, 4050.0);
const SEED_LATEST = SEED_CANDLES[SEED_CANDLES.length - 1];
const SEED_SWINGS = calculateSwingLevels(SEED_CANDLES);
const SEED_ZONES = calculateLiquidityZones(
  SEED_LATEST.close,
  SEED_SWINGS.swingHigh,
  SEED_SWINGS.swingLow
);
const SEED_VOLUME = calculateVolumeDistribution(SEED_CANDLES, null);

function createInitialMarketState(): MarketDataState {
  return {
    currentPrice: SEED_LATEST.close,
    previousPrice: SEED_LATEST.close,
    candles: SEED_CANDLES,
    latestCandle: SEED_LATEST,
    swingLevels: SEED_SWINGS,
    liquidityZones: SEED_ZONES,
    volumeDistribution: SEED_VOLUME,
    orderBook: null,
    orderFlow: null,
    stats24h: {
      openPrice: 4143.0,
      highPrice: 4151.0,
      lowPrice: 4043.0,
      volume: 148000,
    },
    connectionMode: "connecting",
    wsStatus: "Reconnecting",
    lastUpdated: Date.now(),
    error: null,
    isFallback: false,
    source: "Binance Futures 1:1 Live Engine (XAUUSDT)",
    latencyMs: 35,
    underlyingInstrument: "XAUUSDT (Perpetual / Spot Gold Bullion)",
    benchmarkAsset: "XAU/USD",
  };
}

function isPageVisible(): boolean {
  if (typeof document === "undefined") return true;
  return document.visibilityState === "visible";
}

type Listener = () => void;

/**
 * Shared singleton market telemetry store.
 * Deduplicates WebSocket streams, candle loads, and visibility-aware REST fallback
 * across all mounted components (`HomeSpotWidget`, `DashboardClient`, etc.).
 */
class SharedMarketDataStore {
  private state: MarketDataState = createInitialMarketState();
  private listeners = new Set<Listener>();
  private activeTimeframe: ChartTimeframe = "1M";

  private candlesByTf: Record<ChartTimeframe, Candle[]> = {
    "1M": SEED_CANDLES,
    "5M": [],
    "15M": [],
  };
  private candlesLoadedAt: Record<ChartTimeframe, number> = {
    "1M": 0,
    "5M": 0,
    "15M": 0,
  };

  private orderFlowAccum = {
    buyVolume: 0,
    sellVolume: 0,
    tradesCount: 0,
  };

  private ws: WebSocket | null = null;
  private wsEndpointIndex = 0;
  private reconnectAttempts = 0;
  private isWsConnected = false;

  private pollingInterval: ReturnType<typeof setInterval> | null = null;
  private statsInterval: ReturnType<typeof setInterval> | null = null;
  private reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
  private connectTimeout: ReturnType<typeof setTimeout> | null = null;
  private teardownTimeout: ReturnType<typeof setTimeout> | null = null;

  private restFallbackInFlight = false;
  private lastRestSyncAt = 0;
  private lastInternalApiCallAt = 0;
  private started = false;

  getSnapshot(): MarketDataState {
    return this.state;
  }

  private emit(updater: (prev: MarketDataState) => MarketDataState) {
    this.state = updater(this.state);
    this.listeners.forEach((l) => l());
  }

  subscribe(listener: Listener): () => void {
    if (this.teardownTimeout) {
      clearTimeout(this.teardownTimeout);
      this.teardownTimeout = null;
    }

    this.listeners.add(listener);
    if (!this.started && typeof window !== "undefined") {
      this.start();
    }

    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) {
        // Delay teardown briefly so client route transitions (/ -> /dashboard) reuse the live socket
        this.teardownTimeout = setTimeout(() => {
          if (this.listeners.size === 0) {
            this.stop();
          }
        }, 5_000);
      }
    };
  }

  setTimeframe(tf: ChartTimeframe) {
    const changed = this.activeTimeframe !== tf;
    this.activeTimeframe = tf;

    const cached = this.candlesByTf[tf];
    if (changed && cached && cached.length >= 20) {
      const latest = cached[cached.length - 1];
      const swings = calculateSwingLevels(cached);
      const zones = calculateLiquidityZones(latest.close, swings.swingHigh, swings.swingLow);
      this.emit((prev) => ({
        ...prev,
        candles: cached,
        latestCandle: latest,
        currentPrice: latest.close,
        swingLevels: swings,
        liquidityZones: zones,
        volumeDistribution: calculateVolumeDistribution(cached, prev.orderFlow),
      }));
    }

    if (typeof window !== "undefined") {
      const age = Date.now() - this.candlesLoadedAt[tf];
      if (age >= 60_000 || cached.length < 20) {
        void this.loadTimeframeCandles(tf);
      }
    }
  }

  private async loadTimeframeCandles(tf: ChartTimeframe) {
    try {
      const fresh = await fetchHistoricalCandles(tf, 150);
      if (!fresh || fresh.length === 0) return;

      this.candlesByTf[tf] = fresh;
      this.candlesLoadedAt[tf] = Date.now();

      if (this.activeTimeframe !== tf) return;

      const latest = fresh[fresh.length - 1];
      const swings = calculateSwingLevels(fresh);
      const zones = calculateLiquidityZones(latest.close, swings.swingHigh, swings.swingLow);

      this.emit((prev) => ({
        ...prev,
        candles: fresh,
        latestCandle: latest,
        currentPrice: this.isWsConnected ? prev.currentPrice : latest.close,
        swingLevels: swings,
        liquidityZones: zones,
        volumeDistribution: calculateVolumeDistribution(fresh, prev.orderFlow),
      }));
    } catch (err) {
      console.warn("Failed to load historical candles for timeframe", tf, err);
    }
  }

  private applyMarketTick(newCandle: Candle, mode: ConnectionMode, sourceLabel?: string) {
    if (
      !Number.isFinite(newCandle.close) ||
      newCandle.close <= 1000 ||
      newCandle.close >= 25000
    ) {
      return;
    }

    const activeTf = this.activeTimeframe;
    const currentList = this.candlesByTf[activeTf] || [];
    let nextList: Candle[];

    if (currentList.length === 0) {
      nextList = [newCandle];
    } else {
      const lastIndex = currentList.length - 1;
      const last = currentList[lastIndex];

      if (last.time === newCandle.time) {
        nextList = currentList.slice();
        nextList[lastIndex] = {
          ...newCandle,
          high: Math.max(last.high, newCandle.high),
          low: Math.min(last.low, newCandle.low),
        };
      } else if (newCandle.time > last.time) {
        nextList = [...currentList.slice(-(MAX_CANDLES - 1)), newCandle];
      } else {
        return;
      }
    }

    this.candlesByTf[activeTf] = nextList;

    const swingLevels = calculateSwingLevels(nextList);
    const liquidityZones = calculateLiquidityZones(
      newCandle.close,
      swingLevels.swingHigh,
      swingLevels.swingLow
    );

    this.emit((prev) => {
      const volumeDistribution = calculateVolumeDistribution(nextList, prev.orderFlow);
      return {
        ...prev,
        currentPrice: newCandle.close,
        previousPrice: prev.currentPrice || newCandle.close,
        candles: nextList,
        latestCandle: newCandle,
        swingLevels,
        liquidityZones,
        volumeDistribution,
        connectionMode: mode,
        lastUpdated: Date.now(),
        error: null,
        isFallback: mode === "polling",
        source: sourceLabel || prev.source,
      };
    });
  }

  private executeRestFallback = async () => {
    if (!isPageVisible() || this.restFallbackInFlight) return;
    this.restFallbackInFlight = true;

    try {
      let price: number | null = null;
      let high: number | null = null;
      let low: number | null = null;
      let open: number | null = null;
      let vol: number | null = null;
      let sourceLabel = "Binance Official REST Sync (XAUUSDT)";

      // 1. Direct browser-to-Binance Futures REST (0 Vercel invocations)
      try {
        const res = await fetch("https://fapi.binance.com/fapi/v1/ticker/24hr?symbol=XAUUSDT", {
          cache: "no-store",
          signal: AbortSignal.timeout(3000),
        });
        if (res.ok) {
          const data = await res.json();
          const p = parseFloat(data.lastPrice);
          if (Number.isFinite(p) && p > 1000) {
            price = p;
            open = parseFloat(data.openPrice);
            high = parseFloat(data.highPrice);
            low = parseFloat(data.lowPrice);
            vol = parseFloat(data.volume);
          }
        }
      } catch {}

      // 2. Direct browser-to-Binance Vision Global Mirror (non-geo-blocked, 0 Vercel invocations)
      if (price === null) {
        try {
          const res = await fetch(
            "https://data-api.binance.vision/api/v3/ticker/24hr?symbol=PAXGUSDT",
            {
              cache: "no-store",
              signal: AbortSignal.timeout(3000),
            }
          );
          if (res.ok) {
            const data = await res.json();
            const p = parseFloat(data.lastPrice);
            if (Number.isFinite(p) && p > 1000) {
              price = p;
              open = parseFloat(data.openPrice);
              high = parseFloat(data.highPrice);
              low = parseFloat(data.lowPrice);
              vol = parseFloat(data.volume);
              sourceLabel = "Binance Bullion REST Sync (PAXG/XAU)";
            }
          }
        } catch {}
      }

      // 3. Last-resort CDN-cached internal proxy (/api/market/ticker), strictly throttled >= 60,000ms
      const now = Date.now();
      if (price === null && now - this.lastInternalApiCallAt >= INTERNAL_API_MIN_INTERVAL_MS) {
        this.lastInternalApiCallAt = now;
        try {
          const res = await fetch("/api/market/ticker", {
            signal: AbortSignal.timeout(3000),
          });
          if (res.ok) {
            const data = await res.json();
            if (Number.isFinite(data.price) && data.price > 1000) {
              price = data.price;
              sourceLabel = data.source || "Institutional Gold REST Sync";
              if (data.stats24h) {
                open = data.stats24h.openPrice;
                high = data.stats24h.highPrice;
                low = data.stats24h.lowPrice;
                vol = data.stats24h.volume;
              }
            }
          }
        } catch {}
      }

      if (price !== null) {
        this.lastRestSyncAt = Date.now();
        const activeTf = this.activeTimeframe;
        const currentCandles = this.candlesByTf[activeTf] || [];
        const last = currentCandles.length > 0 ? currentCandles[currentCandles.length - 1] : null;
        const intervalMinutes = activeTf === "15M" ? 15 : activeTf === "5M" ? 5 : 1;
        const stepSeconds = intervalMinutes * 60;
        const bucketTime = Math.floor(Date.now() / (stepSeconds * 1000)) * stepSeconds;

        let candle: Candle;
        if (last && last.time === bucketTime) {
          candle = {
            ...last,
            close: price,
            high: Number(Math.max(last.high, price).toFixed(2)),
            low: Number(Math.min(last.low, price).toFixed(2)),
          };
        } else {
          const o = last ? last.close : price;
          candle = {
            time: bucketTime,
            open: o,
            high: Number(Math.max(price, o).toFixed(2)),
            low: Number(Math.min(price, o).toFixed(2)),
            close: price,
            volume: 10,
          };
        }

        if (!this.isWsConnected) {
          this.applyMarketTick(candle, "polling", sourceLabel);
        }

        if (open && high && low) {
          this.emit((prev) => ({
            ...prev,
            currentPrice: this.isWsConnected ? prev.currentPrice : price!,
            stats24h: {
              openPrice: open!,
              highPrice: high!,
              lowPrice: low!,
              volume: vol || prev.stats24h?.volume || 148000,
            },
          }));
        }
      }
    } finally {
      this.restFallbackInFlight = false;
    }
  };

  private startRestPolling() {
    if (this.pollingInterval) return;

    this.emit((prev) => ({
      ...prev,
      connectionMode: "polling",
      wsStatus: "Reconnecting",
      isFallback: true,
      source: "Binance Official REST Sync (XAUUSDT)",
    }));

    if (Date.now() - this.lastRestSyncAt >= REST_FALLBACK_POLL_MS) {
      void this.executeRestFallback();
    }

    this.pollingInterval = setInterval(() => {
      if (!isPageVisible() || this.isWsConnected) return;
      void this.executeRestFallback();
    }, REST_FALLBACK_POLL_MS);
  }

  private stopRestPolling() {
    if (this.pollingInterval) {
      clearInterval(this.pollingInterval);
      this.pollingInterval = null;
    }
  }

  private scheduleReconnect(rotateEndpoint: boolean) {
    if (!this.started) return;
    if (this.reconnectTimeout) clearTimeout(this.reconnectTimeout);

    if (rotateEndpoint) {
      this.wsEndpointIndex = (this.wsEndpointIndex + 1) % WS_ENDPOINTS.length;
    }

    if (!isPageVisible()) {
      return;
    }

    const delayMs = Math.min(5_000 * Math.pow(2, this.reconnectAttempts), 60_000);
    this.reconnectAttempts = Math.min(this.reconnectAttempts + 1, 5);
    this.reconnectTimeout = setTimeout(() => {
      if (this.started && isPageVisible()) {
        this.connectWebSocket();
      }
    }, delayMs);
  }

  private connectWebSocket() {
    if (!this.started || typeof window === "undefined") return;

    if (this.ws) {
      try {
        this.ws.onclose = null;
        this.ws.onerror = null;
        this.ws.onmessage = null;
        this.ws.close();
      } catch {}
      this.ws = null;
    }

    const endpoint = WS_ENDPOINTS[this.wsEndpointIndex];

    try {
      this.emit((prev) => ({ ...prev, wsStatus: "Reconnecting" }));
      const socket = new WebSocket(endpoint.url);
      this.ws = socket;

      if (this.connectTimeout) clearTimeout(this.connectTimeout);
      this.connectTimeout = setTimeout(() => {
        if (!this.isWsConnected && this.started) {
          try {
            socket.close();
          } catch {}
          this.startRestPolling();
        }
      }, 4_000);

      socket.onopen = () => {
        if (!this.started) {
          socket.close();
          return;
        }
        if (this.connectTimeout) {
          clearTimeout(this.connectTimeout);
          this.connectTimeout = null;
        }
        this.isWsConnected = true;
        this.reconnectAttempts = 0;
        this.stopRestPolling();

        this.emit((prev) => ({
          ...prev,
          connectionMode: "websocket",
          wsStatus: "Live Connected",
          isFallback: false,
          source: endpoint.label,
          latencyMs: 25,
        }));
      };

      socket.onmessage = (event) => {
        if (!this.started) return;
        try {
          const payload = JSON.parse(event.data);
          const stream = payload.stream || "";
          const data = payload.data || payload;

          // 1. Ticker Stream (@ticker): Real-time 24h metrics & Price
          if (stream.includes("ticker") || data.e === "24hrTicker") {
            const last = parseFloat(data.c);
            const open = parseFloat(data.o);
            const high = parseFloat(data.h);
            const low = parseFloat(data.l);
            const vol = parseFloat(data.v);
            const quoteVol = parseFloat(data.q);
            const pct = parseFloat(data.P);

            if (Number.isFinite(last) && last > 1000) {
              this.emit((prev) => ({
                ...prev,
                currentPrice: last,
                previousPrice: prev.currentPrice || last,
                stats24h: {
                  openPrice: Number.isFinite(open) && open > 0 ? open : prev.stats24h?.openPrice || last,
                  highPrice: Number.isFinite(high) && high > 0 ? high : prev.stats24h?.highPrice || last,
                  lowPrice: Number.isFinite(low) && low > 0 ? low : prev.stats24h?.lowPrice || last,
                  volume: Number.isFinite(vol) ? vol : prev.stats24h?.volume || 0,
                  quoteVolume: quoteVol,
                  priceChangePercent: pct,
                },
                lastUpdated: Date.now(),
                wsStatus: "Live Connected",
              }));
            }
          }

          // 2. Mark Price Stream (@markPrice)
          if (stream.includes("markPrice") || data.e === "markPriceUpdate") {
            const mark = parseFloat(data.p);
            const index = parseFloat(data.i);
            if (Number.isFinite(mark) && mark > 1000) {
              this.emit((prev) => ({
                ...prev,
                markPrice: mark,
                indexPrice: Number.isFinite(index) ? index : prev.indexPrice,
                wsStatus: "Live Connected",
              }));
            }
          }

          // 3. Partial Order Book Depth (@depth10@100ms)
          if (stream.includes("depth") || data.e === "depthUpdate") {
            const rawBids: [string, string][] = data.b || [];
            const rawAsks: [string, string][] = data.a || [];

            if (rawBids.length > 0 && rawAsks.length > 0) {
              let cumBid = 0;
              const bids: OrderBookLevel[] = rawBids.slice(0, 10).map(([p, q]) => {
                const qty = parseFloat(q);
                cumBid += qty;
                return {
                  price: parseFloat(p),
                  qty,
                  total: Number(cumBid.toFixed(3)),
                };
              });

              let cumAsk = 0;
              const asks: OrderBookLevel[] = rawAsks.slice(0, 10).map(([p, q]) => {
                const qty = parseFloat(q);
                cumAsk += qty;
                return {
                  price: parseFloat(p),
                  qty,
                  total: Number(cumAsk.toFixed(3)),
                };
              });

              const maxTotal = Math.max(cumBid, cumAsk, 1);
              bids.forEach((b) => (b.percent = Math.min(100, Math.round((b.total! / maxTotal) * 100))));
              asks.forEach((a) => (a.percent = Math.min(100, Math.round((a.total! / maxTotal) * 100))));

              const liveOrderBook: LiveOrderBook = {
                bids,
                asks,
                lastUpdateId: data.u || data.lastUpdateId,
                timestamp: Date.now(),
              };

              this.emit((prev) => ({
                ...prev,
                orderBook: liveOrderBook,
                wsStatus: "Live Connected",
              }));
            }
          }

          // 4. Aggregated Trades (@aggTrade): Real-Time Order Flow Delta
          if (
            stream.includes("aggTrade") ||
            stream.includes("trade") ||
            data.e === "aggTrade" ||
            data.e === "trade"
          ) {
            const tradePrice = parseFloat(data.p);
            const tradeQty = parseFloat(data.q);
            const isBuyerMaker = Boolean(data.m);
            const side: "BUY" | "SELL" = isBuyerMaker ? "SELL" : "BUY";

            if (Number.isFinite(tradeQty) && tradeQty > 0) {
              if (side === "BUY") {
                this.orderFlowAccum.buyVolume += tradeQty;
              } else {
                this.orderFlowAccum.sellVolume += tradeQty;
              }
              this.orderFlowAccum.tradesCount += 1;

              const bv = this.orderFlowAccum.buyVolume;
              const sv = this.orderFlowAccum.sellVolume;
              const totalV = bv + sv;
              const delta = bv - sv;

              const liveOrderFlow: LiveOrderFlow = {
                buyVolume: Number(bv.toFixed(3)),
                sellVolume: Number(sv.toFixed(3)),
                totalVolume: Number(totalV.toFixed(3)),
                delta: Number(delta.toFixed(3)),
                buyRatio: totalV > 0 ? Number((bv / totalV).toFixed(4)) : 0.5,
                sellRatio: totalV > 0 ? Number((sv / totalV).toFixed(4)) : 0.5,
                recentTradesCount: this.orderFlowAccum.tradesCount,
                lastTradeSide: side,
                lastTradePrice: tradePrice,
                lastTradeQty: tradeQty,
              };

              this.emit((prev) => ({
                ...prev,
                orderFlow: liveOrderFlow,
                volumeDistribution: calculateVolumeDistribution(prev.candles, liveOrderFlow),
                wsStatus: "Live Connected",
              }));
            }
          }

          // 5. Kline Stream: Real-Time Candlestick Bar
          if (stream.includes("kline") || data.e === "kline") {
            const k = data.k;
            if (k) {
              const interval = k.i; // "1m", "5m", "15m"
              const activeTf = this.activeTimeframe;
              const tfMatch =
                (activeTf === "1M" && interval === "1m") ||
                (activeTf === "5M" && interval === "5m") ||
                (activeTf === "15M" && interval === "15m");

              if (tfMatch) {
                const candle: Candle = {
                  time: Math.floor(k.t / 1000),
                  open: parseFloat(k.o),
                  high: parseFloat(k.h),
                  low: parseFloat(k.l),
                  close: parseFloat(k.c),
                  volume: parseFloat(k.v) || 0,
                };
                this.applyMarketTick(candle, "websocket", endpoint.label);
              }
            }
          }
        } catch {}
      };

      socket.onerror = () => {
        if (this.started && !this.isWsConnected) {
          this.emit((prev) => ({ ...prev, wsStatus: "Reconnecting" }));
        }
      };

      socket.onclose = () => {
        const wasConnected = this.isWsConnected;
        this.isWsConnected = false;
        if (this.connectTimeout) {
          clearTimeout(this.connectTimeout);
          this.connectTimeout = null;
        }
        if (this.started) {
          this.emit((prev) => ({ ...prev, wsStatus: "Offline" }));
          this.startRestPolling();
          // Rotate to non-geo-blocked mirror immediately if initial connection failed
          this.scheduleReconnect(!wasConnected);
        }
      };
    } catch {
      if (this.started) {
        this.startRestPolling();
        this.scheduleReconnect(true);
      }
    }
  }

  private handleVisibilityChange = () => {
    if (!this.started) return;
    if (isPageVisible()) {
      if (!this.isWsConnected) {
        this.reconnectAttempts = 0;
        this.connectWebSocket();
        if (Date.now() - this.lastRestSyncAt >= REST_FALLBACK_POLL_MS) {
          void this.executeRestFallback();
        }
      }
    }
  };

  private start() {
    this.started = true;
    void this.loadTimeframeCandles(this.activeTimeframe);
    void this.executeRestFallback();
    this.connectWebSocket();

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", this.handleVisibilityChange);
    }

    // Only sync 24h stats via REST (every 60s) when WebSocket is NOT connected AND tab is visible
    this.statsInterval = setInterval(async () => {
      if (!this.started || this.isWsConnected || !isPageVisible()) return;
      try {
        const stats = await fetch24hStats();
        if (this.started && stats) {
          this.emit((prev) => ({ ...prev, stats24h: stats }));
        }
      } catch {}
    }, STATS_REFRESH_MS);
  }

  private stop() {
    this.started = false;
    this.isWsConnected = false;
    this.stopRestPolling();

    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.handleVisibilityChange);
    }
    if (this.statsInterval) {
      clearInterval(this.statsInterval);
      this.statsInterval = null;
    }
    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
      this.reconnectTimeout = null;
    }
    if (this.connectTimeout) {
      clearTimeout(this.connectTimeout);
      this.connectTimeout = null;
    }
    if (this.ws) {
      try {
        this.ws.onclose = null;
        this.ws.close();
      } catch {}
      this.ws = null;
    }
  }
}

const marketStore = new SharedMarketDataStore();

export function useMarketData(timeframe: ChartTimeframe = "1M"): MarketDataState {
  const [marketState, setMarketState] = useState<MarketDataState>(() =>
    marketStore.getSnapshot()
  );

  useEffect(() => {
    marketStore.setTimeframe(timeframe);
  }, [timeframe]);

  useEffect(() => {
    setMarketState(marketStore.getSnapshot());
    return marketStore.subscribe(() => {
      setMarketState(marketStore.getSnapshot());
    });
  }, []);

  return marketState;
}
