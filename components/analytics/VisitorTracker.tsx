"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

const SESSION_TRACKED_KEY = "xauusd_tracked_paths_v1";
const BOT_UA_REGEX = /bot|crawler|spider|crawling|headless|lighthouse|pingdom|uptimerobot/i;

function isLikelyAutomatedBot(): boolean {
  if (typeof navigator === "undefined") return true;
  if (navigator.webdriver) return true;
  if (BOT_UA_REGEX.test(navigator.userAgent || "")) return true;
  return false;
}

function hasTrackedInSession(pathname: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = window.sessionStorage.getItem(SESSION_TRACKED_KEY);
    if (!raw) return false;
    const list: string[] = JSON.parse(raw);
    return Array.isArray(list) && list.includes(pathname);
  } catch {
    return false;
  }
}

function markTrackedInSession(pathname: string) {
  if (typeof window === "undefined") return;
  try {
    const raw = window.sessionStorage.getItem(SESSION_TRACKED_KEY);
    const list: string[] = raw ? JSON.parse(raw) : [];
    const next = Array.isArray(list) ? [...list.slice(-19), pathname] : [pathname];
    window.sessionStorage.setItem(SESSION_TRACKED_KEY, JSON.stringify(next));
  } catch {}
}

export function VisitorTracker() {
  const pathname = usePathname();
  const lastTrackedPath = useRef<string | null>(null);

  useEffect(() => {
    if (lastTrackedPath.current === pathname) return;
    lastTrackedPath.current = pathname;

    // Do not log static asset requests, api routes, admin routes, hidden tabs, or bots
    if (
      !pathname ||
      pathname.startsWith("/api") ||
      pathname.startsWith("/_next") ||
      pathname.startsWith("/admin") ||
      isLikelyAutomatedBot()
    ) {
      return;
    }

    if (typeof document !== "undefined" && document.visibilityState !== "visible") {
      return;
    }

    // Deduplicate per path per browser session so back/forward navigations don't spam serverless writes
    if (hasTrackedInSession(pathname)) {
      return;
    }
    markTrackedInSession(pathname);

    try {
      const payload = JSON.stringify({
        path: pathname,
        referrer: typeof document !== "undefined" ? document.referrer : null,
      });

      if (typeof navigator !== "undefined" && navigator.sendBeacon) {
        navigator.sendBeacon("/api/analytics/visit", new Blob([payload], { type: "application/json" }));
      } else {
        fetch("/api/analytics/visit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: payload,
          keepalive: true,
        }).catch(() => null);
      }
    } catch {}
  }, [pathname]);

  return null;
}
