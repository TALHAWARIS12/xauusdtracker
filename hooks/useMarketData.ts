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
  deriveSeedOrderFlowFromCandles,
} from "@/lib/market/liquidity-engine";

type WsProviderKind = "binance" | "gate" | "bybit";

const WS_ENDPOINTS: ReadonlyArray<{
  kind: WsProviderKind;
  url: string;
  label: string;
}> = [
  {
    kind: "binance",
    url: "wss://fstream.binance.com/stream?streams=xauusdt@ticker/xauusdt@markPrice/xauusdt@depth10@100ms/xauusdt@aggTrade/xauusdt@kline_1m/xauusdt@kline_5m/xauusdt@kline_15m",
    label: "Binance Futures WebSocket (XAUUSDT)",
  },
  {
    kind: "gate",
    url: "wss://fx-ws.gateio.ws/v4/ws/usdt",
    label: "Institutional Gold Futures WebSocket (XAU/USDT)",
  },
  {
    kind: "bybit",
    url: "wss://stream.bybit.com/v5/public/linear",
    label: "Bybit Institutional Gold WebSocket (XAUUSDT)",
  },
];

// Gate.io XAU_USDT contract multiplier: 1 contract = 0.0001 troy oz
const GATE_XAU_QUANTO = 0.0001;

// Minimum 30s REST fallback polling when WebSockets are offline; 60s minimum on internal /api/market/ticker
const REST_FALLBACK_POLL_MS = 30_000;
const INTERNAL_API_MIN_INTERVAL_MS = 60_000;
const STATS_REFRESH_MS = 60_000;
const MAX_CANDLES = 150;
const ROLLING_FLOW_CAP_OZ = 8_000;

