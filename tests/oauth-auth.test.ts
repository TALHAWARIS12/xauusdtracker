import crypto from "crypto";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import {
  detectSecureRequest,
  diagnoseOAuthProviderConfig,
  extractAppleProfile,
  generateAppleClientSecret,
  getAppleOAuthConfig,
  getGoogleOAuthConfig,
  getOAuthCookieConfig,
  normalizePemPrivateKey,
  resetAppleClientSecretCache,
} from "@/lib/auth/oauth-config";
import { resolveAuthPageError } from "@/lib/auth/oauth-errors";
import {
  buildOAuthOnlyLoginMessage,
  formatOAuthProvidersLabel,
  isApplePrivateRelayEmail,
  resolveOrCreateOAuthUser,
} from "@/lib/auth/oauth-account";
import { resetRateLimitStore } from "@/lib/security/rate-limit";

// Stateful in-memory DB mock to verify real end-to-end persistence & linking semantics
const store = vi.hoisted(() => {
  const users = new Map<string, any>();
  const accounts = new Map<string, any>(); // key: `${provider}:${providerAccountId}`
  const visits: any[] = [];
  let seq = 1;
  return {
    users,
    accounts,
    visits,
    nextId: (prefix: string) => `${prefix}_${seq++}`,
    reset() {
      users.clear();
      accounts.clear();
      visits.length = 0;
      seq = 1;
    },
  };
});

const mockPrisma: any = vi.hoisted(() => {
  const db: any = {
    user: {
      findUnique: vi.fn(async ({ where, include, select }: any) => {
        let found: any = null;
        if (where.id) {
          found = store.users.get(where.id) ?? null;
        } else if (where.email) {
          for (const u of store.users.values()) {
            if (u.email === where.email) {
              found = u;
              break;
            }
          }
        } else if (where.referralCode) {
          for (const u of store.users.values()) {
            if (u.referralCode === where.referralCode) {
              found = u;
              break;
            }
          }
        }
        if (!found) return null;
        const linked = Array.from(store.accounts.values()).filter(
          (a) => a.userId === found.id
        );
        if (include?.accounts || select?.accounts) {
          return { ...found, accounts: linked };
        }
        return { ...found };
      }),
      create: vi.fn(async ({ data }: any) => {
        for (const u of store.users.values()) {
          if (u.email === data.email) {
            throw Object.assign(new Error("Unique constraint failed on email"), {
              code: "P2002",
            });
          }
        }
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
          referralCode: data.referralCode ?? null,
          referredByCode: data.referredByCode ?? null,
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
          const key = `${acc.provider}:${acc.providerAccountId}`;
          store.accounts.set(key, acc);
        }

        return { ...row };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const existing = store.users.get(where.id);
        if (!existing) throw new Error("User not found");
        const updated = {
          ...existing,
          ...data,
          tokenVersion: data.tokenVersion?.increment
            ? existing.tokenVersion + data.tokenVersion.increment
            : existing.tokenVersion,
          updatedAt: new Date(),
        };
        store.users.set(where.id, updated);
        return { ...updated };
      }),
      delete: vi.fn(async ({ where }: any) => {
        const existing = store.users.get(where.id);
        store.users.delete(where.id);
        for (const [k, a] of store.accounts.entries()) {
          if (a.userId === where.id) store.accounts.delete(k);
        }
        return existing;
      }),
    },
    account: {
      findUnique: vi.fn(async ({ where, include }: any) => {
        const key = `${where.provider_providerAccountId.provider}:${where.provider_providerAccountId.providerAccountId}`;
        const acc = store.accounts.get(key);
        if (!acc) return null;
        if (include?.user) {
          const user = store.users.get(acc.userId) ?? null;
          return { ...acc, user };
        }
        return { ...acc };
      }),
      create: vi.fn(async ({ data }: any) => {
        const key = `${data.provider}:${data.providerAccountId}`;
        if (store.accounts.has(key)) {
          throw Object.assign(new Error("Unique constraint failed on account"), {
            code: "P2002",
          });
        }
        const acc = { id: store.nextId("acc"), ...data };
        store.accounts.set(key, acc);
        return { ...acc };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        for (const [k, acc] of store.accounts.entries()) {
          if (acc.id === where.id) {
            const updated = { ...acc, ...data };
            store.accounts.set(k, updated);
            return { ...updated };
          }
        }
        throw new Error("Account not found");
      }),
    },
    siteVisit: {
      create: vi.fn(async ({ data }: any) => {
        store.visits.push(data);
        return data;
      }),
    },
    $transaction: vi.fn(async (cb: any) => cb(db)),
  };
  return db;
});

