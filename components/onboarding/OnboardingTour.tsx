"use client";

import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, RotateCcw, X } from "lucide-react";
import {
  ONBOARDING_VERSION,
  decideAutoStart,
  parseSessionProgress,
  sessionProgressKey,
  tourNavReducer,
  type AutoStartDecision,
  type TourNavAction,
} from "@/lib/onboarding/state";
import {
  fetchServerState,
  persistOutcome,
  readLocalCache,
  readSession,
  writeLocalCache,
  writeSession,
} from "@/lib/onboarding/client";
import {
  SHEET_BREAKPOINT,
  computePanelPlacement,
  computeScrollTarget,
  padRect,
  type Rect,
  type Size,
} from "@/lib/onboarding/placement";
import { ONBOARDING_STEPS, ONBOARDING_TOTAL_STEPS, type OnboardingStepMeta } from "@/lib/onboarding/steps";
import { StepContent, type ChartTimeframe, type LiveRef } from "@/components/onboarding/OnboardingStepContent";

/* -------------------------------- Config -------------------------------- */

const HEADER_INSET = 64; // sticky site header height (h-16)
const SPOT_PAD = 8;
const NAV_THROTTLE_MS = 160;
const TARGET_WAIT_MS = 2500;
const AUTO_OPEN_DELAY_MS = 700;
const CLOSE_ANIM_MS = 220;
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const Z_OVERLAY = 60; // above sticky header / support widget / modals (z-50)

/* -------------------------------- Helpers ------------------------------- */

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(mq.matches);
    update();
    mq.addEventListener?.("change", update);
    return () => mq.removeEventListener?.("change", update);
  }, []);
  return reduced;
}

/** Find a visible element by its stable `data-onboarding` attribute. */
function findTarget(name: string | undefined): HTMLElement | null {
  if (!name || typeof document === "undefined") return null;
  const nodes = document.querySelectorAll<HTMLElement>(`[data-onboarding="${name}"]`);
  for (const node of Array.from(nodes)) {
    const r = node.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return node;
  }
  return null;
}

const toRect = (r: DOMRect): Rect => ({ top: r.top, left: r.left, width: r.width, height: r.height });
const sameRect = (a: Rect | null, b: Rect | null) =>
  a === b ||
  (!!a &&
    !!b &&
    Math.abs(a.top - b.top) < 0.5 &&
    Math.abs(a.left - b.left) < 0.5 &&
    Math.abs(a.width - b.width) < 0.5 &&
    Math.abs(a.height - b.height) < 0.5);

const isTypingTarget = (el: EventTarget | null) => {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
};

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

/* ------------------------------ Controller ------------------------------ */

export const ONBOARDING_OPEN_EVENT = "xauusd:open-onboarding-guide";

export interface OnboardingTourProps {
  /** Authenticated user id; null for anonymous visitors (no persistence / no auto-open). */
  userId: string | null;
  /** True once the dashboard has initialised its data feeds. */
  ready: boolean;
  /** True while another dashboard modal is open; defers auto-open. */
  blocked: boolean;
  isSubscribed: boolean;
  timeframe: ChartTimeframe;
  onSetTimeframe: (tf: ChartTimeframe) => void;
  liveRef: LiveRef;
}

type FinishKind = "complete" | "skip" | "close";

