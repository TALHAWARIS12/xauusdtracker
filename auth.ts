import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { z } from "zod";
import { authConfig } from "@/auth.config";
import { checkRateLimit, RATE_LIMIT_PRESETS } from "@/lib/security/rate-limit";

const credentialsSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1, "Password is required").max(72),
});

const DB_SESSION_REVALIDATE_MS = 5 * 60_000; // Re-verify user status/role/tokenVersion every 5m

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  session: {
    strategy: "jwt",
    maxAge: 30 * 24 * 60 * 60,
    updateAge: 12 * 60 * 60,
  },
  callbacks: {
    ...authConfig.callbacks,
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.email = user.email ?? token.email;
        token.role = user.role ?? "USER";
        token.status = user.status ?? "ACTIVE";
        token.tokenVersion = user.tokenVersion ?? 0;
        token.lastVerifiedAt = Date.now();
        token.revoked = false;
        return token;
      }

      if (token.revoked) {
        return token;
      }

      // Periodically re-verify user role, status, and tokenVersion against DB
      // so suspended, demoted, or password-reset sessions cannot persist.
      const userId =
        typeof token.id === "string" && token.id
          ? token.id
          : typeof token.sub === "string" && token.sub
          ? token.sub
          : null;
      if (userId && !token.id) {
        token.id = userId;
      }
      const lastVerified =
        typeof token.lastVerifiedAt === "number" ? token.lastVerifiedAt : 0;

      if (userId && Date.now() - lastVerified >= DB_SESSION_REVALIDATE_MS) {
        try {
          const dbUser = await prisma.user.findUnique({
            where: { id: userId },
            select: {
              id: true,
              email: true,
              role: true,
              status: true,
              tokenVersion: true,
            },
          });

          if (!dbUser || dbUser.status !== "ACTIVE") {
            token.revoked = true;
            token.status = "SUSPENDED";
            token.role = "USER";
            return token;
          }

          if (
            typeof token.tokenVersion === "number" &&
            dbUser.tokenVersion !== token.tokenVersion
          ) {
            // Password was reset or role/security version rotated: revoke stale JWT
            // without mislabeling the user account as SUSPENDED.
            token.revoked = true;
            token.status = dbUser.status;
            token.role = "USER";
            return token;
          }

          token.id = dbUser.id;
          token.email = dbUser.email ?? token.email;
          token.role = dbUser.role;
          token.status = dbUser.status;
          token.tokenVersion = dbUser.tokenVersion;
          token.lastVerifiedAt = Date.now();
        } catch (err) {
          console.warn("[auth] DB session revalidation skipped due to error:", err);
        }
      }

      return token;
    },
  },
  providers: [
    Credentials({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        const parsedCredentials = credentialsSchema.safeParse(credentials);

        if (!parsedCredentials.success) {
          return null;
        }

        const normalizedEmail = parsedCredentials.data.email.toLowerCase().trim();
        const { password } = parsedCredentials.data;

        // Protect credentials sign-in against brute force
        const rl = checkRateLimit(
          `auth:login:${normalizedEmail}`,
          RATE_LIMIT_PRESETS.AUTH_LOGIN
        );
        if (!rl.allowed) {
          return null;
        }

        const user = await prisma.user.findUnique({
          where: { email: normalizedEmail },
        });

        if (!user || !user.passwordHash) {
          return null;
        }

        // Block suspended / deactivated accounts from signing in
        if (user.status !== "ACTIVE") {
          return null;
        }

        const isPasswordValid = await bcrypt.compare(password, user.passwordHash);

        if (!isPasswordValid) {
          return null;
        }

        // Record last login timestamp (non-blocking)
        prisma.user
          .update({
            where: { id: user.id },
            data: { lastLoginAt: new Date() },
          })
          .catch(() => null);

        return {
          id: user.id,
          email: user.email,
          role: user.role,
          status: user.status,
          tokenVersion: user.tokenVersion,
        };
      },
    }),
  ],
});
