import { z } from "zod";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { resolveCountryCodeFromRequest } from "@/lib/analytics/geo-intelligence";
import { formatOAuthProvidersLabel } from "@/lib/auth/oauth-account";

export const registerSchema = z
  .object({
    email: z
      .string()
      .trim()
      .min(1, "Email is required")
      .email("Please enter a valid email address"),
    password: z
      .string()
      .min(8, "Password must be at least 8 characters long")
      .max(72, "Password must not exceed 72 characters"),
    confirmPassword: z.string().min(1, "Please confirm your password"),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export type RegisterFieldErrors = {
  email?: string[];
  password?: string[];
  confirmPassword?: string[];
};

export interface RegisterUserCoreInput {
  email: unknown;
  password: unknown;
  confirmPassword: unknown;
  referralCode?: unknown;
  timezone?: unknown;
}

export type RegisterUserCoreResult =
  | {
      ok: true;
      userId: string;
      email: string;
    }
  | {
      ok: false;
      status: 400;
      code: "VALIDATION";
      error: string;
      fieldErrors: RegisterFieldErrors;
    }
  | {
      ok: false;
      status: 409;
      code: "EMAIL_EXISTS";
      error: string;
    }
  | {
      ok: false;
      status: 500;
      code: "SERVER_ERROR";
      error: string;
    };

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}

/**
 * Shared registration core used identically by the website `registerUser` Server Action
 * and the mobile `POST /api/auth/register` JSON endpoint.
 */
export async function registerUserCore(
  input: RegisterUserCoreInput,
  options?: { requestHeaders?: Headers | null }
): Promise<RegisterUserCoreResult> {
  const validationResult = registerSchema.safeParse({
    email: typeof input.email === "string" ? input.email : "",
    password: typeof input.password === "string" ? input.password : "",
    confirmPassword:
      typeof input.confirmPassword === "string" ? input.confirmPassword : "",
  });

  if (!validationResult.success) {
    const flattened = validationResult.error.flatten();
    return {
      ok: false,
      status: 400,
      code: "VALIDATION",
      error: "Please correct the errors in the form.",
      fieldErrors: flattened.fieldErrors,
    };
  }

  const { email, password } = validationResult.data;

  try {
    const normalizedEmail = email.toLowerCase().trim();

    const existingUser = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: {
        id: true,
        passwordHash: true,
        accounts: { select: { provider: true } },
      },
    });

    if (existingUser) {
      if (!existingUser.passwordHash && existingUser.accounts.length > 0) {
        const providerLabel = formatOAuthProvidersLabel(
          existingUser.accounts.map((a) => a.provider)
        );
        return {
          ok: false,
          status: 409,
          code: "EMAIL_EXISTS",
          error: `An account with this email already exists via ${providerLabel}. Please sign in with ${providerLabel} instead.`,
        };
      }
      return {
        ok: false,
        status: 409,
        code: "EMAIL_EXISTS",
        error: "An account with this email address is already registered.",
      };
    }

    // Salt rounds 10 as strictly specified
    const passwordHash = await bcrypt.hash(password, 10);

    // Validate referral code if provided
    let referredByCode: string | undefined;
    if (
      typeof input.referralCode === "string" &&
      input.referralCode.trim().length > 0
    ) {
      const normalizedRef = input.referralCode.trim().toUpperCase();
      const referrer = await prisma.user.findUnique({
        where: { referralCode: normalizedRef },
        select: { id: true },
      });
      if (referrer) {
        referredByCode = normalizedRef;
      }
    }

    const createdUser = await prisma.user.create({
      data: {
        email: normalizedEmail,
        passwordHash,
        role: "USER",
        referredByCode: referredByCode ?? null,
        subscription: {
          create: {
            status: "INACTIVE",
          },
        },
      },
    });

    // Record account origin country from Vercel IP headers or client timezone
    try {
      const countryCode = resolveCountryCodeFromRequest(
        options?.requestHeaders ?? new Headers(),
        typeof input.timezone === "string" ? input.timezone : null
      );
      await prisma.siteVisit.create({
        data: {
          path: "/__account_geo__",
          ipHash: createdUser.id,
          userAgent: countryCode,
          referrer: normalizedEmail,
        },
      });
    } catch {}

    return {
      ok: true,
      userId: createdUser.id,
      email: normalizedEmail,
    };
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return {
        ok: false,
        status: 409,
        code: "EMAIL_EXISTS",
        error: "An account with this email address is already registered.",
      };
    }
    console.error("Registration error:", error);
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: "Internal server error. Failed to create terminal account.",
    };
  }
}
