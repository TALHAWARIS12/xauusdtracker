import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { resetPasswordSchema } from "@/lib/admin/validators";
import { resetUserPasswordByAdmin } from "@/lib/admin/users-service";
import { resetRateLimitStore } from "@/lib/security/rate-limit";

const mockAuth = vi.hoisted(() => vi.fn());

vi.mock("@/auth", () => ({
  auth: mockAuth,
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

const mockPrisma: any = vi.hoisted(() => ({
  user: {
    findUnique: vi.fn(),
    update: vi.fn(),
  },
  adminAuditEvent: {
    create: vi.fn(),
  },
  $transaction: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: mockPrisma,
}));

describe("Admin Customer Password Reset Resilience & Validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitStore();
  });

  it("validates empty, whitespace-only, and valid custom passwords cleanly", () => {
    expect(resetPasswordSchema.parse({ customPassword: "" }).customPassword).toBe("");
    expect(resetPasswordSchema.parse({ customPassword: "   " }).customPassword).toBe("");
    expect(resetPasswordSchema.parse({}).customPassword).toBeUndefined();
    expect(
      resetPasswordSchema.parse({ customPassword: "  NewPass123!  " }).customPassword
    ).toBe("NewPass123!");
    expect(() =>
      resetPasswordSchema.parse({ customPassword: "short" })
    ).toThrow();
  });

  it("falls back to sequential update when Neon PgBouncer drops the interactive transaction", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    mockPrisma.user.findUnique.mockResolvedValueOnce({
      id: "cust_1",
      email: "customer@example.com",
    });

    // Simulate persistent Neon PgBouncer interactive transaction error
    mockPrisma.$transaction.mockRejectedValue(
      Object.assign(new Error("Transaction already closed"), { code: "P2028" })
    );

    mockPrisma.user.update.mockResolvedValueOnce({ id: "cust_1" });
    mockPrisma.adminAuditEvent.create.mockRejectedValueOnce(
      new Error("Audit timeout")
    );

    const res = await resetUserPasswordByAdmin(
      { id: "adm_1", email: "admin@xauusdtracker.com" },
      "cust_1",
      { customPassword: "", reason: "Customer locked out" }
    );

    expect(res.success).toBe(true);
    expect(res.email).toBe("customer@example.com");
    expect(res.newPassword.length).toBeGreaterThanOrEqual(12);
    expect(mockPrisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "cust_1" },
        select: { id: true },
        data: expect.objectContaining({
          passwordHash: expect.stringMatching(/^\$2[ab]\$10\$/),
          tokenVersion: { increment: 1 },
        }),
      })
    );

    warnSpy.mockRestore();
    errSpy.mockRestore();
  });

  it("resets a password via POST /api/admin/users/[id]/reset-password cleanly", async () => {
    mockAuth.mockResolvedValueOnce({
      user: { id: "adm_1", email: "admin@xauusdtracker.com", role: "ADMIN", tokenVersion: 0 },
    });

    // First findUnique is requireAdmin(), second is resetUserPasswordByAdmin()
    mockPrisma.user.findUnique
      .mockResolvedValueOnce({
        id: "adm_1",
        email: "admin@xauusdtracker.com",
        role: "ADMIN",
        status: "ACTIVE",
        tokenVersion: 0,
      })
      .mockResolvedValueOnce({
        id: "cust_2",
        email: "oauth-customer@gmail.com",
      });

    mockPrisma.$transaction.mockImplementationOnce(async (cb: any) =>
      cb({
        user: { update: mockPrisma.user.update.mockResolvedValueOnce({ id: "cust_2" }) },
        adminAuditEvent: {
          create: mockPrisma.adminAuditEvent.create.mockResolvedValueOnce({ id: "aud_1" }),
        },
      })
    );

    const { POST } = await import(
      "@/app/api/admin/users/[id]/reset-password/route"
    );
    const req = new NextRequest(
      "https://www.xauusdtracker.com/api/admin/users/cust_2/reset-password",
      {
        method: "POST",
        headers: {
          host: "www.xauusdtracker.com",
          origin: "https://www.xauusdtracker.com",
          "content-type": "application/json",
        },
        body: JSON.stringify({ customPassword: "   ", reason: "Support ticket #501" }),
      }
    );

    const res = await POST(req, { params: Promise.resolve({ id: "cust_2" }) });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.data.email).toBe("oauth-customer@gmail.com");
    expect(json.data.newPassword).toMatch(/^Xau!/);
  });
});
