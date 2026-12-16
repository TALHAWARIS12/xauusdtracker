import type { Metadata } from "next";

export const SITE_URL = "https://www.xauusdtracker.com";
export const SITE_NAME = "XAUUSD Tracker";

export const DEFAULT_OG_IMAGE = {
  url: "/opengraph-image",
  width: 1200,
  height: 630,
  alt: "XAUUSD Tracker — Live Gold Spot Price, Order Flow & Trade Signals",
};

export const NOINDEX_ROBOTS: Metadata["robots"] = {
  index: false,
  follow: false,
  googleBot: {
    index: false,
    follow: false,
  },
};

export interface PublicPageSeoConfig {
  /** Page title segment (rendered as `<title> | XAUUSD Tracker`). Omit if using `absoluteTitle`. */
  title?: string;
  /** Full `<title>` string bypassing the layout template (e.g. for homepage). */
  absoluteTitle?: string;
  /** Meta description (target 140–160 characters). */
  description: string;
  /** Canonical path starting with `/` (e.g. `/` or `/pricing`). */
  path: string;
}

export function buildPublicMetadata({
  title,
  absoluteTitle,
  description,
  path,
}: PublicPageSeoConfig): Metadata {
  const normalizedPath = path === "/" ? "/" : `/${path.replace(/^\/+|\/+$/g, "")}`;
  const canonicalUrl = normalizedPath === "/" ? `${SITE_URL}/` : `${SITE_URL}${normalizedPath}`;
  const socialTitle = absoluteTitle ?? `${title} | ${SITE_NAME}`;

  return {
    title: absoluteTitle ? { absolute: absoluteTitle } : title,
    description,
    alternates: {
      canonical: normalizedPath,
    },
    openGraph: {
      type: "website",
      locale: "en_US",
      url: canonicalUrl,
      siteName: SITE_NAME,
      title: socialTitle,
      description,
      images: [DEFAULT_OG_IMAGE],
    },
    twitter: {
      card: "summary_large_image",
      title: socialTitle,
      description,
      images: [DEFAULT_OG_IMAGE.url],
    },
  };
}

/** Public route SEO registry so pages and automated SEO tests share one source of truth. */
export const PUBLIC_ROUTE_SEO = {
  home: {
    absoluteTitle: "XAUUSD Tracker | Live Gold Order Flow & Trade Signals",
    description:
      "Track XAU/USD live order flow, real-time gold spot price, buyer vs. seller ratio, L2 order book depth, and liquidity pools in one fast dashboard.",
    path: "/",
  },
  pricing: {
    title: "XAUUSD Analytics Pricing & Pro Plans",
    description:
      "Compare Free vs. Pro XAUUSD analytics subscriptions. Unlock live gold order book depth, liquidity pools, and trade signals via M-Pesa or crypto.",
    path: "/pricing",
  },
  terms: {
    title: "Terms of Service & Operator Agreement",
    description:
      "Read the XAUUSD Tracker Terms of Service covering platform licensing, subscription billing, cancellation terms, warranties, and liability limits.",
    path: "/terms",
  },
  privacy: {
    title: "Privacy Policy & User Data Protection",
    description:
      "Learn how XAUUSD Tracker protects your account data, bcrypt credentials, encrypted session cookies, and payment records with strict privacy care.",
    path: "/privacy",
  },
  disclaimer: {
    title: "Risk Disclosure & Market Disclaimer",
    description:
      "Review the XAUUSD Tracker risk disclosure covering modelled liquidity zones, market feed latency, non-advisory analytics, and gold trading risks.",
    path: "/disclaimer",
  },
  company: {
    title: "XAUUSDTRACKER LLC Company & Legal Info",
    description:
      "Official company details for XAUUSDTRACKER LLC, a New Mexico LLC in Albuquerque, NM 87110, operating the XAUUSD Tracker gold analytics platform.",
    path: "/company",
  },
  guides: {
    title: "XAU/USD Order Flow & Trading Guides",
    description:
      "Explore practical XAU/USD gold trading guides covering live order flow, L2 order book depth, liquidity zones, trading sessions, and lot sizing.",
    path: "/guides",
  },
} as const satisfies Record<string, PublicPageSeoConfig>;
