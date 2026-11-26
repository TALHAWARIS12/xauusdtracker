import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  ONBOARDING_VERSION,
  clampStep,
  decideAutoStart,
  localCacheKey,
  parseLocalCache,
  parseSessionProgress,
  sessionProgressKey,
  tourNavReducer,
} from "@/lib/onboarding/state";
import {
  SHEET_BREAKPOINT,
  computePanelPlacement,
  computeScrollTarget,
  overlapArea,
  padRect,
} from "@/lib/onboarding/placement";
import { ONBOARDING_STEPS, ONBOARDING_TOTAL_STEPS } from "@/lib/onboarding/steps";
import { fetchServerState, persistOutcome, postServerState } from "@/lib/onboarding/client";
import { GET as getOnboarding, POST as postOnboarding } from "@/app/api/onboarding/route";

vi.mock("@/auth", () => ({
  auth: vi.fn(),
}));

vi.mock("@/lib/prisma", () => {
  const mockUserOnboarding = {
    findUnique: vi.fn(),
    upsert: vi.fn(),
  };
  return {
    prisma: {
      userOnboarding: mockUserOnboarding,
    },
  };
});

describe("Onboarding Step Definitions", () => {
  it("defines all 14 educational steps in logical order", () => {
    expect(ONBOARDING_TOTAL_STEPS).toBe(14);
    expect(ONBOARDING_STEPS[0].id).toBe("welcome");
    expect(ONBOARDING_STEPS[ONBOARDING_TOTAL_STEPS - 1].id).toBe("complete");
  });

  it("uses unique step ids and unique data-onboarding targets", () => {
    const ids = ONBOARDING_STEPS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);

    const targets = ONBOARDING_STEPS.map((s) => s.target).filter(Boolean);
    expect(new Set(targets).size).toBe(targets.length);
    expect(targets).toEqual(
      expect.arrayContaining([
        "momentum",
        "trend",
        "volatility",
        "session",
        "buy-sell-pressure",
        "price-chart",
        "order-book",
        "trade-levels",
        "position-flow",
        "estimated-volume",
        "data-freshness",
      ])
    );
  });

  it("marks only the chart step as interactive with timeframe accent", () => {
    const chartStep = ONBOARDING_STEPS.find((s) => s.id === "chart");
    expect(chartStep?.interactive).toBe(true);
    expect(chartStep?.accentTarget).toBe("chart-timeframe");
  });
});

describe("Onboarding State & Auto-Start Decision Logic", () => {
  it("auto-starts for a first-time user with no server record and no local cache", () => {
    const decision = decideAutoStart({ ok: true, state: null }, null);
    expect(decision).toEqual({ autoStart: true, needsResync: false });
  });

  it("does NOT auto-start for a returning user who completed onboarding", () => {
    const decision = decideAutoStart(
      {
        ok: true,
        state: {
          status: "COMPLETED",
          version: ONBOARDING_VERSION,
          lastStep: 13,
          updatedAt: new Date().toISOString(),
        },
      },
      null
    );
    expect(decision).toEqual({ autoStart: false, needsResync: false });
  });

  it("does NOT auto-start for a returning user who skipped/closed onboarding", () => {
    const decision = decideAutoStart(
      {
        ok: true,
        state: {
          status: "DISMISSED",
          version: ONBOARDING_VERSION,
          lastStep: 3,
          updatedAt: new Date().toISOString(),
        },
      },
      null
    );
    expect(decision).toEqual({ autoStart: false, needsResync: false });
  });

  it("fails safe (does not auto-open) when the persistence API is unavailable", () => {
    const decision = decideAutoStart({ ok: false }, null);
    expect(decision).toEqual({ autoStart: false, needsResync: false });
  });

  it("triggers resync instead of reopening if a previous save failed and only local cache has it", () => {
    const decision = decideAutoStart(
      { ok: true, state: null },
      { status: "DISMISSED", version: ONBOARDING_VERSION, at: Date.now(), synced: false }
    );
    expect(decision).toEqual({ autoStart: false, needsResync: true });
  });

  it("handles rapid navigation clicks without overshooting step bounds", () => {
    let state = { index: 0, total: 14, direction: 1 as 1 | -1 };

    // Back at step 0 stays at 0
    state = tourNavReducer(state, { type: "back" });
    expect(state.index).toBe(0);

    // Rapid next 25 times clamps at 13
    for (let i = 0; i < 25; i++) {
      state = tourNavReducer(state, { type: "next" });
    }
    expect(state.index).toBe(13);
    expect(state.direction).toBe(1);

    // Back moves to 12 with direction -1
    state = tourNavReducer(state, { type: "back" });
    expect(state.index).toBe(12);
    expect(state.direction).toBe(-1);

    // Goto out-of-bounds clamps safely
    state = tourNavReducer(state, { type: "goto", index: -5 });
    expect(state.index).toBe(0);
    expect(state.direction).toBe(-1);

    expect(clampStep(NaN, 14)).toBe(0);
    expect(clampStep(99, 14)).toBe(13);
  });

  it("parses and isolates local/session storage keys per user", () => {
    expect(localCacheKey("user-a")).not.toBe(localCacheKey("user-b"));
    expect(sessionProgressKey("user-a")).not.toBe(sessionProgressKey("user-b"));

    const valid = JSON.stringify({ status: "COMPLETED", version: 1, at: 12345, synced: true });
    expect(parseLocalCache(valid)).toEqual({ status: "COMPLETED", version: 1, at: 12345, synced: true });
    expect(parseLocalCache("{invalid")).toBeNull();
    expect(parseLocalCache(JSON.stringify({ status: "UNKNOWN" }))).toBeNull();

    expect(parseSessionProgress("5", 14)).toBe(5);
    expect(parseSessionProgress("14", 14)).toBeNull();
    expect(parseSessionProgress("-1", 14)).toBeNull();
    expect(parseSessionProgress("abc", 14)).toBeNull();
  });
});

