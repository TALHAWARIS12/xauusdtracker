import { PRICING_PLANS } from "@/lib/plan-config";
import { PUBLIC_ROUTE_SEO, SITE_NAME, SITE_URL } from "@/lib/seo";
import { COMPANY_INFO } from "@/lib/company";
import type { SeoGuide } from "@/lib/guides";

/* ----------------------------- Base Types ------------------------------ */

export interface JsonLdNode {
  "@type": string | readonly string[];
  "@id"?: string;
  [key: string]: unknown;
}

export interface JsonLdDocument {
  "@context": "https://schema.org";
  "@type"?: string | readonly string[];
  "@graph"?: readonly JsonLdNode[];
  [key: string]: unknown;
}

export interface BreadcrumbItem {
  name: string;
  path: string;
}

export interface FaqEntry {
  question: string;
  answer: string;
}

/**
 * Safely serialize JSON-LD for inline `<script type="application/ld+json">`.
 * Escapes `<` so embedded content can never prematurely close the script tag
 * while remaining 100% valid JSON per RFC 8259.
 */
export function serializeJsonLd(data: JsonLdDocument): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

function toAbsoluteUrl(path: string): string {
  if (path === "/") return `${SITE_URL}/`;
  return `${SITE_URL}/${path.replace(/^\/+|\/+$/g, "")}`;
}

/* -------------------------- Shared Schema Data -------------------------- */

export const PRICING_FAQS: readonly FaqEntry[] = [
  {
    question: "How does M-Pesa Paybill & Crypto checkout work?",
    answer:
      "When you click Subscribe, you can choose between M-Pesa Paybill (Paybill 985050, Account 0900644301 — send your payment proof to Support@xauusdtracker.com for manual Pro activation) or Cryptocurrency (USDT, Bitcoin, Ethereum, and 200+ coins via NOWPayments for automatic activation).",
  },
  {
    question: "What is the difference between Free and Pro access?",
    answer:
      "The free view displays aggregated estimates and delayed sentiment with order flow depth blurred. Subscribing to Pro unlocks unthrottled zero-delay tick data, live order book clusters, dynamic Fibonacci targets, and automated trade signals.",
  },
  {
    question: "Can I cancel my subscription at any time?",
    answer:
      "Yes. You can manage or cancel your subscription at any time from your Account settings. Access remains active through the end of your prepaid period.",
  },
] as const;

/* ---------------------------- Schema Builders --------------------------- */

/**
 * Global WebSite + Organization schema injected once in RootLayout.
 */
export function buildGlobalGraphSchema(): JsonLdDocument {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": `${SITE_URL}/#website`,
        name: SITE_NAME,
        alternateName: ["XAUUSDTracker", "XAU/USD Gold Tracker"],
        url: `${SITE_URL}/`,
        description: PUBLIC_ROUTE_SEO.home.description,
        inLanguage: "en-US",
        publisher: {
          "@id": `${SITE_URL}/#organization`,
        },
      },
      {
        "@type": "Organization",
        "@id": `${SITE_URL}/#organization`,
        name: SITE_NAME,
        legalName: COMPANY_INFO.legalName,
        url: `${SITE_URL}/`,
        logo: {
          "@type": "ImageObject",
          url: `${SITE_URL}/opengraph-image`,
          width: 1200,
          height: 630,
        },
        email: COMPANY_INFO.supportEmail,
        address: {
          "@type": "PostalAddress",
          streetAddress: COMPANY_INFO.address.street,
          addressLocality: COMPANY_INFO.address.city,
          addressRegion: COMPANY_INFO.address.state,
          postalCode: COMPANY_INFO.address.postalCode,
          addressCountry: COMPANY_INFO.address.countryCode,
        },
        contactPoint: [
          {
            "@type": "ContactPoint",
            contactType: "customer support",
            email: COMPANY_INFO.supportEmail,
            availableLanguage: ["English"],
          },
        ],
      },
    ],
  };
}

export function buildBreadcrumbNode(items: readonly BreadcrumbItem[]): JsonLdNode {
  return {
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: item.name,
      item: toAbsoluteUrl(item.path),
    })),
  };
}

function buildPlanOffers(): readonly JsonLdNode[] {
  return PRICING_PLANS.map((plan) => ({
    "@type": "Offer",
    name: `${SITE_NAME} ${plan.name}`,
    description: plan.description,
    price: plan.priceUsd.toFixed(2),
    priceCurrency: "USD",
    availability: "https://schema.org/InStock",
    url: `${SITE_URL}/pricing`,
    seller: {
      "@id": `${SITE_URL}/#organization`,
    },
    priceSpecification: {
      "@type": "UnitPriceSpecification",
      price: plan.priceUsd.toFixed(2),
      priceCurrency: "USD",
      unitText: plan.interval.toUpperCase(),
    },
  }));
}

/**
 * Homepage JSON-LD: SoftwareApplication + WebApplication + BreadcrumbList.
 */
