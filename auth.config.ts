import type { NextAuthConfig } from "next-auth";

// If NEXTAUTH_URL or AUTH_URL points to xauusdtracker.com before DNS is routed,
// prevent NextAuth from overriding request origins and redirecting users to a dead host.
if (
  process.env.NEXTAUTH_URL?.includes("xauusdtracker.com") ||
  process.env.AUTH_URL?.includes("xauusdtracker.com")
) {
  if (process.env.VERCEL_URL) {
    process.env.NEXTAUTH_URL = `https://${process.env.VERCEL_URL}`;
    process.env.AUTH_URL = `https://${process.env.VERCEL_URL}`;
  } else {
    delete process.env.NEXTAUTH_URL;
    delete process.env.AUTH_URL;
  }
}

const resolvedAuthSecret =
  process.env.AUTH_SECRET ||
  process.env.NEXTAUTH_SECRET ||
  (process.env.NODE_ENV !== "production"
    ? "xauusdtracker_dev_only_secret_do_not_use_in_prod"
    : undefined);

export const authConfig: NextAuthConfig = {
  trustHost: true,
  secret: resolvedAuthSecret,
  session: {
    strategy: "jwt",
    maxAge: 7 * 24 * 60 * 60, // 7 days hard session expiry
    updateAge: 15 * 60, // Refresh session window every 15 minutes
  },
  pages: {
    signIn: "/login",
  },
  callbacks: {
    async redirect({ url, baseUrl }) {
      // Relative path: keep relative so browser remains on the current host
      if (url.startsWith("/") && !url.startsWith("//")) {
        return url;
      }
      try {
        const parsed = new URL(url);
        // If redirect URL points to dead custom domain, convert to relative path
        if (parsed.hostname === "xauusdtracker.com") {
          return `${parsed.pathname}${parsed.search}`;
        }
        // If same origin or vercel app, allow it
        if (parsed.origin === baseUrl || parsed.hostname.endsWith(".vercel.app")) {
          return url;
        }
      } catch {}
      return baseUrl;
    },
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.role = user.role ?? "USER";
        token.status = user.status ?? "ACTIVE";
        token.tokenVersion = user.tokenVersion ?? 0;
        token.lastVerifiedAt = Date.now();
        token.revoked = false;
      }
      return token;
    },
    async session({ session, token }) {
      if (token.revoked || token.status === "SUSPENDED") {
        // Return an unauthenticated session shape when revoked/suspended
        return {
          ...session,
          user: undefined as unknown as typeof session.user,
          expires: new Date(0).toISOString(),
        };
      }
      if (session.user && token) {
        session.user.id = token.id as string;
        session.user.role = (token.role as "USER" | "ADMIN") ?? "USER";
        session.user.status = (token.status as "ACTIVE" | "SUSPENDED") ?? "ACTIVE";
        session.user.tokenVersion =
          typeof token.tokenVersion === "number" ? token.tokenVersion : 0;
      }
      return session;
    },
  },
  providers: [],
};