function OnboardingTourImpl({ userId, ready, blocked, isSubscribed, timeframe, onSetTimeframe, liveRef }: OnboardingTourProps) {
  const searchParams = useSearchParams();
  const guideParam = searchParams.get("guide");
  const reduced = usePrefersReducedMotion();

  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [nav, dispatch] = useReducer(tourNavReducer, { index: 0, total: ONBOARDING_TOTAL_STEPS, direction: 1 });
  const [decision, setDecision] = useState<AutoStartDecision | null>(null);

  const progressKey = sessionProgressKey(userId);
  const resumeRef = useRef<number | null>(null);
  const autoHandledRef = useRef(false);
  const finishingRef = useRef(false);
  const lastNavRef = useRef(0);
  const indexRef = useRef(0);
  indexRef.current = nav.index;

  // 1) Load persisted state (server first, local cache as fallback) + in-tab resume marker.
  useEffect(() => {
    resumeRef.current = parseSessionProgress(readSession(progressKey), ONBOARDING_TOTAL_STEPS);

    if (!userId) {
      setDecision({ autoStart: false, needsResync: false });
      return;
    }

    // Short-circuit: if localStorage already holds a confirmed synced outcome for this version,
    // skip calling GET /api/onboarding on every dashboard visit.
    const cachedLocal = readLocalCache(userId);
    if (
      cachedLocal &&
      cachedLocal.synced &&
      cachedLocal.version >= ONBOARDING_VERSION &&
      (cachedLocal.status === "COMPLETED" || cachedLocal.status === "DISMISSED")
    ) {
      setDecision({ autoStart: false, needsResync: false });
      return;
    }

    let cancelled = false;
    (async () => {
      const server = await fetchServerState();
      if (cancelled) return;
      const local = readLocalCache(userId);
      const result = decideAutoStart(server, local);

      if (server.ok && server.state) {
        writeLocalCache(userId, { status: server.state.status, version: server.state.version, at: Date.now(), synced: true });
      }
      if (result.needsResync && local) {
        // A previous save failed: re-send it instead of showing the tour again.
        void persistOutcome(userId, { status: local.status, lastStep: 0 }, { retryDelayMs: -1 });
      }
      setDecision(result);
    })();

    return () => {
      cancelled = true;
    };
  }, [userId, progressKey]);

  const openAt = useCallback((index: number) => {
    finishingRef.current = false;
    lastNavRef.current = 0;
    setClosing(false);
    dispatch({ type: "goto", index });
    setOpen(true);
  }, []);

  // 2) Manual restart: /dashboard?guide=1 (linked from the header help button)
  //    or custom DOM event when already on /dashboard.
  useEffect(() => {
    if (guideParam !== "1") return;
    autoHandledRef.current = true;
    resumeRef.current = null;
    openAt(0);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete("guide");
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    } catch {}
  }, [guideParam, openAt]);

  useEffect(() => {
    const onManualOpen = () => {
      autoHandledRef.current = true;
      resumeRef.current = null;
      openAt(0);
    };
    window.addEventListener(ONBOARDING_OPEN_EVENT, onManualOpen);
    return () => window.removeEventListener(ONBOARDING_OPEN_EVENT, onManualOpen);
  }, [openAt]);

  // If the authenticated user changes (e.g. logout), close any open tour immediately.
  const prevUserIdRef = useRef<string | null>(userId);
  useEffect(() => {
    if (prevUserIdRef.current && prevUserIdRef.current !== userId) {
      setOpen(false);
      setClosing(false);
      autoHandledRef.current = false;
    }
    prevUserIdRef.current = userId;
  }, [userId]);

  // 3) Automatic open: first login (no stored outcome) or an interrupted tour in this tab.
  useEffect(() => {
    if (autoHandledRef.current || open || !ready || blocked || !decision) return;
    const resume = resumeRef.current;
    if (resume === null && !decision.autoStart) {
      autoHandledRef.current = true;
      return;
    }
    const t = setTimeout(() => {
      autoHandledRef.current = true;
      openAt(resume ?? 0);
    }, AUTO_OPEN_DELAY_MS);
    return () => clearTimeout(t);
  }, [ready, blocked, decision, open, openAt]);

  // 4) Remember progress in this tab so a page refresh resumes the tour.
  useEffect(() => {
    if (open && !closing) writeSession(progressKey, String(nav.index));
  }, [open, closing, nav.index, progressKey]);

  // 5) Close animation -> unmount.
  useEffect(() => {
    if (!closing) return;
    const t = setTimeout(() => {
      setOpen(false);
      setClosing(false);
    }, reduced ? 0 : CLOSE_ANIM_MS);
    return () => clearTimeout(t);
  }, [closing, reduced]);

  const go = useCallback((action: TourNavAction) => {
    if (finishingRef.current) return;
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (now - lastNavRef.current < NAV_THROTTLE_MS) return;
    lastNavRef.current = now;
    dispatch(action);
  }, []);

  const finish = useCallback(
    (kind: FinishKind) => {
      if (finishingRef.current) return; // guards double clicks / Esc + click races
      finishingRef.current = true;

      const lastStep = indexRef.current;
      const onLast = lastStep === ONBOARDING_TOTAL_STEPS - 1;
      const status = kind === "complete" || (kind === "close" && onLast) ? "COMPLETED" : "DISMISSED";

      writeSession(progressKey, null);
      resumeRef.current = null;

      if (userId) {
        void persistOutcome(userId, {
          status,
          dismissMethod: status === "DISMISSED" ? (kind === "skip" ? "SKIP" : "CLOSE") : undefined,
          lastStep,
        });
      }
      setClosing(true);
    },
    [progressKey, userId]
  );

  const handlers = useMemo(
    () => ({
      next: () => go({ type: "next" }),
      back: () => go({ type: "back" }),
      restart: () => {
        lastNavRef.current = 0;
        go({ type: "goto", index: 0 });
      },
      skip: () => finish("skip"),
      close: () => finish("close"),
      complete: () => finish("complete"),
    }),
    [go, finish]
  );

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <TourLayer
      step={ONBOARDING_STEPS[nav.index]}
      index={nav.index}
      direction={nav.direction}
      closing={closing}
      reduced={reduced}
      isSubscribed={isSubscribed}
      timeframe={timeframe}
      onSetTimeframe={onSetTimeframe}
      liveRef={liveRef}
      handlers={handlers}
    />,
    document.body
  );
}

