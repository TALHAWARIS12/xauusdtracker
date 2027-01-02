import crypto from "crypto";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { decode } from "next-auth/jwt";
import { authConfig } from "@/auth.config";
import {
  getAllowedGoogleAudiences,
  GoogleIdTokenError,
  resetGoogleJwksCache,
  verifyGoogleIdToken,
} from "@/lib/auth/google-id-token";
import { resetRateLimitStore } from "@/lib/security/rate-limit";

// Generate a real RSA-2048 keypair once for cryptographic RS256 ID token signing tests
const rsaPair1 = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const rsaPair2 = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });

const jwk1 = {
  ...(rsaPair1.publicKey.export({ format: "jwk" }) as Record<string, unknown>),
  kid: "google-test-kid-1",
  alg: "RS256",
  use: "sig",
};

const jwk2 = {
  ...(rsaPair2.publicKey.export({ format: "jwk" }) as Record<string, unknown>),
  kid: "google-test-kid-2",
  alg: "RS256",
  use: "sig",
};

function signTestJwt(
  payload: Record<string, unknown>,
  options?: {
    header?: Record<string, unknown>;
    privateKey?: crypto.KeyObject;
  }
): string {
  const header = options?.header ?? {
    alg: "RS256",
    typ: "JWT",
    kid: "google-test-kid-1",
  };
  const h = Buffer.from(JSON.stringify(header)).toString("base64url");
  const p = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.sign(
    "sha256",
    Buffer.from(`${h}.${p}`, "utf8"),
    options?.privateKey ?? rsaPair1.privateKey
  );
  return `${h}.${p}.${sig.toString("base64url")}`;
}

// In-memory Prisma mock matching User + Account relations
const store = vi.hoisted(() => {
  const users = new Map<string, any>();
  const accounts = new Map<string, any>();
  let seq = 1;
  return {
    users,
    accounts,
    nextId: (prefix: string) => `${prefix}_${seq++}`,
    reset() {
      users.clear();
      accounts.clear();
      seq = 1;
    },
  };
});

