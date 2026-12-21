import NextAuth from "next-auth";
import { authConfig } from "@/auth.config";
import { NextResponse } from "next/server";

const { auth } = NextAuth(authConfig);

const STATIC_ASSET_EXT_REGEX =
  /\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|css|js|map|woff2?|ttf|eot|txt|xml)$/i;

export default auth((req) => {
  const { pathname } = req.nextUrl;

  // Belt-and-suspenders guard: never execute auth middleware on static assets or Next internals
  if (
    pathname.startsWith("/_next/") ||
    pathname === "/favicon.ico" ||
    STATIC_ASSET_EXT_REGEX.test(pathname)
  ) {
    return NextResponse.next();
  }

  const sessionUser = req.auth?.user;
  const isLoggedIn = Boolean(sessionUser?.id);
  const userRole = sessionUser?.role;
  const userStatus = sessionUser?.status ?? "ACTIVE";

  // Protect /api/admin/* routes with strict JSON responses (never HTML redirect)
  // Note: Every /api/admin/* route handler ALSO independently enforces DB-backed RBAC via requireAdmin().
  if (pathname.startsWith("/api/admin")) {
    if (!isLoggedIn) {
      return NextResponse.json(
        {
          ok: false,
          error: "Unauthorized: Administrative authentication is required.",
          code: "UNAUTHENTICATED",
        },
        {
          status: 401,
          headers: { "Cache-Control": "no-store" },
        }
      );
    }

    if (userStatus !== "ACTIVE") {
      return NextResponse.json(
        {
          ok: false,
          error: "Forbidden: Account is suspended.",
          code: "ACCOUNT_SUSPENDED",
        },
        {
          status: 403,
          headers: { "Cache-Control": "no-store" },
        }
      );
    }

    if (userRole !== "ADMIN") {
      return NextResponse.json(
        {
          ok: false,
          error: "Forbidden: Administrative privileges required.",
          code: "FORBIDDEN",
        },
        {
          status: 403,
          headers: { "Cache-Control": "no-store" },
        }
      );
    }
  }

  // Protect /admin page routes: user must be authenticated, active, and have ADMIN role
  if (pathname.startsWith("/admin")) {
    if (!isLoggedIn) {
      const loginUrl = new URL("/login", req.url);
      loginUrl.searchParams.set("callbackUrl", pathname);
      return NextResponse.redirect(loginUrl);
    }
    if (userStatus !== "ACTIVE") {
      const loginUrl = new URL("/login", req.url);
      loginUrl.searchParams.set("error", "suspended");
      return NextResponse.redirect(loginUrl);
    }
    if (userRole !== "ADMIN") {
      return NextResponse.redirect(new URL("/dashboard", req.url));
    }
  }

  // Protect /account route: user must be authenticated and active
  if (pathname.startsWith("/account")) {
    if (!isLoggedIn) {
      const loginUrl = new URL("/login", req.url);
      loginUrl.searchParams.set("callbackUrl", pathname);
      return NextResponse.redirect(loginUrl);
    }
    if (userStatus !== "ACTIVE") {
      const loginUrl = new URL("/login", req.url);
      loginUrl.searchParams.set("error", "suspended");
      return NextResponse.redirect(loginUrl);
    }
  }

  return NextResponse.next();
});

export const config = {
  matcher: [
    "/admin",
    "/admin/((?!_next/static|_next/image|favicon\\.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|css|js|map|woff2?|ttf)$).*)",
    "/account",
    "/account/((?!_next/static|_next/image|favicon\\.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|css|js|map|woff2?|ttf)$).*)",
    "/api/admin/:path*",
  ],
};
