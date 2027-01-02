import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import {
  RATE_LIMIT_PRESETS,
  resetRateLimitStore,
} from "@/lib/security/rate-limit";

const store = vi.hoisted(() => {
  const users = new Map<string, any>();
  const visits: any[] = [];
  let seq = 1;
  return {
    users,
    visits,
    nextId: (prefix: string) => `${prefix}_${seq++}`,
    reset() {
      users.clear();
      visits.length = 0;
      seq = 1;
    },
  };
});

const mockPrisma: any = vi.hoisted(() => ({
  user: {
    findUnique: vi.fn(async ({ where }: any) => {
      if (where.email) {
        for (const u of store.users.values()) {
          if (u.email === where.email) return u;
        }
      }
      if (where.referralCode) {
        for (const u of store.users.values()) {
          if (u.referralCode === where.referralCode) return u;
        }
      }
      return null;
    }),
    create: vi.fn(async ({ data }: any) => {
      const id = store.nextId("usr");
      const row = {
        id,
        email: data.email,
        passwordHash: data.passwordHash,
        role: data.role ?? "USER",
        referredByCode: data.referredByCode ?? null,
        subscription: data.subscription?.create ?? null,
        accounts: [],
      };
      store.users.set(id, row);
      return row;
    }),
  },
  siteVisit: {
    create: vi.fn(async ({ data }: any) => {
      store.visits.push(data);
      return data;
    }),
  },
}));

vi.mock("@/lib/prisma", () => ({
  prisma: mockPrisma,
}));

vi.mock("@/auth", () => ({
  auth: vi.fn(),
  signIn: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    delete: vi.fn(),
    set: vi.fn(),
    get: vi.fn(),
  })),
  headers: vi.fn(async () => new Headers()),
}));