describe("Onboarding Responsive Placement & Scroll Geometry", () => {
  const panel = { width: 384, height: 320 };

  it("uses bottom sheet mode on mobile viewports (< 640px)", () => {
    const res = computePanelPlacement({
      viewport: { width: SHEET_BREAKPOINT - 1, height: 844 },
      target: { top: 200, left: 16, width: 340, height: 140 },
      panel: { width: 375, height: 300 },
      topInset: 64,
    });
    expect(res).toEqual({ mode: "sheet" });
  });

  it("uses centered modal mode when target is missing or step has no target", () => {
    const res = computePanelPlacement({
      viewport: { width: 1440, height: 900 },
      target: null,
      panel,
      topInset: 64,
    });
    expect(res).toEqual({ mode: "center" });
  });

  it("places floating panel without overlapping target on desktop", () => {
    const target = { top: 180, left: 120, width: 300, height: 140 };
    const res = computePanelPlacement({
      viewport: { width: 1440, height: 900 },
      target,
      panel,
      topInset: 64,
    });
    expect(res.mode).toBe("floating");
    if (res.mode === "floating") {
      const panelRect = { top: res.top, left: res.left, width: panel.width, height: panel.height };
      expect(overlapArea(panelRect, target)).toBe(0);
      expect(res.top).toBeGreaterThanOrEqual(64);
    }
  });

  it("respects preferred side on tablet/desktop when space allows", () => {
    const target = { top: 200, left: 700, width: 320, height: 420 };
    const res = computePanelPlacement({
      viewport: { width: 1280, height: 800 },
      target,
      panel,
      topInset: 64,
      preferred: "left",
    });
    expect(res.mode).toBe("floating");
    if (res.mode === "floating") {
      expect(res.side).toBe("left");
      expect(res.left + panel.width).toBeLessThan(target.left);
    }
  });

  it("computes scroll target to bring off-screen widgets into view", () => {
    const scrollTo = computeScrollTarget({
      target: padRect({ top: 1400, left: 80, width: 600, height: 220 }, 8),
      scrollY: 0,
      viewportHeight: 900,
      viewportWidth: 1440,
      topInset: 64,
      bottomInset: 0,
      panel,
    });
    expect(scrollTo).not.toBeNull();
    expect(scrollTo!).toBeGreaterThan(800);
  });
});

