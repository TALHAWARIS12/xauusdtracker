/**
 * Pure geometry helpers for the onboarding spotlight & guide panel.
 * All rectangles are in viewport (client) coordinates.
 */

export interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

export type PanelSide = "top" | "bottom" | "left" | "right";

export type PanelPlacement =
  | { mode: "sheet" }
  | { mode: "center" }
  | { mode: "floating"; top: number; left: number; side: PanelSide | "dock" };

export interface PlacementInput {
  viewport: Size;
  target: Rect | null;
  panel: Size;
  /** Height reserved at the top (sticky site header). */
  topInset: number;
  gap?: number;
  margin?: number;
  /** Viewports narrower than this use a bottom sheet. */
  sheetBreakpoint?: number;
  preferred?: PanelSide;
}

export const SHEET_BREAKPOINT = 640;

const right = (r: Rect) => r.left + r.width;
const bottom = (r: Rect) => r.top + r.height;
const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), Math.max(min, max));

export function overlapArea(a: Rect, b: Rect): number {
  const w = Math.min(right(a), right(b)) - Math.max(a.left, b.left);
  const h = Math.min(bottom(a), bottom(b)) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? w * h : 0;
}

/** Expand a rect by `pad` on every side (spotlight breathing room). */
export function padRect(r: Rect, pad: number): Rect {
  return { top: r.top - pad, left: r.left - pad, width: r.width + pad * 2, height: r.height + pad * 2 };
}

/**
 * Choose where the floating guide panel goes so it does not cover the target.
 * Tries the preferred side, then bottom/top/right/left; if none fits, docks the
 * panel in the viewport corner that overlaps the target the least.
 */
export function computePanelPlacement(input: PlacementInput): PanelPlacement {
  const { viewport, target, panel, topInset } = input;
  const gap = input.gap ?? 16;
  const margin = input.margin ?? 16;
  const sheetBp = input.sheetBreakpoint ?? SHEET_BREAKPOINT;

  if (viewport.width < sheetBp) return { mode: "sheet" };
  if (!target) return { mode: "center" };

  const minTop = topInset + margin;
  const maxTop = viewport.height - margin - panel.height;
  const minLeft = margin;
  const maxLeft = viewport.width - margin - panel.width;

  const cx = target.left + target.width / 2;
  const cy = target.top + target.height / 2;

  const candidates: Record<PanelSide, { top: number; left: number; fits: boolean }> = {
    bottom: {
      top: bottom(target) + gap,
      left: clamp(cx - panel.width / 2, minLeft, maxLeft),
      fits: bottom(target) + gap + panel.height <= viewport.height - margin,
    },
    top: {
      top: target.top - gap - panel.height,
      left: clamp(cx - panel.width / 2, minLeft, maxLeft),
      fits: target.top - gap - panel.height >= minTop,
    },
    right: {
      top: clamp(cy - panel.height / 2, minTop, maxTop),
      left: right(target) + gap,
      fits: right(target) + gap + panel.width <= viewport.width - margin && panel.height <= viewport.height - minTop - margin,
    },
    left: {
      top: clamp(cy - panel.height / 2, minTop, maxTop),
      left: target.left - gap - panel.width,
      fits: target.left - gap - panel.width >= margin && panel.height <= viewport.height - minTop - margin,
    },
  };

  const order: PanelSide[] = [];
  if (input.preferred) order.push(input.preferred);
  for (const s of ["bottom", "top", "right", "left"] as PanelSide[]) if (!order.includes(s)) order.push(s);

  for (const side of order) {
    const c = candidates[side];
    if (c.fits) return { mode: "floating", top: c.top, left: c.left, side };
  }

  // Dock in the corner with the least overlap (ties -> bottom-right).
  const corners = [
    { top: maxTop, left: maxLeft },
    { top: maxTop, left: minLeft },
    { top: minTop, left: maxLeft },
    { top: minTop, left: minLeft },
  ].map((c) => ({ ...c, top: Math.max(minTop, c.top), left: Math.max(minLeft, c.left) }));

  let best = corners[0];
  let bestOverlap = Infinity;
  for (const c of corners) {
    const o = overlapArea({ top: c.top, left: c.left, width: panel.width, height: panel.height }, target);
    if (o < bestOverlap) {
      bestOverlap = o;
      best = c;
    }
  }
  return { mode: "floating", top: best.top, left: best.left, side: "dock" };
}

export interface ScrollInput {
  /** Target rect in viewport coordinates (current scroll position). */
  target: Rect;
  scrollY: number;
  viewportHeight: number;
  viewportWidth: number;
  topInset: number;
  /** Space covered at the bottom (mobile bottom sheet height). */
  bottomInset: number;
  /** Panel size (desktop) – used to keep room for the panel below the target. */
  panel?: Size;
  gap?: number;
  margin?: number;
}

/**
 * Compute the document scrollY that best frames the target inside the visible
 * region (between the sticky header and the bottom sheet / viewport bottom).
 * Returns null when the target is already comfortably visible.
 */
export function computeScrollTarget(input: ScrollInput): number | null {
  const { target, scrollY, viewportHeight, viewportWidth, topInset, bottomInset } = input;
  const gap = input.gap ?? 16;
  const margin = input.margin ?? 16;

  const regionTop = topInset + margin;
  const regionBottom = viewportHeight - bottomInset - margin;
  const regionH = Math.max(0, regionBottom - regionTop);

  let desiredTop: number; // desired viewport top of the target

  const panel = input.panel;
  const sideRoom =
    !!panel &&
    (viewportWidth - right(target) >= panel.width + gap + margin || target.left >= panel.width + gap + margin);

  if (target.height > regionH) {
    desiredTop = regionTop;
  } else if (panel && bottomInset === 0 && !sideRoom && target.height + gap + panel.height <= regionH) {
    // Stack target + panel vertically and centre the pair.
    desiredTop = regionTop + (regionH - (target.height + gap + panel.height)) / 2;
  } else {
    desiredTop = regionTop + (regionH - target.height) / 2;
  }

  const fullyVisible = target.top >= regionTop && bottom(target) <= regionBottom;
  const delta = target.top - desiredTop;

  // Avoid jitter: if already visible and the adjustment is small, stay put.
  if (fullyVisible && Math.abs(delta) < 48 && !(panel && bottomInset === 0 && !sideRoom)) return null;
  if (Math.abs(delta) < 2) return null;

  return Math.max(0, scrollY + delta);
}