export function buildHomePageSchema(): JsonLdDocument {
  const prices = PRICING_PLANS.map((p) => p.priceUsd);
  const highPrice = Math.max(...prices);

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": ["SoftwareApplication", "WebApplication"],
        "@id": `${SITE_URL}/#application`,
        name: SITE_NAME,
        url: `${SITE_URL}/`,
        applicationCategory: "FinanceApplication",
        operatingSystem: "Any (Web Browser)",
        browserRequirements: "Requires JavaScript and a modern web browser.",
        description: PUBLIC_ROUTE_SEO.home.description,
        image: `${SITE_URL}/opengraph-image`,
        publisher: {
          "@id": `${SITE_URL}/#organization`,
        },
        featureList: [
          "Live XAU/USD gold spot and futures price telemetry",
          "Real-time buyer vs. seller order flow ratio and volume delta",
          "100ms L2 order book depth stream",
          "Algorithmic liquidity pools and Fibonacci 0.618 target zones",
          "Rule-based EMA(20/50) and RSI confluence trade signals",
          "Multi-session volatility regime matrix (Asian, London, New York)",
          "Interactive XAU/USD risk-reward and lot sizing calculator",
        ],
        offers: {
          "@type": "AggregateOffer",
          lowPrice: "0.00",
          highPrice: highPrice.toFixed(2),
          priceCurrency: "USD",
          offerCount: PRICING_PLANS.length + 1,
          offers: [
            {
              "@type": "Offer",
              name: `${SITE_NAME} Free Preview`,
              price: "0.00",
              priceCurrency: "USD",
              availability: "https://schema.org/InStock",
              url: `${SITE_URL}/`,
            },
            ...buildPlanOffers(),
          ],
        },
      },
      buildBreadcrumbNode([{ name: "Home", path: "/" }]),
    ],
  };
}

/**
 * Pricing page JSON-LD: Product (with Monthly & Yearly Offers) + FAQPage + BreadcrumbList.
 */
export function buildPricingPageSchema(): JsonLdDocument {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Product",
        "@id": `${SITE_URL}/pricing#product`,
        name: `${SITE_NAME} Pro Subscription`,
        description: PUBLIC_ROUTE_SEO.pricing.description,
        image: `${SITE_URL}/opengraph-image`,
        brand: {
          "@type": "Brand",
          name: SITE_NAME,
        },
        offers: buildPlanOffers(),
      },
      {
        "@type": "FAQPage",
        "@id": `${SITE_URL}/pricing#faq`,
        mainEntity: PRICING_FAQS.map((faq) => ({
          "@type": "Question",
          name: faq.question,
          acceptedAnswer: {
            "@type": "Answer",
            text: faq.answer,
          },
        })),
      },
      buildBreadcrumbNode([
        { name: "Home", path: "/" },
        { name: "Pricing", path: "/pricing" },
      ]),
    ],
  };
}

/**
 * Legal / informational page JSON-LD: WebPage + BreadcrumbList.
 */
export function buildLegalPageSchema(opts: {
  name: string;
  breadcrumbLabel: string;
  description: string;
  path: string;
}): JsonLdDocument {
  const url = toAbsoluteUrl(opts.path);

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        "@id": `${url}#webpage`,
        url,
        name: opts.name,
        description: opts.description,
        inLanguage: "en-US",
        isPartOf: {
          "@id": `${SITE_URL}/#website`,
        },
        publisher: {
          "@id": `${SITE_URL}/#organization`,
        },
      },
      buildBreadcrumbNode([
        { name: "Home", path: "/" },
        { name: opts.breadcrumbLabel, path: opts.path },
      ]),
    ],
  };
}

/**
 * Guides hub page JSON-LD: CollectionPage + BreadcrumbList.
 */
export function buildGuidesIndexSchema(guides: readonly SeoGuide[]): JsonLdDocument {
  const url = toAbsoluteUrl("/guides");

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        "@id": `${url}#collection`,
        url,
        name: "XAU/USD Order Flow & Gold Trading Guides",
        description: PUBLIC_ROUTE_SEO.guides.description,
        inLanguage: "en-US",
        isPartOf: { "@id": `${SITE_URL}/#website` },
        mainEntity: {
          "@type": "ItemList",
          itemListElement: guides.map((g, idx) => ({
            "@type": "ListItem",
            position: idx + 1,
            name: g.h1,
            url: toAbsoluteUrl(g.path),
          })),
        },
      },
      buildBreadcrumbNode([
        { name: "Home", path: "/" },
        { name: "Guides", path: "/guides" },
      ]),
    ],
  };
}

/**
 * Individual SEO/GEO guide page JSON-LD: Article + FAQPage + BreadcrumbList.
 */
export function buildGuidePageSchema(guide: SeoGuide): JsonLdDocument {
  const url = toAbsoluteUrl(guide.path);

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Article",
        "@id": `${url}#article`,
        headline: guide.h1,
        description: guide.description,
        url,
        mainEntityOfPage: {
          "@type": "WebPage",
          "@id": url,
        },
        image: `${SITE_URL}/opengraph-image`,
        datePublished: `${guide.publishedAt}T00:00:00.000Z`,
        dateModified: `${guide.updatedAt}T00:00:00.000Z`,
        inLanguage: "en-US",
        keywords: [guide.primaryKeyword, ...guide.secondaryKeywords].join(", "),
        author: {
          "@id": `${SITE_URL}/#organization`,
        },
        publisher: {
          "@id": `${SITE_URL}/#organization`,
        },
      },
      {
        "@type": "FAQPage",
        "@id": `${url}#faq`,
        mainEntity: guide.faqs.map((faq) => ({
          "@type": "Question",
          name: faq.question,
          acceptedAnswer: {
            "@type": "Answer",
            text: faq.answer,
          },
        })),
      },
      buildBreadcrumbNode([
        { name: "Home", path: "/" },
        { name: "Guides", path: "/guides" },
        { name: guide.title, path: guide.path },
      ]),
    ],
  };
}