describe("Onboarding API Route Handlers (/api/onboarding)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 for unauthenticated GET and POST requests", async () => {
    const { auth } = await import("@/auth");
    vi.mocked(auth).mockResolvedValue(null as any);

    const getRes = await getOnboarding();
    expect(getRes.status).toBe(401);

    const postReq = new Request("http://localhost:3000/api/onboarding", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "COMPLETED", lastStep: 13 }),
    });
    const postRes = await postOnboarding(postReq);
    expect(postRes.status).toBe(401);
  });

  it("returns null state for first-time authenticated user on GET", async () => {
    const { auth } = await import("@/auth");
    const { prisma } = await import("@/lib/prisma");
    vi.mocked(auth).mockResolvedValue({ user: { id: "user-1", email: "a@test.com", role: "USER" } } as any);
    vi.mocked(prisma.userOnboarding.findUnique).mockResolvedValue(null);

    const res = await getOnboarding();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.state).toBeNull();
    expect(body.currentVersion).toBe(ONBOARDING_VERSION);
    expect(prisma.userOnboarding.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "user-1" } })
    );
  });

  it("isolates multiple users and prevents one user from modifying another user's state", async () => {
    const { auth } = await import("@/auth");
    const { prisma } = await import("@/lib/prisma");

    // User A attempts to spoof userId: "user-B" in the request body
    vi.mocked(auth).mockResolvedValue({ user: { id: "user-A", email: "a@test.com", role: "USER" } } as any);
    vi.mocked(prisma.userOnboarding.upsert).mockResolvedValue({
      status: "COMPLETED",
      version: ONBOARDING_VERSION,
      lastStep: 13,
      updatedAt: new Date("2026-11-26T12:00:00.000Z"),
    } as any);

    const req = new Request("http://localhost:3000/api/onboarding", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: "user-B", status: "COMPLETED", lastStep: 13 }),
    });
    const res = await postOnboarding(req);
    expect(res.status).toBe(200);

    // Server must ignore body.userId and upsert strictly under session user "user-A"
    expect(prisma.userOnboarding.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: "user-A" },
        create: expect.objectContaining({ userId: "user-A", status: "COMPLETED" }),
      })
    );
  });

  it("validates payload and rejects malformed JSON or invalid status", async () => {
    const { auth } = await import("@/auth");
    vi.mocked(auth).mockResolvedValue({ user: { id: "user-1", email: "a@test.com", role: "USER" } } as any);

    const badJson = new Request("http://localhost:3000/api/onboarding", {
      method: "POST",
      body: "not-json",
    });
    expect((await postOnboarding(badJson)).status).toBe(400);

    const badStatus = new Request("http://localhost:3000/api/onboarding", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "INVALID", lastStep: 1 }),
    });
    expect((await postOnboarding(badStatus)).status).toBe(400);
  });

  it("handles database failure gracefully with 503", async () => {
    const { auth } = await import("@/auth");
    const { prisma } = await import("@/lib/prisma");
    vi.mocked(auth).mockResolvedValue({ user: { id: "user-1", email: "a@test.com", role: "USER" } } as any);
    vi.mocked(prisma.userOnboarding.findUnique).mockRejectedValue(new Error("DB down"));
    vi.mocked(prisma.userOnboarding.upsert).mockRejectedValue(new Error("DB down"));

    const getRes = await getOnboarding();
    expect(getRes.status).toBe(503);

    const postReq = new Request("http://localhost:3000/api/onboarding", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "DISMISSED", dismissMethod: "SKIP", lastStep: 2 }),
    });
    const postRes = await postOnboarding(postReq);
    expect(postRes.status).toBe(503);
  });

  it("client helpers handle network errors and retry once on failure", async () => {
    const failingFetch = vi.fn().mockRejectedValue(new Error("Network error"));
    expect(await fetchServerState(failingFetch as any)).toEqual({ ok: false });
    expect(await postServerState({ status: "DISMISSED", lastStep: 0 }, failingFetch as any)).toBe(false);

    // Retry succeeds on second attempt
    const flakyFetch = vi
      .fn()
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({ ok: true });
    const persisted = await persistOutcome(
      "user-1",
      { status: "COMPLETED", lastStep: 13 },
      { fetchImpl: flakyFetch as any, retryDelayMs: 0 }
    );
    expect(persisted).toBe(true);
    expect(flakyFetch).toHaveBeenCalledTimes(2);
  });
});