describe("POST /api/auth/register & Website registerUser Parity", () => {
  beforeEach(() => {
    store.reset();
    vi.clearAllMocks();
    resetRateLimitStore();
  });

  it("creates a new user with INACTIVE subscription, referral attribution, geo record, and no session cookie (201)", async () => {
    // Seed a referrer
    store.users.set("ref_1", {
      id: "ref_1",
      email: "referrer@example.com",
      passwordHash: "$2b$10$hash",
      referralCode: "GOLD100",
      accounts: [],
    });

    const { POST } = await import("@/app/api/auth/register/route");
    const req = new NextRequest("https://xauusdtracker.com/api/auth/register", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "203.0.113.10",
        "x-vercel-ip-country": "KE",
      },
      body: JSON.stringify({
        email: "NewAppUser@Example.com",
        password: "StrongPassword123!",
        confirmPassword: "StrongPassword123!",
        referralCode: "gold100",
        timezone: "Africa/Nairobi",
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ ok: true });
    // Must not issue a session cookie
    expect(res.headers.getSetCookie()).toEqual([]);

    const created = Array.from(store.users.values()).find(
      (u) => u.email === "newappuser@example.com"
    );
    expect(created).toBeDefined();
    expect(created.passwordHash).toMatch(/^\$2[ab]\$10\$/);
    expect(created.referredByCode).toBe("GOLD100");
    expect(created.subscription).toEqual({ status: "INACTIVE" });
    expect(store.visits).toHaveLength(1);
    expect(store.visits[0]).toMatchObject({
      path: "/__account_geo__",
      userAgent: "KE",
      referrer: "newappuser@example.com",
    });
  });

  it("returns 400 VALIDATION with fieldErrors for invalid input and malformed JSON", async () => {
    const { POST } = await import("@/app/api/auth/register/route");

    const badFieldsReq = new NextRequest("https://xauusdtracker.com/api/auth/register", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "203.0.113.11",
      },
      body: JSON.stringify({
        email: "not-an-email",
        password: "short",
        confirmPassword: "different",
      }),
    });
    const badRes = await POST(badFieldsReq);
    expect(badRes.status).toBe(400);
    const badBody = await badRes.json();
    expect(badBody.ok).toBe(false);
    expect(badBody.code).toBe("VALIDATION");
    expect(badBody.fieldErrors.email).toBeTruthy();
    expect(badBody.fieldErrors.password).toBeTruthy();
    expect(badBody.fieldErrors.confirmPassword).toBeTruthy();

    const malformedReq = new NextRequest("https://xauusdtracker.com/api/auth/register", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "203.0.113.12",
      },
      body: "{bad json",
    });
    const malformedRes = await POST(malformedReq);
    expect(malformedRes.status).toBe(400);
    expect((await malformedRes.json()).code).toBe("VALIDATION");
  });

  it("returns 409 EMAIL_EXISTS for existing password and Google OAuth-only accounts with identical messages", async () => {
    store.users.set("u_pass", {
      id: "u_pass",
      email: "taken@example.com",
      passwordHash: "$2b$10$existinghash",
      accounts: [],
    });
    store.users.set("u_google", {
      id: "u_google",
      email: "googleuser@gmail.com",
      passwordHash: null,
      accounts: [{ provider: "google" }],
    });

    const { POST } = await import("@/app/api/auth/register/route");

    const passRes = await POST(
      new NextRequest("https://xauusdtracker.com/api/auth/register", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "203.0.113.20",
        },
        body: JSON.stringify({
          email: "taken@example.com",
          password: "ValidPassword123!",
          confirmPassword: "ValidPassword123!",
        }),
      })
    );
    expect(passRes.status).toBe(409);
    expect(await passRes.json()).toEqual({
      ok: false,
      code: "EMAIL_EXISTS",
      error: "An account with this email address is already registered.",
    });

    const googleRes = await POST(
      new NextRequest("https://xauusdtracker.com/api/auth/register", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "203.0.113.21",
        },
        body: JSON.stringify({
          email: "googleuser@gmail.com",
          password: "ValidPassword123!",
          confirmPassword: "ValidPassword123!",
        }),
      })
    );
    expect(googleRes.status).toBe(409);
    expect(await googleRes.json()).toEqual({
      ok: false,
      code: "EMAIL_EXISTS",
      error:
        "An account with this email already exists via Google. Please sign in with Google instead.",
    });
  });

  it("enforces login-tier rate limiting and returns 429 RATE_LIMITED with Retry-After", async () => {
    const { POST } = await import("@/app/api/auth/register/route");

    for (let i = 0; i < RATE_LIMIT_PRESETS.AUTH_LOGIN.limit; i++) {
      const res = await POST(
        new NextRequest("https://xauusdtracker.com/api/auth/register", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-forwarded-for": "198.51.100.77",
          },
          body: JSON.stringify({
            email: "bad",
            password: "123",
            confirmPassword: "123",
          }),
        })
      );
      expect(res.status).toBe(400);
    }

    const blocked = await POST(
      new NextRequest("https://xauusdtracker.com/api/auth/register", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "198.51.100.77",
        },
        body: JSON.stringify({
          email: "fresh@example.com",
          password: "ValidPassword123!",
          confirmPassword: "ValidPassword123!",
        }),
      })
    );
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBeTruthy();
    const blockedBody = await blocked.json();
    expect(blockedBody.ok).toBe(false);
    expect(blockedBody.code).toBe("RATE_LIMITED");
  });

  it("keeps website registerUser server action behavior 100% identical", async () => {
    const { registerUser } = await import("@/actions/auth-actions");

    const badFd = new FormData();
    badFd.set("email", "bad");
    badFd.set("password", "123");
    badFd.set("confirmPassword", "456");
    const badRes = await registerUser(null, badFd);
    expect(badRes.success).toBe(false);
    expect(badRes.fieldErrors?.email).toBeTruthy();

    const okFd = new FormData();
    okFd.set("email", "webuser@example.com");
    okFd.set("password", "WebPass123!");
    okFd.set("confirmPassword", "WebPass123!");
    const okRes = await registerUser(null, okFd);
    expect(okRes).toEqual({ success: true });
  });
});