vi.mock("@/lib/prisma", () => ({
  prisma: mockPrisma,
}));

const mockAuth = vi.hoisted(() => vi.fn());
const mockSignIn = vi.hoisted(() => vi.fn());
const mockSignOut = vi.hoisted(() => vi.fn());
const mockHandlersGet = vi.hoisted(() => vi.fn());
const mockHandlersPost = vi.hoisted(() => vi.fn());

vi.mock("@/auth", () => ({
  auth: mockAuth,
  signIn: mockSignIn,
  signOut: mockSignOut,
  handlers: {
    GET: mockHandlersGet,
    POST: mockHandlersPost,
  },
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: vi.fn(),
    set: vi.fn(),
    delete: vi.fn(),
  })),
  headers: vi.fn(async () => new Headers()),
}));

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    const err = Object.assign(new Error(`NEXT_REDIRECT:${url}`), {
      digest: `NEXT_REDIRECT;replace;${url};307;`,
    });
    throw err;
  }),
}));

describe("Google & Apple OAuth Configuration, Apple Quirks, Account Linking & Guards", () => {
  beforeEach(() => {
    store.reset();
    vi.clearAllMocks();
    resetAppleClientSecretCache();
    resetRateLimitStore();
  });

  describe("Apple ES256 Client Secret & Provider Config", () => {
    it("generates a cryptographically valid ES256 JWT verifiable against the P-256 public key", () => {
      const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", {
        namedCurve: "prime256v1",
      });
      const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
      // Simulate Vercel single-line env var with escaped \n
      const escapedPem = pem.replace(/\n/g, "\\n");

      const jwt = generateAppleClientSecret({
        clientId: "com.xauusdtracker.web",
        teamId: "TEAM123456",
        keyId: "KEY9876543",
        privateKey: `"${escapedPem}"`,
        nowSeconds: 1_700_000_000,
        ttlSeconds: 3600,
      });

      const parts = jwt.split(".");
      expect(parts).toHaveLength(3);

      const header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
      const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));

      expect(header).toEqual({ alg: "ES256", kid: "KEY9876543", typ: "JWT" });
      expect(payload).toEqual({
        iss: "TEAM123456",
        iat: 1_700_000_000,
        exp: 1_700_003_600,
        aud: "https://appleid.apple.com",
        sub: "com.xauusdtracker.web",
      });

      const verified = crypto.verify(
        "sha256",
        Buffer.from(`${parts[0]}.${parts[1]}`, "utf8"),
        { key: publicKey, dsaEncoding: "ieee-p1363" },
        Buffer.from(parts[2], "base64url")
      );
      expect(verified).toBe(true);
    });

    it("falls back gracefully without throwing when APPLE_PRIVATE_KEY is malformed", () => {
      const warnSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const cfg = getAppleOAuthConfig({
        NODE_ENV: "test",
        AUTH_APPLE_ID: "com.xauusdtracker.web",
        APPLE_TEAM_ID: "TEAM123",
        APPLE_KEY_ID: "KEY123",
        APPLE_PRIVATE_KEY: "not-a-valid-pem",
      });
      expect(cfg).toBeNull();

      // Static secret fallback still works if supplied
      const fallbackCfg = getAppleOAuthConfig({
        NODE_ENV: "test",
        AUTH_APPLE_ID: "com.xauusdtracker.web",
        APPLE_TEAM_ID: "TEAM123",
        APPLE_KEY_ID: "KEY123",
        APPLE_PRIVATE_KEY: "not-a-valid-pem",
        AUTH_APPLE_SECRET: "pre.signed.jwt",
      });
      expect(fallbackCfg).toEqual({
        clientId: "com.xauusdtracker.web",
        clientSecret: "pre.signed.jwt",
      });
      warnSpy.mockRestore();
    });

    it("resolves Google credentials from AUTH_GOOGLE_* or GOOGLE_CLIENT_* env vars", () => {
      expect(
        getGoogleOAuthConfig({
          NODE_ENV: "test",
          AUTH_GOOGLE_ID: "gid-1",
          AUTH_GOOGLE_SECRET: "gsec-1",
        })
      ).toEqual({ clientId: "gid-1", clientSecret: "gsec-1" });

      expect(
        getGoogleOAuthConfig({
          NODE_ENV: "test",
          GOOGLE_CLIENT_ID: "gid-2",
          GOOGLE_CLIENT_SECRET: "gsec-2",
        })
      ).toEqual({ clientId: "gid-2", clientSecret: "gsec-2" });

      expect(getGoogleOAuthConfig({ NODE_ENV: "test" })).toBeNull();
      expect(
        getAppleOAuthConfig({
          NODE_ENV: "test",
          AUTH_APPLE_ID: "null",
          APPLE_TEAM_ID: "null",
          APPLE_KEY_ID: "null",
          APPLE_PRIVATE_KEY: "null",
          AUTH_APPLE_SECRET: "null",
        })
      ).toBeNull();
    });

    it("unescapes PEM private keys safely", () => {
      const raw = '"-----BEGIN PRIVATE KEY-----\\nABC\\n-----END PRIVATE KEY-----"';
      expect(normalizePemPrivateKey(raw)).toBe(
        "-----BEGIN PRIVATE KEY-----\nABC\n-----END PRIVATE KEY-----"
      );
    });
  });

  describe("Apple form_post Cookies & Profile Extraction Quirks", () => {
    it("sets SameSite=None; Secure on HTTPS OAuth handshake cookies without weakening sessionToken", () => {
      const httpsCookies = getOAuthCookieConfig(true);
      expect(httpsCookies).toBeDefined();
      expect(httpsCookies?.state?.options).toMatchObject({
        sameSite: "none",
        secure: true,
        httpOnly: true,
      });
      expect(httpsCookies?.nonce?.options).toMatchObject({
        sameSite: "none",
        secure: true,
        httpOnly: true,
      });
      expect(httpsCookies?.callbackUrl?.options).toMatchObject({
        sameSite: "none",
        secure: true,
        httpOnly: true,
      });
      expect(httpsCookies?.pkceCodeVerifier?.options).toMatchObject({
        sameSite: "none",
        secure: true,
        httpOnly: true,
      });
      // sessionToken & csrfToken stay on default SameSite=Lax
      expect(httpsCookies?.sessionToken).toBeUndefined();
      expect(httpsCookies?.csrfToken).toBeUndefined();

      // Local HTTP dev keeps default SameSite=Lax cookies
      expect(getOAuthCookieConfig(false)).toBeUndefined();
    });

    it("detects HTTPS requests accurately from x-forwarded-proto and protocol", () => {
      const httpsReq = new NextRequest("https://xauusdtracker.com/api/auth/callback/apple", {
        method: "POST",
        headers: { "x-forwarded-proto": "https" },
      });
      const httpReq = new NextRequest("http://localhost:3000/api/auth/callback/google");
      expect(detectSecureRequest(httpsReq)).toBe(true);
      expect(detectSecureRequest(httpReq)).toBe(false);
    });

    it("captures Apple first-login name safely and returns null on subsequent logins without crashing", () => {
      // First login: Apple sends stringified or parsed user object + private relay email
      const firstLogin = extractAppleProfile({
        sub: "001234.abcdef987654.0123",
        email: "abc123xyz@privaterelay.appleid.com",
        email_verified: "true",
        is_private_email: "true",
        user: JSON.stringify({
          name: { firstName: "Ada", lastName: "Lovelace" },
          email: "abc123xyz@privaterelay.appleid.com",
        }),
      });
      expect(firstLogin).toEqual({
        sub: "001234.abcdef987654.0123",
        email: "abc123xyz@privaterelay.appleid.com",
        emailVerified: true,
        isPrivateEmail: true,
        name: "Ada Lovelace",
      });
      expect(isApplePrivateRelayEmail(firstLogin.email)).toBe(true);

      // Subsequent login: Apple sends NO user payload at all
      const repeatLogin = extractAppleProfile({
        sub: "001234.abcdef987654.0123",
        email: "abc123xyz@privaterelay.appleid.com",
        email_verified: true,
      });
      expect(repeatLogin.name).toBeNull();
      expect(repeatLogin.emailVerified).toBe(true);
      expect(repeatLogin.isPrivateEmail).toBe(true);

      // Malformed / partial user object never throws or produces "undefined"
      const partialLogin = extractAppleProfile({
        sub: "001234.partial",
        email: "trader@icloud.com",
        email_verified: "true",
        user: { name: { firstName: "Grace" } },
      });
      expect(partialLogin.name).toBe("Grace");
    });
  });

  describe("Safe Account Linking & Apple Name/Relay Persistence", () => {
    it("creates a new passwordless Apple user with first-login name and Hide My Email, and never overwrites name with null on repeat logins", async () => {
      // First sign-in via Apple with Hide My Email + name
      const first = await resolveOrCreateOAuthUser({
        provider: "apple",
        providerAccountId: "apple_sub_001",
        email: "relay99@privaterelay.appleid.com",
        emailVerified: true,
        name: "Satoshi Nakamoto",
        image: null,
        tokens: { type: "oidc", access_token: "tok_1", id_token: "id_1" },
      });

      expect(first.ok).toBe(true);
      if (!first.ok) throw new Error("expected ok");
      expect(first.isNewUser).toBe(true);
      expect(first.user.email).toBe("relay99@privaterelay.appleid.com");
      expect(first.user.name).toBe("Satoshi Nakamoto");
      expect(store.users.get(first.user.id).passwordHash).toBeNull();

      // Second sign-in via Apple: Apple omits BOTH name AND email!
      const second = await resolveOrCreateOAuthUser({
        provider: "apple",
        providerAccountId: "apple_sub_001",
        email: null,
        emailVerified: true,
        name: null,
        image: null,
        tokens: { type: "oidc", access_token: "tok_2" },
      });

      expect(second.ok).toBe(true);
      if (!second.ok) throw new Error("expected ok");
      expect(second.isNewUser).toBe(false);
      expect(second.user.id).toBe(first.user.id);
      // Persisted name MUST still be "Satoshi Nakamoto", NOT overwritten with null!
      expect(second.user.name).toBe("Satoshi Nakamoto");
      expect(second.user.email).toBe("relay99@privaterelay.appleid.com");
    });

    it("safely links Google and Apple to an existing password user without crashing or wiping passwordHash", async () => {
      // Seed an existing email/password user
      const existing = await mockPrisma.user.create({
        data: {
          email: "existing.trader@example.com",
          passwordHash: "$2b$10$existinghashvalue",
          role: "USER",
          status: "ACTIVE",
        },
      });

      // Sign in with Google using the same verified email
      const linkedGoogle = await resolveOrCreateOAuthUser({
        provider: "google",
        providerAccountId: "google_sub_777",
        email: "Existing.Trader@Example.com",
        emailVerified: true,
        name: "Existing Trader",
        image: "https://lh3.googleusercontent.com/avatar.png",
        tokens: { type: "oidc", access_token: "g_tok", refresh_token: "g_ref" },
      });

      expect(linkedGoogle.ok).toBe(true);
      if (!linkedGoogle.ok) throw new Error("expected ok");
      expect(linkedGoogle.isNewUser).toBe(false);
      expect(linkedGoogle.linkedExistingUser).toBe(true);
      expect(linkedGoogle.user.id).toBe(existing.id);
      expect(linkedGoogle.user.name).toBe("Existing Trader");

      // Original passwordHash MUST still be completely intact
      expect(store.users.get(existing.id).passwordHash).toBe("$2b$10$existinghashvalue");
      expect(store.accounts.has("google:google_sub_777")).toBe(true);

      // Same user can ALSO link Apple later with the same email
      const linkedApple = await resolveOrCreateOAuthUser({
        provider: "apple",
        providerAccountId: "apple_sub_777",
        email: "existing.trader@example.com",
        emailVerified: true,
        name: null,
        image: null,
      });

      expect(linkedApple.ok).toBe(true);
      if (!linkedApple.ok) throw new Error("expected ok");
      expect(linkedApple.user.id).toBe(existing.id);
      expect(linkedApple.user.name).toBe("Existing Trader");
      expect(store.accounts.has("apple:apple_sub_777")).toBe(true);
    });

    it("refuses email-based account linking when provider email is NOT verified", async () => {
      await mockPrisma.user.create({
        data: {
          email: "victim@example.com",
          passwordHash: "$2b$10$victimhash",
          role: "USER",
          status: "ACTIVE",
        },
      });

      const res = await resolveOrCreateOAuthUser({
        provider: "google",
        providerAccountId: "unverified_sub",
        email: "victim@example.com",
        emailVerified: false,
        name: "Attacker",
      });

      expect(res.ok).toBe(false);
      if (res.ok) throw new Error("expected failure");
      expect(res.code).toBe("EMAIL_NOT_VERIFIED");
      expect(res.redirectUrl).toBe("/login?error=EmailNotVerified");
      expect(store.accounts.has("google:unverified_sub")).toBe(false);
    });

    it("blocks suspended users from signing in via OAuth", async () => {
      await mockPrisma.user.create({
        data: {
          email: "banned@example.com",
          passwordHash: null,
          role: "USER",
          status: "SUSPENDED",
          accounts: {
            create: {
              type: "oidc",
              provider: "google",
              providerAccountId: "banned_google_sub",
            },
          },
        },
      });

      const res = await resolveOrCreateOAuthUser({
        provider: "google",
        providerAccountId: "banned_google_sub",
        email: "banned@example.com",
        emailVerified: true,
      });

      expect(res.ok).toBe(false);
      if (res.ok) throw new Error("expected failure");
      expect(res.code).toBe("SUSPENDED");
      expect(res.redirectUrl).toBe("/login?error=suspended");
    });
  });

  describe("Password Login, Account Deletion & Password Setup Guards for OAuth Users", () => {
    it("returns a clear friendly error (never crashes) when an OAuth-only user attempts password login", async () => {
      await mockPrisma.user.create({
        data: {
          email: "googleonly@example.com",
          passwordHash: null,
          role: "USER",
          status: "ACTIVE",
          accounts: {
            create: {
              type: "oidc",
              provider: "google",
              providerAccountId: "g_only_1",
            },
          },
        },
      });

      const { loginUser } = await import("@/actions/auth-actions");
      const fd = new FormData();
      fd.set("email", "googleonly@example.com");
      fd.set("password", "SomeRandomPassword123!");

      const result = await loginUser(null, fd);
      expect(result?.error).toContain("Google");
      expect(result?.error).toContain("Please sign in with Google");
      // Must never even invoke credentials signIn when passwordHash is null
      expect(mockSignIn).not.toHaveBeenCalled();

      expect(formatOAuthProvidersLabel(["google", "apple"])).toBe("Google or Apple");
      expect(buildOAuthOnlyLoginMessage(["apple"])).toContain("Please sign in with Apple");
    });

    it("handles POST /api/account/delete cleanly for OAuth-only users without crashing bcrypt", async () => {
      const oauthUser = await mockPrisma.user.create({
        data: {
          email: "appleuser@privaterelay.appleid.com",
          passwordHash: null,
          role: "USER",
          status: "ACTIVE",
        },
      });

      mockAuth.mockResolvedValue({ user: { id: oauthUser.id, email: oauthUser.email } });
      const { POST } = await import("@/app/api/account/delete/route");

      // Sending a random password without confirmEmail returns 400 (no 500 bcrypt crash!)
      const badReq = new Request("https://xauusdtracker.com/api/account/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: "wrong" }),
      });
      const badRes = await POST(badReq);
      expect(badRes.status).toBe(400);

      // Confirming with matching confirmEmail deletes cleanly
      const okReq = new Request("https://xauusdtracker.com/api/account/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmEmail: "APPLEUSER@privaterelay.appleid.com" }),
      });
      const okRes = await POST(okReq);
      expect(okRes.status).toBe(200);
      expect(store.users.has(oauthUser.id)).toBe(false);
    });

    it("allows an OAuth-only user to set an initial password via changePassword without currentPassword", async () => {
      const oauthUser = await mockPrisma.user.create({
        data: {
          email: "setpass@example.com",
          passwordHash: null,
          role: "USER",
          status: "ACTIVE",
        },
      });

      mockAuth.mockResolvedValue({ user: { id: oauthUser.id, email: oauthUser.email } });
      mockSignIn.mockResolvedValue(undefined);

      const { changePassword } = await import("@/actions/auth-actions");
      const fd = new FormData();
      fd.set("newPassword", "StrongNewPass123!");
      fd.set("confirmNewPassword", "StrongNewPass123!");

      const result = await changePassword(null, fd);
      expect(result.success).toBe(true);
      expect(store.users.get(oauthUser.id).passwordHash).toMatch(/^\$2[ab]\$10\$/);
    });
  });

  describe("End-to-End OAuth Route Hardening, Cancel Flows & Friendly UI Errors", () => {
    it("maps every OAuth error code to friendly copy and never leaks raw codes", () => {
      const canceledApple = resolveAuthPageError("OAuthCanceled", "apple");
      expect(canceledApple).toEqual({
        tone: "info",
        message:
          "Apple sign-in was canceled. You can try again or use another sign-in method below.",
      });

      const unavailableGoogle = resolveAuthPageError("ProviderUnavailable", "google");
      expect(unavailableGoogle?.tone).toBe("warning");
      expect(unavailableGoogle?.message).toContain("Google sign-in is temporarily unavailable");

      const conflict = resolveAuthPageError("OAuthAccountNotLinked", "google");
      expect(conflict?.message).toContain("already exists");
      expect(conflict?.message).not.toContain("OAuthAccountNotLinked");

      const unknown = resolveAuthPageError("RAW_INTERNAL_ERROR_999");
      expect(unknown?.message).toBe("Unable to complete sign-in. Please try again.");
      expect(unknown?.message).not.toContain("RAW_INTERNAL_ERROR_999");
    });

    it("intercepts Google and Apple user cancellations cleanly with 303 See Other to /login", async () => {
      const prevGoogleId = process.env.AUTH_GOOGLE_ID;
      const prevGoogleSecret = process.env.AUTH_GOOGLE_SECRET;
      const prevAppleId = process.env.AUTH_APPLE_ID;
      const prevAppleSecret = process.env.AUTH_APPLE_SECRET;

      process.env.AUTH_GOOGLE_ID = "test-google-id";
      process.env.AUTH_GOOGLE_SECRET = "test-google-secret";
      process.env.AUTH_APPLE_ID = "com.xauusdtracker.web";
      process.env.AUTH_APPLE_SECRET = "pre.signed.jwt";

      try {
        const { GET, POST } = await import("@/app/api/auth/[...nextauth]/route");

        // Google user cancel (GET ?error=access_denied)
        const googleCancelReq = new NextRequest(
          "https://xauusdtracker.com/api/auth/callback/google?error=access_denied&state=abc"
        );
        const googleCancelRes = await GET(googleCancelReq);
        expect(googleCancelRes.status).toBe(303);
        expect(googleCancelRes.headers.get("location")).toBe(
          "/login?error=OAuthCanceled&provider=google"
        );
        expect(mockHandlersGet).not.toHaveBeenCalled();

        // Apple user cancel (POST form_post body error=user_cancelled_authorize)
        const appleCancelReq = new NextRequest(
          "https://xauusdtracker.com/api/auth/callback/apple",
          {
            method: "POST",
            headers: { "content-type": "application/x-www-form-urlencoded" },
            body: "error=user_cancelled_authorize&state=xyz",
          }
        );
        const appleCancelRes = await POST(appleCancelReq);
        expect(appleCancelRes.status).toBe(303);
        expect(appleCancelRes.headers.get("location")).toBe(
          "/login?error=OAuthCanceled&provider=apple"
        );
        expect(mockHandlersPost).not.toHaveBeenCalled();
      } finally {
        if (prevGoogleId === undefined) delete process.env.AUTH_GOOGLE_ID;
        else process.env.AUTH_GOOGLE_ID = prevGoogleId;
        if (prevGoogleSecret === undefined) delete process.env.AUTH_GOOGLE_SECRET;
        else process.env.AUTH_GOOGLE_SECRET = prevGoogleSecret;
        if (prevAppleId === undefined) delete process.env.AUTH_APPLE_ID;
        else process.env.AUTH_APPLE_ID = prevAppleId;
        if (prevAppleSecret === undefined) delete process.env.AUTH_APPLE_SECRET;
        else process.env.AUTH_APPLE_SECRET = prevAppleSecret;
      }
    });

    it("fails gracefully (303 redirect + server diagnostic log, no 500 crash) when env vars are missing", async () => {
      const prevGoogleId = process.env.AUTH_GOOGLE_ID;
      const prevGoogleSecret = process.env.AUTH_GOOGLE_SECRET;
      const prevAltGoogleId = process.env.GOOGLE_CLIENT_ID;
      const prevAltGoogleSecret = process.env.GOOGLE_CLIENT_SECRET;
      delete process.env.AUTH_GOOGLE_ID;
      delete process.env.AUTH_GOOGLE_SECRET;
      delete process.env.GOOGLE_CLIENT_ID;
      delete process.env.GOOGLE_CLIENT_SECRET;

      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        const diag = diagnoseOAuthProviderConfig("google", { NODE_ENV: "test" });
        expect(diag.configured).toBe(false);
        expect(diag.missing).toEqual(["AUTH_GOOGLE_ID", "AUTH_GOOGLE_SECRET"]);

        const { GET } = await import("@/app/api/auth/[...nextauth]/route");
        const req = new NextRequest("https://xauusdtracker.com/api/auth/signin/google");
        const res = await GET(req);

        expect(res.status).toBe(303);
        expect(res.headers.get("location")).toBe(
          "/login?error=ProviderUnavailable&provider=google"
        );
        expect(warnSpy).toHaveBeenCalled();

        // Server Action also fails gracefully without throwing
        const { signInWithOAuth } = await import("@/actions/auth-actions");
        const actionRes = await signInWithOAuth("google");
        expect(actionRes.error).toContain("Google sign-in is not currently available");
      } finally {
        warnSpy.mockRestore();
        if (prevGoogleId !== undefined) process.env.AUTH_GOOGLE_ID = prevGoogleId;
        if (prevGoogleSecret !== undefined) process.env.AUTH_GOOGLE_SECRET = prevGoogleSecret;
        if (prevAltGoogleId !== undefined) process.env.GOOGLE_CLIENT_ID = prevAltGoogleId;
        if (prevAltGoogleSecret !== undefined) process.env.GOOGLE_CLIENT_SECRET = prevAltGoogleSecret;
      }
    });

    it("syncs xauusd_logged_in=1 cookie on successful OAuth callback and converts unexpected 500s to clean redirects", async () => {
      const prevGoogleId = process.env.AUTH_GOOGLE_ID;
      const prevGoogleSecret = process.env.AUTH_GOOGLE_SECRET;
      process.env.AUTH_GOOGLE_ID = "test-google-id";
      process.env.AUTH_GOOGLE_SECRET = "test-google-secret";
      const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      try {
        const { GET } = await import("@/app/api/auth/[...nextauth]/route");

        // Happy path: NextAuth returns 302 with __Secure-authjs.session-token
        const okHeaders = new Headers({ Location: "/dashboard" });
        okHeaders.append(
          "Set-Cookie",
          "__Secure-authjs.session-token=encrypted_jwt_value; Path=/; HttpOnly; Secure; SameSite=Lax"
        );
        mockHandlersGet.mockResolvedValueOnce(
          new Response(null, { status: 302, headers: okHeaders })
        );

        const okReq = new NextRequest(
          "https://xauusdtracker.com/api/auth/callback/google?code=123&state=xyz"
        );
        const okRes = await GET(okReq);
        expect(okRes.status).toBe(302);
        const cookies = okRes.headers.getSetCookie();
        expect(cookies.some((c) => c.startsWith("xauusd_logged_in=1;"))).toBe(true);
        expect(cookies.some((c) => c.startsWith("xauusd_oauth_ref=;"))).toBe(true);

        // Unexpected 500 from NextAuth converts to 303 redirect (never raw 500 JSON)
        mockHandlersGet.mockResolvedValueOnce(
          Response.json({ message: "Server configuration error" }, { status: 500 })
        );
        const errReq = new NextRequest(
          "https://xauusdtracker.com/api/auth/callback/google?code=bad&state=xyz"
        );
        const errRes = await GET(errReq);
        expect(errRes.status).toBe(303);
        expect(errRes.headers.get("location")).toBe(
          "/login?error=OAuthCallbackError&provider=google"
        );
      } finally {
        errSpy.mockRestore();
        if (prevGoogleId === undefined) delete process.env.AUTH_GOOGLE_ID;
        else process.env.AUTH_GOOGLE_ID = prevGoogleId;
        if (prevGoogleSecret === undefined) delete process.env.AUTH_GOOGLE_SECRET;
        else process.env.AUTH_GOOGLE_SECRET = prevGoogleSecret;
      }
    });

    it("keeps existing email/password register, login, and sign-out flows 100% intact", async () => {
      const { registerUser, loginUser, handleSignOut } = await import(
        "@/actions/auth-actions"
      );

      // Register new email/password account
      const regFd = new FormData();
      regFd.set("email", "classic@example.com");
      regFd.set("password", "ClassicPass123!");
      regFd.set("confirmPassword", "ClassicPass123!");
      const regRes = await registerUser(null, regFd);
      expect(regRes.success).toBe(true);

      // Login with credentials redirects cleanly to /dashboard
      mockSignIn.mockResolvedValueOnce(undefined);
      const loginFd = new FormData();
      loginFd.set("email", "classic@example.com");
      loginFd.set("password", "ClassicPass123!");
      await expect(loginUser(null, loginFd)).rejects.toMatchObject({
        digest: expect.stringContaining("NEXT_REDIRECT;replace;/dashboard"),
      });
      expect(mockSignIn).toHaveBeenCalledWith("credentials", {
        email: "classic@example.com",
        password: "ClassicPass123!",
        redirect: false,
      });

      // Sign out delegates cleanly to NextAuth signOut
      mockSignOut.mockResolvedValueOnce(undefined);
      await handleSignOut();
      expect(mockSignOut).toHaveBeenCalledWith({ redirectTo: "/login" });
    });
  });
});