export const OnboardingTour = memo(OnboardingTourImpl);

/* -------------------------------- Layer --------------------------------- */

interface TourLayerProps {
  step: OnboardingStepMeta;
  index: number;
  direction: 1 | -1;
  closing: boolean;
  reduced: boolean;
  isSubscribed: boolean;
  timeframe: ChartTimeframe;
  onSetTimeframe: (tf: ChartTimeframe) => void;
  liveRef: LiveRef;
  handlers: {
    next: () => void;
    back: () => void;
    restart: () => void;
    skip: () => void;
    close: () => void;
    complete: () => void;
  };
}

interface RectState {
  rect: Rect | null;
  /** Track instantly (no transition) while the user is scrolling manually. */
  instant: boolean;
}

function TourLayer({
  step,
  index,
  direction,
  closing,
  reduced,
  isSubscribed,
  timeframe,
  onSetTimeframe,
  liveRef,
  handlers,
}: TourLayerProps) {
  const total = ONBOARDING_TOTAL_STEPS;
  const isFirst = index === 0;
  const isLast = index === total - 1;

  const [viewport, setViewport] = useState<Size>(() => ({ width: window.innerWidth, height: window.innerHeight }));
  const [target, setTarget] = useState<RectState>({ rect: null, instant: false });
  const [accent, setAccent] = useState<Rect | null>(null);
  const [targetMissing, setTargetMissing] = useState(false);
  const [panelSize, setPanelSize] = useState<Size>({ width: 384, height: 360 });

  const panelRef = useRef<HTMLDivElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const targetElRef = useRef<HTMLElement | null>(null);
  const accentElRef = useRef<HTMLElement | null>(null);
  const stepRef = useRef(step);
  stepRef.current = step;
  const panelSizeRef = useRef(panelSize);
  panelSizeRef.current = panelSize;
  const userScrollUntilRef = useRef(0);
  const rafRef = useRef(0);
  const positionedRef = useRef(false);

  const isSheet = viewport.width < SHEET_BREAKPOINT;
  const hasTarget = !!step.target && !targetMissing && !!target.rect;

  /* ----------------------------- Measuring ----------------------------- */

  const measure = useCallback(() => {
    const s = stepRef.current;
    let el = targetElRef.current;
    if (el && !el.isConnected && s.target) {
      el = findTarget(s.target); // component re-mounted (e.g. skeleton -> content)
      targetElRef.current = el;
    }
    let ac = accentElRef.current;
    if (ac && !ac.isConnected && s.accentTarget) {
      ac = findTarget(s.accentTarget);
      accentElRef.current = ac;
    }

    const now = performance.now();
    if (el) {
      const r = toRect(el.getBoundingClientRect());
      const instant = now < userScrollUntilRef.current;
      setTarget((prev) => (sameRect(prev.rect, r) && prev.instant === instant ? prev : { rect: r, instant }));
    }
    const ar = ac ? toRect(ac.getBoundingClientRect()) : null;
    setAccent((prev) => (sameRect(prev, ar) ? prev : ar));
    setViewport((prev) =>
      prev.width === window.innerWidth && prev.height === window.innerHeight
        ? prev
        : { width: window.innerWidth, height: window.innerHeight }
    );
  }, []);

  const schedule = useCallback(() => {
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0;
      measure();
    });
  }, [measure]);

  // Global listeners & observers (cleaned up on close).
  useEffect(() => {
    const markScroll = () => {
      userScrollUntilRef.current = performance.now() + 180;
    };
    const onScroll = () => {
      markScroll();
      schedule();
    };
    window.addEventListener("scroll", onScroll, { passive: true, capture: true });
    window.addEventListener("resize", schedule, { passive: true });
    window.addEventListener("wheel", markScroll, { passive: true });
    window.addEventListener("touchmove", markScroll, { passive: true });

    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
    ro?.observe(document.body);
    // Safety net for layout shifts that fire no scroll/resize events (live data re-renders).
    const poll = setInterval(schedule, 500);

    return () => {
      window.removeEventListener("scroll", onScroll, { capture: true } as EventListenerOptions);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("wheel", markScroll);
      window.removeEventListener("touchmove", markScroll);
      ro?.disconnect();
      clearInterval(poll);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    };
  }, [schedule]);

  // Panel size observer.
  useEffect(() => {
    const el = panelRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      const next = { width: Math.round(r.width), height: Math.round(r.height) };
      setPanelSize((prev) => (prev.width === next.width && prev.height === next.height ? prev : next));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Resolve the step's target (waiting for slow-loading widgets) and scroll it into view.
  useEffect(() => {
    setTargetMissing(false);
    accentElRef.current = null;
    setAccent(null);

    if (!step.target) {
      targetElRef.current = null;
      setTarget({ rect: null, instant: false });
      return;
    }

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const started = performance.now();

    const scrollIntoFrame = (el: HTMLElement) => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const sheet = vw < SHEET_BREAKPOINT;
      const ps = panelSizeRef.current;
      const top = computeScrollTarget({
        target: padRect(toRect(el.getBoundingClientRect()), SPOT_PAD),
        scrollY: window.scrollY,
        viewportHeight: vh,
        viewportWidth: vw,
        topInset: HEADER_INSET,
        bottomInset: sheet ? Math.min(ps.height, vh * 0.6) : 0,
        panel: sheet ? undefined : ps,
      });
      if (top !== null) window.scrollTo({ top, behavior: reduced ? "auto" : "smooth" });
    };

    const tryFind = () => {
      if (cancelled) return;
      const el = findTarget(step.target);
      if (el) {
        targetElRef.current = el;
        accentElRef.current = findTarget(step.accentTarget);
        userScrollUntilRef.current = 0;
        scrollIntoFrame(el);
        measure();
        return;
      }
      if (performance.now() - started > TARGET_WAIT_MS) {
        // Graceful fallback: explain the step in a centred panel.
        targetElRef.current = null;
        setTarget({ rect: null, instant: false });
        setTargetMissing(true);
        return;
      }
      timer = setTimeout(tryFind, 120);
    };

    tryFind();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
    // Intentionally keyed on the step id only: re-resolving on every render would re-scroll.
  }, [step.id]);

  /* ------------------------------ Focus ------------------------------- */

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    return () => {
      if (previous && previous.isConnected && typeof previous.focus === "function") {
        try {
          previous.focus({ preventScroll: true });
        } catch {}
      }
    };
  }, []);

  useEffect(() => {
    const id = requestAnimationFrame(() => primaryRef.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(id);
  }, [index]);

  // Keyboard navigation.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || isTypingTarget(e.target)) return;
      if (e.key === "Escape") {
        e.preventDefault();
        handlers.close();
      } else if (e.key === "ArrowRight") {
        if (!isLast) {
          e.preventDefault();
          handlers.next();
        }
      } else if (e.key === "ArrowLeft") {
        if (!isFirst) {
          e.preventDefault();
          handlers.back();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handlers, isFirst, isLast]);

  const trapFocus = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Tab" || !panelRef.current) return;
    const items = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (n) => n.offsetParent !== null || n === document.activeElement
    );
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  /* ----------------------------- Geometry ----------------------------- */

  const spot: Rect = hasTarget
    ? padRect(target.rect!, SPOT_PAD)
    : { top: viewport.height / 2, left: viewport.width / 2, width: 0, height: 0 };

  const panelWidth = isSheet
    ? viewport.width
    : step.wide
    ? Math.min(640, viewport.width - 32)
    : !step.target || targetMissing
    ? Math.min(460, viewport.width - 32)
    : viewport.width >= 1024
    ? 384
    : 356;

  const placement = useMemo(
    () =>
      computePanelPlacement({
        viewport,
        target: hasTarget ? padRect(target.rect!, SPOT_PAD) : null,
        panel: { width: panelWidth, height: panelSize.height },
        topInset: HEADER_INSET,
        preferred: step.preferredSide,
      }),
    [viewport, hasTarget, target.rect, panelWidth, panelSize.height, step.preferredSide]
  );

  let panelPos: { top: number; left: number } | null = null;
  if (placement.mode === "floating") panelPos = { top: placement.top, left: placement.left };
  else if (placement.mode === "center")
    panelPos = {
      top: Math.max(HEADER_INSET + 16, (viewport.height - panelSize.height) / 2),
      left: Math.max(16, (viewport.width - panelWidth) / 2),
    };

  // Enable panel position transitions only after the first positioned paint.
  useLayoutEffect(() => {
    const id = requestAnimationFrame(() => {
      positionedRef.current = true;
    });
    return () => cancelAnimationFrame(id);
  }, []);

  const moveMs = reduced ? 0 : 480;
  const spotTransition =
    reduced || target.instant
      ? "box-shadow 200ms ease"
      : `top ${moveMs}ms ${EASE}, left ${moveMs}ms ${EASE}, width ${moveMs}ms ${EASE}, height ${moveMs}ms ${EASE}, box-shadow 300ms ease, border-radius 300ms ease`;

  const ring = hasTarget
    ? "0 0 0 1.5px rgba(247, 208, 107, 0.72), 0 0 0 5px rgba(242, 185, 59, 0.12), 0 0 42px 2px rgba(242, 185, 59, 0.22),"
    : "";
  const spotStyle: CSSProperties = {
    position: "fixed",
    top: spot.top,
    left: spot.left,
    width: spot.width,
    height: spot.height,
    borderRadius: hasTarget ? 18 : 0,
    boxShadow: `${ring} 0 0 0 9999px rgba(3, 5, 10, 0.76)`,
    transition: spotTransition,
    zIndex: Z_OVERLAY,
    pointerEvents: "none",
  };

  // Click shields: everything outside the spotlight (and inside it unless the step is interactive).
  const shields: CSSProperties[] = [];
  if (hasTarget && step.interactive) {
    const s = spot;
    shields.push(
      { top: 0, left: 0, width: "100%", height: Math.max(0, s.top) },
      { top: s.top + s.height, left: 0, width: "100%", bottom: 0 },
      { top: s.top, left: 0, width: Math.max(0, s.left), height: s.height },
      { top: s.top, left: s.left + s.width, right: 0, height: s.height }
    );
  } else {
    shields.push({ inset: 0 });
  }

  const panelTransition =
    reduced || !positionedRef.current
      ? "opacity 200ms ease"
      : `top 460ms ${EASE}, left 460ms ${EASE}, width 300ms ${EASE}, opacity 200ms ease`;

  const panelStyle: CSSProperties = isSheet
    ? { zIndex: Z_OVERLAY + 2, maxHeight: "min(62vh, 560px)" }
    : {
        zIndex: Z_OVERLAY + 2,
        top: panelPos?.top ?? HEADER_INSET + 16,
        left: panelPos?.left ?? 16,
        width: panelWidth,
        maxHeight: Math.min(600, viewport.height - HEADER_INSET - 32),
        transition: panelTransition,
      };

  const titleId = "onboarding-step-title";
  const bodyId = "onboarding-step-body";
  const stepAnim = reduced ? "" : direction > 0 ? "onb-step-forward" : "onb-step-back";

  return (
    <div
      className={`onb-root ${closing ? "onb-closing" : ""}`}
      data-onboarding-layer=""
      style={{ position: "relative", zIndex: Z_OVERLAY }}
    >
      {/* Dim + spotlight */}
      <div aria-hidden style={spotStyle} className={reduced ? "" : "onb-fade-in"} />

      {/* Accent ring (e.g. timeframe selector) */}
      {hasTarget && accent && (
        <div
          aria-hidden
          className={reduced ? "" : "onb-accent-pulse"}
          style={{
            position: "fixed",
            top: accent.top - 4,
            left: accent.left - 4,
            width: accent.width + 8,
            height: accent.height + 8,
            borderRadius: 12,
            border: "1.5px solid rgba(247, 208, 107, 0.85)",
            zIndex: Z_OVERLAY + 1,
            pointerEvents: "none",
            transition: target.instant || reduced ? "none" : `top ${moveMs}ms ${EASE}, left ${moveMs}ms ${EASE}`,
          }}
        />
      )}

      {/* Interaction shields: prevent unintended dashboard actions while the guide is open */}
      {shields.map((s, i) => (
        <div
          key={i}
          aria-hidden
          data-onboarding-shield=""
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          style={{ position: "fixed", zIndex: Z_OVERLAY + 1, ...s }}
        />
      ))}

      {/* Screen-reader announcement */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {`Step ${index + 1} of ${total}: ${step.title}`}
      </div>

      {/* Guide panel */}
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        onKeyDown={trapFocus}
        style={panelStyle}
        className={
          isSheet
            ? `fixed inset-x-0 bottom-0 flex flex-col overflow-hidden rounded-t-2xl border-t border-white/[0.09] bg-ink-900/[0.97] shadow-[0_-24px_60px_-20px_rgba(0,0,0,0.85)] backdrop-blur-xl ${reduced ? "" : "onb-sheet-up"}`
            : `fixed flex flex-col overflow-hidden rounded-2xl border border-white/[0.09] bg-ink-900/[0.97] shadow-[0_30px_80px_-24px_rgba(0,0,0,0.88),0_0_0_1px_rgba(242,185,59,0.08)_inset,0_1px_0_0_rgba(255,255,255,0.05)_inset] backdrop-blur-xl ${reduced ? "" : "onb-panel-in"}`
        }
      >
        {/* Subtle top hairline + warm ambient gold glow matching XAUUSD Tracker homepage */}
        <span aria-hidden className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-gold-300/60 to-transparent" />
        <span aria-hidden className="pointer-events-none absolute -left-16 -top-20 h-40 w-40 rounded-full bg-gold-400/[0.07] blur-3xl" />

        {isSheet && <span aria-hidden className="mx-auto mt-2.5 h-1 w-10 flex-none rounded-full bg-white/15" />}

        {/* Header */}
        <div className="relative flex flex-none items-center justify-between gap-3 px-5 pt-4">
          <span className="inline-flex min-w-0 items-center gap-2 rounded-full border border-gold-400/25 bg-gold-400/[0.06] px-2.5 py-1 shadow-[0_0_20px_-6px_rgba(242,185,59,0.3)]">
            <span className="h-1.5 w-1.5 flex-none rounded-full bg-bull-400 shadow-[0_0_6px_rgba(52,211,153,0.7)]" aria-hidden />
            <span className="truncate text-[10px] font-semibold uppercase tracking-[0.14em] text-gold-200">
              {step.section}
            </span>
          </span>
          <div className="flex flex-none items-center gap-1.5">
            <span className="rounded-full border border-white/[0.08] bg-white/[0.03] px-2.5 py-0.5 font-mono text-[11px] font-semibold tabular text-gold-300">
              {String(index + 1).padStart(2, "0")}
              <span className="font-normal text-slate-500"> / {String(total).padStart(2, "0")}</span>
            </span>
            <button
              type="button"
              onClick={handlers.close}
              className="-mr-1.5 flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-white/[0.06] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-400/50"
              aria-label="Close guide"
              data-onboarding-action="close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div id={bodyId} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-4 pt-1.5">
          <div key={step.id} className={stepAnim}>
            <h2 id={titleId} className="font-display text-[17px] font-semibold leading-snug tracking-tight text-white sm:text-lg">
              {step.title}
            </h2>
            <div className="mt-3">
              <StepContent
                id={step.id}
                liveRef={liveRef}
                isSubscribed={isSubscribed}
                timeframe={timeframe}
                onSetTimeframe={onSetTimeframe}
                targetMissing={targetMissing}
              />
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex-none space-y-3 border-t border-white/[0.06] bg-white/[0.015] px-5 pb-[max(0.875rem,env(safe-area-inset-bottom))] pt-3.5">
          <div
            className="flex gap-1"
            role="progressbar"
            aria-label="Guide progress"
            aria-valuemin={1}
            aria-valuemax={total}
            aria-valuenow={index + 1}
            aria-valuetext={`Step ${index + 1} of ${total}`}
          >
            {ONBOARDING_STEPS.map((s, k) => (
              <span key={s.id} className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/[0.07]">
                <span
                  className="block h-full rounded-full bg-gradient-to-r from-gold-300 to-gold-500"
                  style={{
                    width: k <= index ? "100%" : "0%",
                    opacity: k === index ? 1 : 0.7,
                    transition: reduced ? "none" : `width 420ms ${EASE} ${k === index ? 80 : 0}ms, opacity 300ms ease`,
                  }}
                />
              </span>
            ))}
          </div>

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handlers.back}
              disabled={isFirst}
              className="btn-secondary min-h-[44px] px-3.5 py-2 text-xs sm:min-h-0"
              data-onboarding-action="back"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Back
            </button>

            <div className="flex items-center gap-1.5">
              {isLast ? (
                <button
                  type="button"
                  onClick={handlers.restart}
                  className="btn-ghost min-h-[44px] px-3 text-xs text-slate-400 sm:min-h-0"
                  data-onboarding-action="restart"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Restart Guide
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handlers.skip}
                  className="btn-ghost min-h-[44px] px-3 text-xs text-slate-400 sm:min-h-0"
                  data-onboarding-action="skip"
                >
                  Skip
                </button>
              )}

              {isLast ? (
                <button
                  ref={primaryRef}
                  type="button"
                  onClick={handlers.complete}
                  className="btn-primary min-h-[44px] px-4 py-2 text-xs sm:min-h-0"
                  data-onboarding-action="complete"
                >
                  Start Exploring
                </button>
              ) : (
                <button
                  ref={primaryRef}
                  type="button"
                  onClick={handlers.next}
                  className="btn-primary min-h-[44px] px-4 py-2 text-xs sm:min-h-0"
                  data-onboarding-action="next"
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
