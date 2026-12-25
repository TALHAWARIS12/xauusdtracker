"use server";

import { z } from "zod";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { signIn, signOut } from "@/auth";
import { redirect } from "next/navigation";
import { cookies, headers } from "next/headers";
import { resolveCountryCodeFromRequest } from "@/lib/analytics/geo-intelligence";
import {
  checkRateLimit,
  extractClientIp,
  RATE_LIMIT_PRESETS,
} from "@/lib/security/rate-limit";

const registerSchema = z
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

export type RegisterState = {
  success?: boolean;
  error?: string;
  fieldErrors?: {
    email?: string[];
    password?: string[];
    confirmPassword?: string[];
  };
};

export async function registerUser(
  _prevState: RegisterState | null,
  formData: FormData
): Promise<RegisterState> {
  const rawEmail = formData.get("email");
  const rawPassword = formData.get("password");
  const rawConfirmPassword = formData.get("confirmPassword");
  const rawReferralCode = formData.get("referralCode");

  const validationResult = registerSchema.safeParse({
    email: rawEmail,
    password: rawPassword,
    confirmPassword: rawConfirmPassword,
  });

  if (!validationResult.success) {
    const flattened = validationResult.error.flatten();
    return {
      success: false,
      error: "Please correct the errors in the form.",
      fieldErrors: flattened.fieldErrors,
    };
  }

  const { email, password } = validationResult.data;

  try {
    const normalizedEmail = email.toLowerCase().trim();

    const existingUser = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (existingUser) {
      return {
        success: false,
        error: "An account with this email address is already registered.",
      };
    }

    // Salt rounds 10 as strictly specified
    const passwordHash = await bcrypt.hash(password, 10);

    // Validate referral code if provided
    let referredByCode: string | undefined;
    if (rawReferralCode && typeof rawReferralCode === "string" && rawReferralCode.trim().length > 0) {
      const referrer = await prisma.user.findUnique({
        where: { referralCode: rawReferralCode.trim().toUpperCase() },
        select: { id: true },
      });
      if (referrer) {
        referredByCode = rawReferralCode.trim().toUpperCase();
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
      const reqHeaders = await headers();
      const rawTimezone = formData.get("timezone");
      const countryCode = resolveCountryCodeFromRequest(
        reqHeaders,
        typeof rawTimezone === "string" ? rawTimezone : null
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

    // Clear any leftover test cookies from previous browser sessions
    try {
      const cookieStore = await cookies();
      cookieStore.delete("sandbox_pro");
      cookieStore.delete("pro_access");
    } catch {}

    return {
      success: true,
    };
  } catch (error) {
    console.error("Registration error:", error);
    return {
      success: false,
      error: "Internal server error. Failed to create terminal account.",
    };
  }
}

export async function handleSignOut() {
  try {
    const cookieStore = await cookies();
    cookieStore.delete("sandbox_pro");
    cookieStore.delete("pro_access");
    cookieStore.delete("xauusd_logged_in");
  } catch {}
  await signOut({ redirectTo: "/login" });
}

export type LoginState = {
  error?: string;
};

export async function loginUser(
  _prevState: LoginState | null,
  formData: FormData
): Promise<LoginState | null> {
  const email = formData.get("email") as string;
  const password = formData.get("password") as string;

  if (!email || !password) {
    return { error: "Both terminal email and password are required." };
  }

  const normalizedEmail = email.trim().toLowerCase();

  try {
    const reqHeaders = await headers();
    const ip = extractClientIp(reqHeaders);
    const ipLimit = checkRateLimit(
      `auth:login-ip:${ip}`,
      RATE_LIMIT_PRESETS.AUTH_LOGIN
    );
    if (!ipLimit.allowed) {
      return {
        error: `Too many sign-in attempts. Please wait ${ipLimit.retryAfterSeconds} seconds and try again.`,
      };
    }
  } catch {}

  try {
    // Check if account is explicitly suspended before attempting signIn so user gets accurate feedback
    const existing = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: { status: true },
    });
    if (existing && existing.status !== "ACTIVE") {
      return {
        error: "This account has been suspended. Please contact support for assistance.",
      };
    }
  } catch {}

  try {
    const result = await signIn("credentials", {
      email: normalizedEmail,
      password,
      redirect: false,
    });

    if (typeof result === "string" && result.includes("error=")) {
      return {
        error: "Invalid access credentials. Terminal clearance rejected.",
      };
    }
  } catch (error) {
    // Next.js redirection works by throwing a NEXT_REDIRECT error
    if (
      typeof error === "object" &&
      error !== null &&
      "digest" in error &&
      typeof (error as any).digest === "string" &&
      (error as any).digest.startsWith("NEXT_REDIRECT")
    ) {
      throw error;
    }

    return {
      error: "Invalid access credentials. Terminal clearance rejected.",
    };
  }

  try {
    const cookieStore = await cookies();
    cookieStore.set("xauusd_logged_in", "1", {
      path: "/",
      maxAge: 30 * 24 * 60 * 60,
      sameSite: "lax",
      httpOnly: false,
    });
  } catch {}

  const rawCallback = formData.get("callbackUrl");
  const safeCallback =
    typeof rawCallback === "string" &&
    rawCallback.startsWith("/") &&
    !rawCallback.startsWith("//")
      ? rawCallback
      : "/dashboard";

  // Issue relative redirect to keep the operator session on the current active domain
  redirect(safeCallback);
}

export type ChangePasswordState = {
  success?: boolean;
  error?: string;
};

export async function changePassword(
  _prevState: ChangePasswordState | null,
  formData: FormData
): Promise<ChangePasswordState> {
  const { auth } = await import("@/auth");
  const session = await auth();

  if (!session?.user?.id) {
    return { error: "You must be signed in to change your password." };
  }

  const pwLimit = checkRateLimit(
    `auth:pw-change:${session.user.id}`,
    RATE_LIMIT_PRESETS.AUTH_PASSWORD_CHANGE
  );
  if (!pwLimit.allowed) {
    return {
      error: `Too many password change attempts. Please wait ${pwLimit.retryAfterSeconds} seconds.`,
    };
  }

  const currentPassword = formData.get("currentPassword") as string;
  const newPassword = formData.get("newPassword") as string;
  const confirmNewPassword = formData.get("confirmNewPassword") as string;

  if (!currentPassword || !newPassword || !confirmNewPassword) {
    return { error: "All password fields are required." };
  }

  if (newPassword.length < 8 || newPassword.length > 72) {
    return { error: "New password must be between 8 and 72 characters long." };
  }

  if (newPassword !== confirmNewPassword) {
    return { error: "New passwords do not match." };
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
  });

  if (!user || !user.passwordHash) {
    return { error: "User record not found." };
  }

  if (user.status !== "ACTIVE") {
    return { error: "This account has been suspended." };
  }

  const isValid = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!isValid) {
    return { error: "Current password does not match our records." };
  }

  const newHash = await bcrypt.hash(newPassword, 10);
  await prisma.user.update({
    where: { id: session.user.id },
    data: {
      passwordHash: newHash,
      tokenVersion: { increment: 1 },
    },
  });

  // Immediately re-issue a fresh JWT with the updated tokenVersion for THIS browser
  // so changing their own password revokes other devices without silently dropping
  // their active session back to Freemium 5 minutes later.
  try {
    await signIn("credentials", {
      email: user.email,
      password: newPassword,
      redirect: false,
    });
    const cookieStore = await cookies();
    cookieStore.set("xauusd_logged_in", "1", {
      path: "/",
      maxAge: 30 * 24 * 60 * 60,
      sameSite: "lax",
      httpOnly: false,
    });
  } catch (reauthErr) {
    console.warn("[auth] Failed to rotate session after password change:", reauthErr);
  }

  return { success: true };
}