const mockPrisma: any = vi.hoisted(() => {
  const db: any = {
    user: {
      findUnique: vi.fn(async ({ where }: any) => {
        if (where.id) return store.users.get(where.id) ?? null;
        if (where.email) {
          for (const u of store.users.values()) {
            if (u.email === where.email) return u;
          }
        }
        return null;
      }),
      create: vi.fn(async ({ data }: any) => {
        const id = store.nextId("usr");
        const row = {
          id,
          email: data.email,
          name: data.name ?? null,
          image: data.image ?? null,
          emailVerified: data.emailVerified ?? null,
          passwordHash: data.passwordHash ?? null,
          role: data.role ?? "USER",
          status: data.status ?? "ACTIVE",
          tokenVersion: 0,
          lastLoginAt: data.lastLoginAt ?? null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        store.users.set(id, row);
        if (data.accounts?.create) {
          const acc = {
            id: store.nextId("acc"),
            userId: id,
            ...data.accounts.create,
          };
          store.accounts.set(`${acc.provider}:${acc.providerAccountId}`, acc);
        }
        return { ...row };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const existing = store.users.get(where.id);
        const updated = { ...existing, ...data, updatedAt: new Date() };
        store.users.set(where.id, updated);
        return { ...updated };
      }),
    },
    account: {
      findUnique: vi.fn(async ({ where, include }: any) => {
        const key = `${where.provider_providerAccountId.provider}:${where.provider_providerAccountId.providerAccountId}`;
        const acc = store.accounts.get(key);
        if (!acc) return null;
        return include?.user
          ? { ...acc, user: store.users.get(acc.userId) ?? null }
          : { ...acc };
      }),
      create: vi.fn(async ({ data }: any) => {
        const acc = { id: store.nextId("acc"), ...data };
        store.accounts.set(`${acc.provider}:${acc.providerAccountId}`, acc);
        return { ...acc };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        for (const [k, acc] of store.accounts.entries()) {
          if (acc.id === where.id) {
            const updated = { ...acc, ...data };
            store.accounts.set(k, updated);
            return updated;
          }
        }
        return null;
      }),
    },
    siteVisit: {
      create: vi.fn(async () => ({})),
    },
    $transaction: vi.fn(async (cb: any) => cb(db)),
  };
  return db;
});

vi.mock("@/lib/prisma", () => ({
  prisma: mockPrisma,
}));

const WEB_CLIENT_ID = "1234567890-webclient.apps.googleusercontent.com";
const ANDROID_CLIENT_ID = "1234567890-androidclient.apps.googleusercontent.com";

describe("POST /api/auth/google-mobile & Google OIDC ID Token Verification", () => {
  const originalFetch = globalThis.fetch;
  const savedEnv: Record<string, string | undefined> = {};

  beforeEach(() => {
    store.reset();
    vi.clearAllMocks();
    resetGoogleJwksCache();
    resetRateLimitStore();

    for (const k of [
      "AUTH_GOOGLE_ID",
      "AUTH_GOOGLE_SECRET",
      "GOOGLE_MOBILE_CLIENT_IDS",
    ]) {
      savedEnv[k] = process.env[k];
    }
    process.env.AUTH_GOOGLE_ID = WEB_CLIENT_ID;
    process.env.AUTH_GOOGLE_SECRET = "test-web-secret";
    delete process.env.GOOGLE_MOBILE_CLIENT_IDS;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it("verifies a valid RS256 Google ID token and supports key rotation via JWKS refetch", async () => {
    let fetchCount = 0;
    const mockFetch: typeof fetch = vi.fn(async () => {
      fetchCount += 1;
      return new Response(
        JSON.stringify({ keys: fetchCount === 1 ? [jwk1] : [jwk1, jwk2] }),
        { status: 200, headers: { "cache-control": "public, max-age=3600" } }
      );
    }) as unknown as typeof fetch;

    const now = Math.floor(Date.now() / 1000);
    const token1 = signTestJwt({
      iss: "https://accounts.google.com",
      aud: WEB_CLIENT_ID,
      azp: ANDROID_CLIENT_ID,
      sub: "google_sub_mobile_1",
      email: "Android.User@gmail.com",
      email_verified: true,
      name: "Android Trader",
      picture: "https://lh3.googleusercontent.com/a/photo.jpg",
      iat: now - 10,
      exp: now + 3600,
    });

    const verified1 = await verifyGoogleIdToken(token1, {
      allowedAudiences: [WEB_CLIENT_ID],
      nowSeconds: now,
      fetchImpl: mockFetch,
    });
    expect(verified1).toMatchObject({
      sub: "google_sub_mobile_1",
      email: "android.user@gmail.com",
      emailVerified: true,
      name: "Android Trader",
      aud: WEB_CLIENT_ID,
      azp: ANDROID_CLIENT_ID,
    });
    expect(fetchCount).toBe(1);

    // Second token signed with rotated key kid-2 triggers one cache-miss refetch
    const token2 = signTestJwt(
      {
        iss: "accounts.google.com",
        aud: WEB_CLIENT_ID,
        sub: "google_sub_mobile_2",
        email: "rotated@gmail.com",
        email_verified: "true",
        exp: now + 3600,
      },
      {
        header: { alg: "RS256", typ: "JWT", kid: "google-test-kid-2" },
        privateKey: rsaPair2.privateKey,
      }
    );

    const verified2 = await verifyGoogleIdToken(token2, {
      allowedAudiences: [WEB_CLIENT_ID],
      nowSeconds: now,
      fetchImpl: mockFetch,
    });
    expect(verified2.sub).toBe("google_sub_mobile_2");
    expect(fetchCount).toBe(2);
  });

  it("rejects tampered signatures, wrong audience, expired tokens, alg confusion, and unverified emails", async () => {
    const mockFetch: typeof fetch = vi.fn(async () =>
      new Response(JSON.stringify({ keys: [jwk1] }), { status: 200 })
    ) as unknown as typeof fetch;

    const now = Math.floor(Date.now() / 1000);

    // 1. Wrong audience
    const wrongAud = signTestJwt({
      iss: "https://accounts.google.com",
      aud: "other-app.apps.googleusercontent.com",
      sub: "sub_1",
      email: "a@gmail.com",
      email_verified: true,
      exp: now + 3600,
    });
    await expect(
      verifyGoogleIdToken(wrongAud, {
        allowedAudiences: [WEB_CLIENT_ID],
        nowSeconds: now,
        fetchImpl: mockFetch,
      })
    ).rejects.toMatchObject({ status: 401, code: "INVALID_AUDIENCE" });

    // 2. Expired token
    const expired = signTestJwt({
      iss: "https://accounts.google.com",
      aud: WEB_CLIENT_ID,
      sub: "sub_1",
      email: "a@gmail.com",
      email_verified: true,
      exp: now - 300,
    });
    await expect(
      verifyGoogleIdToken(expired, {
        allowedAudiences: [WEB_CLIENT_ID],
        nowSeconds: now,
        fetchImpl: mockFetch,
      })
    ).rejects.toMatchObject({ status: 401, code: "TOKEN_EXPIRED" });

    // 3. Wrong signing key (tampered signature)
    const badSig = signTestJwt(
      {
        iss: "https://accounts.google.com",
        aud: WEB_CLIENT_ID,
        sub: "sub_1",
        email: "a@gmail.com",
        email_verified: true,
        exp: now + 3600,
      },
      {
        header: { alg: "RS256", typ: "JWT", kid: "google-test-kid-1" },
        privateKey: rsaPair2.privateKey, // mismatches jwk1
      }
    );
    await expect(
      verifyGoogleIdToken(badSig, {
        allowedAudiences: [WEB_CLIENT_ID],
        nowSeconds: now,
        fetchImpl: mockFetch,
      })
    ).rejects.toMatchObject({ status: 401, code: "INVALID_SIGNATURE" });

    // 4. Algorithm confusion (HS256)
    const algNone = signTestJwt(
      {
        iss: "https://accounts.google.com",
        aud: WEB_CLIENT_ID,
        sub: "sub_1",
        email: "a@gmail.com",
        email_verified: true,
        exp: now + 3600,
      },
      { header: { alg: "HS256", kid: "google-test-kid-1" } }
    );
    await expect(
      verifyGoogleIdToken(algNone, {
        allowedAudiences: [WEB_CLIENT_ID],
        nowSeconds: now,
        fetchImpl: mockFetch,
      })
    ).rejects.toBeInstanceOf(GoogleIdTokenError);

    // 5. Unverified email
    const unverified = signTestJwt({
      iss: "https://accounts.google.com",
      aud: WEB_CLIENT_ID,
      sub: "sub_1",
      email: "unverified@gmail.com",
      email_verified: false,
      exp: now + 3600,
    });
    await expect(
      verifyGoogleIdToken(unverified, {
        allowedAudiences: [WEB_CLIENT_ID],
        nowSeconds: now,
        fetchImpl: mockFetch,
      })
    ).rejects.toMatchObject({ status: 403, code: "EMAIL_NOT_VERIFIED" });

    // Audience list merges AUTH_GOOGLE_ID + GOOGLE_MOBILE_CLIENT_IDS cleanly
    expect(
      getAllowedGoogleAudiences({
        NODE_ENV: "test",
        AUTH_GOOGLE_ID: WEB_CLIENT_ID,
        GOOGLE_MOBILE_CLIENT_IDS: `${ANDROID_CLIENT_ID}, null, `,
      })
    ).toEqual([WEB_CLIENT_ID, ANDROID_CLIENT_ID]);
  });

  it("issues a valid NextAuth v5 encrypted session cookie that decodes with next-auth/jwt and safely links existing users", async () => {
    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ keys: [jwk1] }), { status: 200 })
    ) as unknown as typeof fetch;

    // Seed an existing email/password user to prove safe account linking works identically
    const existing = await mockPrisma.user.create({
      data: {
        email: "existing.mobile@gmail.com",
        passwordHash: "$2b$10$originalpasswordhash",
        role: "USER",
        status: "ACTIVE",
      },
    });

    const now = Math.floor(Date.now() / 1000);
    const idToken = signTestJwt({
      iss: "https://accounts.google.com",
      aud: WEB_CLIENT_ID,
      azp: ANDROID_CLIENT_ID,
      sub: "google_sub_existing_99",
      email: "Existing.Mobile@gmail.com",
      email_verified: true,
      name: "Mobile Pro Trader",
      picture: "https://lh3.googleusercontent.com/avatar.png",
      exp: now + 3600,
    });

    const { POST } = await import("@/app/api/auth/google-mobile/route");
    const req = new NextRequest("https://xauusdtracker.com/api/auth/google-mobile", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-proto": "https",
      },
      body: JSON.stringify({ idToken }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body).toMatchObject({
      ok: true,
      isNewUser: false,
      linkedExistingUser: true,
      user: {
        id: existing.id,
        email: "existing.mobile@gmail.com",
        name: "Mobile Pro Trader",
        role: "USER",
        status: "ACTIVE",
      },
    });

    // Existing passwordHash MUST remain untouched
    expect(store.users.get(existing.id).passwordHash).toBe(
      "$2b$10$originalpasswordhash"
    );

    // Extract the exact __Secure-authjs.session-token cookie and decode it with NextAuth's own decoder!
    const setCookies = res.headers.getSetCookie();
    const sessionHeader = setCookies.find((c) =>
      c.startsWith("__Secure-authjs.session-token=")
    );
    expect(sessionHeader).toBeDefined();
    expect(sessionHeader).toContain("HttpOnly");
    expect(sessionHeader).toContain("Secure");
    expect(sessionHeader?.toLowerCase()).toContain("samesite=lax");
    expect(setCookies.some((c) => c.startsWith("xauusd_logged_in=1;"))).toBe(true);

    const rawCookieVal = sessionHeader!.split(";")[0].split("=").slice(1).join("=");
    const secret =
      typeof authConfig.secret === "string"
        ? authConfig.secret
        : process.env.AUTH_SECRET || "";
    const decoded = await decode({
      token: rawCookieVal,
      secret,
      salt: "__Secure-authjs.session-token",
    });

    expect(decoded).toMatchObject({
      sub: existing.id,
      id: existing.id,
      email: "existing.mobile@gmail.com",
      name: "Mobile Pro Trader",
      role: "USER",
      status: "ACTIVE",
      tokenVersion: 0,
      revoked: false,
    });
  });

  it("blocks suspended users with 403 and issues no session cookie", async () => {
    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ keys: [jwk1] }), { status: 200 })
    ) as unknown as typeof fetch;

    await mockPrisma.user.create({
      data: {
        email: "suspended.mobile@gmail.com",
        passwordHash: null,
        role: "USER",
        status: "SUSPENDED",
      },
    });

    const now = Math.floor(Date.now() / 1000);
    const idToken = signTestJwt({
      iss: "https://accounts.google.com",
      aud: WEB_CLIENT_ID,
      sub: "google_sub_suspended",
      email: "suspended.mobile@gmail.com",
      email_verified: true,
      exp: now + 3600,
    });

    const { POST } = await import("@/app/api/auth/google-mobile/route");
    const req = new NextRequest("https://xauusdtracker.com/api/auth/google-mobile", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-proto": "https",
      },
      body: JSON.stringify({ idToken }),
    });

    const res = await POST(req);
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(body.code).toBe("SUSPENDED");
    expect(
      res.headers
        .getSetCookie()
        .some((c) => c.includes("authjs.session-token"))
    ).toBe(false);
  });
});