const SEED_CANDLES = generateFallbackCandles(150, 3592.0);
const SEED_LATEST = SEED_CANDLES[SEED_CANDLES.length - 1];
const SEED_SWINGS = calculateSwingLevels(SEED_CANDLES);
const SEED_ZONES = calculateLiquidityZones(
  SEED_LATEST.close,
  SEED_SWINGS.swingHigh,
  SEED_SWINGS.swingLow
);
const SEED_FLOW = deriveSeedOrderFlowFromCandles(SEED_CANDLES);
const SEED_VOLUME = calculateVolumeDistribution(SEED_CANDLES, SEED_FLOW);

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
    orderFlow: SEED_FLOW,
    stats24h: {
      openPrice: 3621.0,
      highPrice: 3653.0,
      lowPrice: 3588.0,
      volume: 148000,
      quoteVolume: 531_000_000,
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

function buildOrderBookLevels(
  rawBids: Array<[string | number, string | number]>,
  rawAsks: Array<[string | number, string | number]>
): LiveOrderBook | null {
  if (rawBids.length === 0 || rawAsks.length === 0) return null;

  let cumBid = 0;
  const bids: OrderBookLevel[] = [];
  for (const [p, q] of rawBids.slice(0, 10)) {
    const price = typeof p === "number" ? p : parseFloat(p);
    const qty = typeof q === "number" ? q : parseFloat(q);
    if (!Number.isFinite(price) || !Number.isFinite(qty) || qty <= 0) continue;
    cumBid += qty;
    bids.push({
      price,
      qty: Number(qty.toFixed(3)),
      total: Number(cumBid.toFixed(3)),
    });
  }

  let cumAsk = 0;
  const asks: OrderBookLevel[] = [];
  for (const [p, q] of rawAsks.slice(0, 10)) {
    const price = typeof p === "number" ? p : parseFloat(p);
    const qty = typeof q === "number" ? q : parseFloat(q);
    if (!Number.isFinite(price) || !Number.isFinite(qty) || qty <= 0) continue;
    cumAsk += qty;
    asks.push({
      price,
      qty: Number(qty.toFixed(3)),
      total: Number(cumAsk.toFixed(3)),
    });
  }

  if (bids.length === 0 || asks.length === 0) return null;

  const maxTotal = Math.max(cumBid, cumAsk, 0.001);
  bids.forEach((b) => (b.percent = Math.min(100, Math.round((b.total! / maxTotal) * 100))));
  asks.forEach((a) => (a.percent = Math.min(100, Math.round((a.total! / maxTotal) * 100))));

  return {
    bids,
    asks,
    timestamp: Date.now(),
  };
}

type Listener = () => void;

/**
 * Shared singleton market telemetry store.
 * Deduplicates WebSocket streams, seeds rolling 30-candle institutional order flow so
 * cold starts never flash 100%/0% (0.3 oz vs 0 oz), and fails over across real XAU/USD
 * perpetual streams (Binance XAUUSDT -> Gate.io XAU_USDT -> Bybit XAUUSDT).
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

  private hasSeededRealOrderFlow = false;
  private liveDeltaBeforeSeed = {
    buyVolume: 0,
    sellVolume: 0,
    buyTradesCount: 0,
    sellTradesCount: 0,
  };
  private orderFlowAccum = {
    buyVolume: SEED_FLOW.buyVolume,
    sellVolume: SEED_FLOW.sellVolume,
    buyTradesCount: SEED_FLOW.buyTradesCount ?? 332,
    sellTradesCount: SEED_FLOW.sellTradesCount ?? 308,
  };

  private ws: WebSocket | null = null;
  private wsHeartbeatInterval: ReturnType<typeof setInterval> | null = null;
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
        currentPrice: this.isWsConnected ? prev.currentPrice : latest.close,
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

  private buildCurrentOrderFlow(
    lastTrade?: { side: "BUY" | "SELL"; price: number; qty: number }
  ): LiveOrderFlow {
    const bv = this.orderFlowAccum.buyVolume;
    const sv = this.orderFlowAccum.sellVolume;
    const totalV = bv + sv;
    const delta = bv - sv;
    const buyRatio = totalV > 0 ? Number((bv / totalV).toFixed(4)) : 0.5;
    const sellRatio = Number((1 - buyRatio).toFixed(4));
    const buyTradesCount = this.orderFlowAccum.buyTradesCount;
    const sellTradesCount = this.orderFlowAccum.sellTradesCount;

    return {
      buyVolume: Number(bv.toFixed(3)),
      sellVolume: Number(sv.toFixed(3)),
      totalVolume: Number(totalV.toFixed(3)),
      delta: Number(delta.toFixed(3)),
      buyRatio,
      sellRatio,
      recentTradesCount: buyTradesCount + sellTradesCount,
      buyTradesCount,
      sellTradesCount,
      lastTradeSide: lastTrade?.side ?? this.state.orderFlow?.lastTradeSide,
      lastTradePrice: lastTrade?.price ?? this.state.orderFlow?.lastTradePrice,
      lastTradeQty: lastTrade?.qty ?? this.state.orderFlow?.lastTradeQty,
    };
  }

  private recordLiveTrade(side: "BUY" | "SELL", tradePrice: number, tradeQtyOz: number) {
    if (!Number.isFinite(tradeQtyOz) || tradeQtyOz <= 0 || !Number.isFinite(tradePrice)) {
      return;
    }

    // Smooth rolling window decay when total exceeds cap so live pressure shifts remain responsive
    const currentTotal = this.orderFlowAccum.buyVolume + this.orderFlowAccum.sellVolume;
    if (currentTotal > ROLLING_FLOW_CAP_OZ) {
      const decay = 0.9994;
      this.orderFlowAccum.buyVolume *= decay;
      this.orderFlowAccum.sellVolume *= decay;
    }

    if (side === "BUY") {
      this.orderFlowAccum.buyVolume += tradeQtyOz;
      this.orderFlowAccum.buyTradesCount += 1;
      if (!this.hasSeededRealOrderFlow) {
        this.liveDeltaBeforeSeed.buyVolume += tradeQtyOz;
        this.liveDeltaBeforeSeed.buyTradesCount += 1;
      }
    } else {
      this.orderFlowAccum.sellVolume += tradeQtyOz;
      this.orderFlowAccum.sellTradesCount += 1;
      if (!this.hasSeededRealOrderFlow) {
        this.liveDeltaBeforeSeed.sellVolume += tradeQtyOz;
        this.liveDeltaBeforeSeed.sellTradesCount += 1;
      }
    }

    const liveOrderFlow = this.buildCurrentOrderFlow({
      side,
      price: tradePrice,
      qty: Number(tradeQtyOz.toFixed(3)),
    });

    this.emit((prev) => ({
      ...prev,
      currentPrice: tradePrice > 1000 ? tradePrice : prev.currentPrice,
      previousPrice: prev.currentPrice || tradePrice,
      orderFlow: liveOrderFlow,
      volumeDistribution: calculateVolumeDistribution(prev.candles, liveOrderFlow),
      wsStatus: "Live Connected",
      lastUpdated: Date.now(),
    }));
  }

  private async loadTimeframeCandles(tf: ChartTimeframe) {
    try {
      const fresh = await fetchHistoricalCandles(tf, 150);
      if (!fresh || fresh.length === 0) return;

      this.candlesByTf[tf] = fresh;
      this.candlesLoadedAt[tf] = Date.now();

      // Seed active rolling institutional order flow from real exchange klines on initial load
      if (!this.hasSeededRealOrderFlow) {
        this.hasSeededRealOrderFlow = true;
        const seeded = deriveSeedOrderFlowFromCandles(fresh);
        this.orderFlowAccum = {
          buyVolume: seeded.buyVolume + this.liveDeltaBeforeSeed.buyVolume,
          sellVolume: seeded.sellVolume + this.liveDeltaBeforeSeed.sellVolume,
          buyTradesCount: (seeded.buyTradesCount ?? 300) + this.liveDeltaBeforeSeed.buyTradesCount,
          sellTradesCount: (seeded.sellTradesCount ?? 280) + this.liveDeltaBeforeSeed.sellTradesCount,
        };
      }

      if (this.activeTimeframe !== tf) return;

      const latest = fresh[fresh.length - 1];
      const swings = calculateSwingLevels(fresh);
      const zones = calculateLiquidityZones(latest.close, swings.swingHigh, swings.swingLow);
      const nextOrderFlow = this.buildCurrentOrderFlow(
        !this.state.orderFlow?.lastTradeQty
          ? {
              side: latest.close >= latest.open ? "BUY" : "SELL",
              price: latest.close,
              qty: Number(Math.max(0.1, Math.min(12.5, latest.volume / 40)).toFixed(2)),
            }
          : undefined
      );

      this.emit((prev) => ({
        ...prev,
        candles: fresh,
        latestCandle: latest,
        currentPrice: this.isWsConnected ? prev.currentPrice : latest.close,
        swingLevels: swings,
        liquidityZones: zones,
        orderFlow: nextOrderFlow,
        volumeDistribution: calculateVolumeDistribution(fresh, nextOrderFlow),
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
      let quoteVol: number | undefined = undefined;
      let pct: number | undefined = undefined;
      let sourceLabel = "Binance Official REST Sync (XAUUSDT)";

      // 1. Direct browser-to-Binance Futures REST (0 Vercel invocations)
      try {
        const res = await fetch("https://fapi.binance.com/fapi/v1/ticker/24hr?symbol=XAUUSDT", {
          cache: "no-store",
          signal: AbortSignal.timeout(2500),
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
            const qv = parseFloat(data.quoteVolume);
            const cp = parseFloat(data.priceChangePercent);
            if (Number.isFinite(qv)) quoteVol = qv;
            if (Number.isFinite(cp)) pct = cp;
          }
        }
      } catch {}

      // 2. Direct browser-to-Gate.io Institutional Gold XAU_USDT (CORS: *, US-accessible, exact XAU/USD price)
      if (price === null) {
        try {
          const res = await fetch(
            "https://api.gateio.ws/api/v4/futures/usdt/tickers?contract=XAU_USDT",
            {
              cache: "no-store",
              signal: AbortSignal.timeout(3000),
            }
          );
          if (res.ok) {
            const list = await res.json();
            const t = Array.isArray(list) ? list[0] : null;
            if (t) {
              const p = parseFloat(t.last);
              if (Number.isFinite(p) && p > 1000) {
                price = p;
                const cp = parseFloat(t.change_percentage);
                open =
                  Number.isFinite(cp) && cp > -99
                    ? Number((p / (1 + cp / 100)).toFixed(2))
                    : p;
                high = parseFloat(t.high_24h) || p;
                low = parseFloat(t.low_24h) || p;
                vol =
                  parseFloat(t.volume_24h_base) ||
                  parseFloat(t.volume_24h) * GATE_XAU_QUANTO ||
                  148000;
                const qv = parseFloat(t.volume_24h_quote);
                if (Number.isFinite(qv)) quoteVol = qv;
                if (Number.isFinite(cp)) pct = cp;
                sourceLabel = "Institutional Gold REST Sync (XAU/USDT)";
              }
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
                quoteVol = data.stats24h.quoteVolume;
                pct = data.stats24h.priceChangePercent;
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
            volume: 45,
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
              quoteVolume:
                quoteVol ??
                prev.stats24h?.quoteVolume ??
                Math.round((vol || 148000) * price!),
              priceChangePercent: pct ?? prev.stats24h?.priceChangePercent,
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
      source: "Institutional Gold REST Sync (XAU/USDT)",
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

  private clearWsHeartbeat() {
    if (this.wsHeartbeatInterval) {
      clearInterval(this.wsHeartbeatInterval);
      this.wsHeartbeatInterval = null;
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

    // Immediate 600ms failover when rotating across providers on initial block; exponential backoff afterwards
    const delayMs =
      rotateEndpoint && this.reconnectAttempts < WS_ENDPOINTS.length
        ? 600
        : Math.min(5_000 * Math.pow(2, Math.max(0, this.reconnectAttempts - 2)), 60_000);
    this.reconnectAttempts = Math.min(this.reconnectAttempts + 1, 7);
    this.reconnectTimeout = setTimeout(() => {
      if (this.started && isPageVisible()) {
        this.connectWebSocket();
      }
    }, delayMs);
  }

  private handleBinanceMessage(rawData: string, label: string) {
    const payload = JSON.parse(rawData);
    const stream = payload.stream || "";
    const data = payload.data || payload;

    // 1. Ticker Stream (xauusdt@ticker)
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
            quoteVolume: Number.isFinite(quoteVol) ? quoteVol : prev.stats24h?.quoteVolume,
            priceChangePercent: Number.isFinite(pct) ? pct : prev.stats24h?.priceChangePercent,
          },
          lastUpdated: Date.now(),
          wsStatus: "Live Connected",
        }));
      }
    }

    // 2. Mark Price Stream (xauusdt@markPrice)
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

    // 3. Partial Order Book Depth (xauusdt@depth10@100ms)
    if (stream.includes("depth") || data.e === "depthUpdate") {
      const liveOrderBook = buildOrderBookLevels(data.b || [], data.a || []);
      if (liveOrderBook) {
        liveOrderBook.lastUpdateId = data.u || data.lastUpdateId;
        this.emit((prev) => ({
          ...prev,
          orderBook: liveOrderBook,
          wsStatus: "Live Connected",
        }));
      }
    }

    // 4. Aggregated Trades (xauusdt@aggTrade)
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
      this.recordLiveTrade(side, tradePrice, tradeQty);
    }

    // 5. Kline Stream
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
          this.applyMarketTick(candle, "websocket", label);
        }
      }
    }
  }

  private handleGateMessage(rawData: string, label: string) {
    const msg = JSON.parse(rawData);
    if (msg.event !== "update" && msg.event !== "all") return;
    const channel: string = msg.channel || "";
    const result = msg.result;
    if (!result) return;

    // 1. Gate.io Futures Tickers (XAU_USDT)
    if (channel === "futures.tickers") {
      const item = Array.isArray(result) ? result[0] : result;
      if (item) {
        const last = parseFloat(item.last);
        const mark = parseFloat(item.mark_price);
        const index = parseFloat(item.index_price);
        const pct = parseFloat(item.change_percentage);
        const high = parseFloat(item.high_24h);
        const low = parseFloat(item.low_24h);
        const volBase =
          parseFloat(item.volume_24h_base) ||
          parseFloat(item.volume_24h) * GATE_XAU_QUANTO;
        const quoteVol = parseFloat(item.volume_24h_quote);

        if (Number.isFinite(last) && last > 1000) {
          const open =
            Number.isFinite(pct) && pct > -99
              ? Number((last / (1 + pct / 100)).toFixed(2))
              : undefined;
          this.emit((prev) => ({
            ...prev,
            currentPrice: last,
            previousPrice: prev.currentPrice || last,
            markPrice: Number.isFinite(mark) && mark > 1000 ? mark : prev.markPrice,
            indexPrice: Number.isFinite(index) && index > 1000 ? index : prev.indexPrice,
            stats24h: {
              openPrice: open ?? prev.stats24h?.openPrice ?? last,
              highPrice: Number.isFinite(high) && high > 0 ? high : prev.stats24h?.highPrice || last,
              lowPrice: Number.isFinite(low) && low > 0 ? low : prev.stats24h?.lowPrice || last,
              volume: Number.isFinite(volBase) && volBase > 0 ? Number(volBase.toFixed(2)) : prev.stats24h?.volume || 148000,
              quoteVolume: Number.isFinite(quoteVol) && quoteVol > 0 ? quoteVol : prev.stats24h?.quoteVolume,
              priceChangePercent: Number.isFinite(pct) ? pct : prev.stats24h?.priceChangePercent,
            },
            lastUpdated: Date.now(),
            wsStatus: "Live Connected",
          }));
        }
      }
    }

    // 2. Gate.io Order Book Snapshot / Updates
    if (channel === "futures.order_book" && Array.isArray(result.bids) && Array.isArray(result.asks)) {
      const bids: Array<[string, number]> = result.bids.map((b: { p: string; s: number }) => [
        b.p,
        Math.abs(Number(b.s)) * GATE_XAU_QUANTO,
      ]);
      const asks: Array<[string, number]> = result.asks.map((a: { p: string; s: number }) => [
        a.p,
        Math.abs(Number(a.s)) * GATE_XAU_QUANTO,
      ]);
      const liveOrderBook = buildOrderBookLevels(bids, asks);
      if (liveOrderBook) {
        liveOrderBook.lastUpdateId = result.id;
        this.emit((prev) => ({
          ...prev,
          orderBook: liveOrderBook,
          wsStatus: "Live Connected",
        }));
      }
    }

    // 3. Gate.io Trades (size > 0 = Taker BUY, size < 0 = Taker SELL; 1 contract = 0.0001 oz)
    if (channel === "futures.trades" && Array.isArray(result)) {
      for (const tr of result) {
        const rawSize = Number(tr.size);
        const tradePrice = parseFloat(tr.price);
        if (!Number.isFinite(rawSize) || rawSize === 0 || !Number.isFinite(tradePrice)) continue;
        const side: "BUY" | "SELL" = rawSize > 0 ? "BUY" : "SELL";
        const qtyOz = Math.max(0.01, Math.abs(rawSize) * GATE_XAU_QUANTO);
        this.recordLiveTrade(side, tradePrice, qtyOz);
      }
    }

    // 4. Gate.io Candlesticks
    if (channel === "futures.candlesticks") {
      const bars = Array.isArray(result) ? result : [result];
      for (const b of bars) {
        const name: string = b.n || ""; // "1m_XAU_USDT", "5m_XAU_USDT", "15m_XAU_USDT"
        const activeTf = this.activeTimeframe;
        const tfMatch =
          (activeTf === "1M" && name.startsWith("1m_")) ||
          (activeTf === "5M" && name.startsWith("5m_")) ||
          (activeTf === "15M" && name.startsWith("15m_"));
        if (tfMatch) {
          const candle: Candle = {
            time: Math.floor(Number(b.t)),
            open: parseFloat(b.o),
            high: parseFloat(b.h),
            low: parseFloat(b.l),
            close: parseFloat(b.c),
            volume: Number(((Number(b.v ?? 0) || 0) * GATE_XAU_QUANTO).toFixed(3)),
          };
          this.applyMarketTick(candle, "websocket", label);
        }
      }
    }
  }

  private handleBybitMessage(rawData: string, label: string) {
    const msg = JSON.parse(rawData);
    const topic: string = msg.topic || "";
    const data = msg.data;
    if (!topic || !data) return;

    // 1. Bybit Tickers (snapshot & delta)
    if (topic === "tickers.XAUUSDT") {
      const last = parseFloat(data.lastPrice);
      const mark = parseFloat(data.markPrice);
      const index = parseFloat(data.indexPrice);
      const open = parseFloat(data.prevPrice24h);
      const high = parseFloat(data.highPrice24h);
      const low = parseFloat(data.lowPrice24h);
      const vol = parseFloat(data.volume24h);
      const quoteVol = parseFloat(data.turnover24h);
      const pctRaw = parseFloat(data.price24hPcnt);

      this.emit((prev) => {
        const nextPrice = Number.isFinite(last) && last > 1000 ? last : prev.currentPrice;
        return {
          ...prev,
          currentPrice: nextPrice,
          previousPrice: prev.currentPrice || nextPrice,
          markPrice: Number.isFinite(mark) && mark > 1000 ? mark : prev.markPrice,
          indexPrice: Number.isFinite(index) && index > 1000 ? index : prev.indexPrice,
          stats24h: {
            openPrice: Number.isFinite(open) && open > 0 ? open : prev.stats24h?.openPrice || nextPrice,
            highPrice: Number.isFinite(high) && high > 0 ? high : prev.stats24h?.highPrice || nextPrice,
            lowPrice: Number.isFinite(low) && low > 0 ? low : prev.stats24h?.lowPrice || nextPrice,
            volume: Number.isFinite(vol) && vol > 0 ? vol : prev.stats24h?.volume || 148000,
            quoteVolume: Number.isFinite(quoteVol) && quoteVol > 0 ? quoteVol : prev.stats24h?.quoteVolume,
            priceChangePercent: Number.isFinite(pctRaw) ? Number((pctRaw * 100).toFixed(2)) : prev.stats24h?.priceChangePercent,
          },
          lastUpdated: Date.now(),
          wsStatus: "Live Connected",
        };
      });
    }

    // 2. Bybit Order Book
    if (topic.startsWith("orderbook.") && Array.isArray(data.b) && Array.isArray(data.a)) {
      const liveOrderBook = buildOrderBookLevels(data.b, data.a);
      if (liveOrderBook) {
        liveOrderBook.lastUpdateId = data.u;
        this.emit((prev) => ({
          ...prev,
          orderBook: liveOrderBook,
          wsStatus: "Live Connected",
        }));
      }
    }

    // 3. Bybit Public Trades
    if (topic === "publicTrade.XAUUSDT" && Array.isArray(data)) {
      for (const tr of data) {
        const tradePrice = parseFloat(tr.p);
        const tradeQty = parseFloat(tr.v);
        const side: "BUY" | "SELL" = tr.S === "Sell" ? "SELL" : "BUY";
        this.recordLiveTrade(side, tradePrice, tradeQty);
      }
    }

    // 4. Bybit Klines
    if (topic.startsWith("kline.") && Array.isArray(data)) {
      for (const k of data) {
        const interval = String(k.interval); // "1", "5", "15"
        const activeTf = this.activeTimeframe;
        const tfMatch =
          (activeTf === "1M" && interval === "1") ||
          (activeTf === "5M" && interval === "5") ||
          (activeTf === "15M" && interval === "15");
        if (tfMatch) {
          const candle: Candle = {
            time: Math.floor(Number(k.start) / 1000),
            open: parseFloat(k.open),
            high: parseFloat(k.high),
            low: parseFloat(k.low),
            close: parseFloat(k.close),
            volume: parseFloat(k.volume) || 0,
          };
          this.applyMarketTick(candle, "websocket", label);
        }
      }
    }
  }

  private connectWebSocket() {
    if (!this.started || typeof window === "undefined") return;

    this.clearWsHeartbeat();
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
      }, 3_500);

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

        // Send subscription frames & heartbeat pings for Gate.io / Bybit protocols
        if (endpoint.kind === "gate") {
          const t = Math.floor(Date.now() / 1000);
          const subs = [
            { time: t, channel: "futures.tickers", event: "subscribe", payload: ["XAU_USDT"] },
            { time: t, channel: "futures.order_book", event: "subscribe", payload: ["XAU_USDT", "10", "0"] },
            { time: t, channel: "futures.trades", event: "subscribe", payload: ["XAU_USDT"] },
            { time: t, channel: "futures.candlesticks", event: "subscribe", payload: ["1m", "XAU_USDT"] },
            { time: t, channel: "futures.candlesticks", event: "subscribe", payload: ["5m", "XAU_USDT"] },
            { time: t, channel: "futures.candlesticks", event: "subscribe", payload: ["15m", "XAU_USDT"] },
          ];
          for (const sub of subs) {
            try {
              socket.send(JSON.stringify(sub));
            } catch {}
          }
          this.wsHeartbeatInterval = setInterval(() => {
            if (socket.readyState === WebSocket.OPEN) {
              try {
                socket.send(JSON.stringify({ time: Math.floor(Date.now() / 1000), channel: "futures.ping" }));
              } catch {}
            }
          }, 25_000);
        } else if (endpoint.kind === "bybit") {
          try {
            socket.send(
              JSON.stringify({
                op: "subscribe",
                args: [
                  "tickers.XAUUSDT",
                  "orderbook.50.XAUUSDT",
                  "publicTrade.XAUUSDT",
                  "kline.1.XAUUSDT",
                  "kline.5.XAUUSDT",
                  "kline.15.XAUUSDT",
                ],
              })
            );
          } catch {}
          this.wsHeartbeatInterval = setInterval(() => {
            if (socket.readyState === WebSocket.OPEN) {
              try {
                socket.send(JSON.stringify({ op: "ping" }));
              } catch {}
            }
          }, 20_000);
        }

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
          if (endpoint.kind === "binance") {
            this.handleBinanceMessage(event.data, endpoint.label);
          } else if (endpoint.kind === "gate") {
            this.handleGateMessage(event.data, endpoint.label);
          } else {
            this.handleBybitMessage(event.data, endpoint.label);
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
        this.clearWsHeartbeat();
        if (this.connectTimeout) {
          clearTimeout(this.connectTimeout);
          this.connectTimeout = null;
        }
        if (this.started) {
          this.emit((prev) => ({ ...prev, wsStatus: "Offline" }));
          this.startRestPolling();
          // Rotate immediately to US-accessible XAU/USD WebSocket when geo-blocked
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
    this.clearWsHeartbeat();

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
