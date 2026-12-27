import { describe, it, expect } from "vitest";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { buildPublicMetadata, PUBLIC_ROUTE_SEO, SITE_NAME, SITE_URL } from "@/lib/seo";
import {
  buildGlobalGraphSchema,
  buildGuidePageSchema,
  buildGuidesIndexSchema,
  buildHomePageSchema,
  buildLegalPageSchema,
  buildPricingPageSchema,
  PRICING_FAQS,
  serializeJsonLd,
} from "@/lib/schema";
import { SEO_GUIDES } from "@/lib/guides";

describe("Technical SEO: robots.txt & sitemap.xml", () => {
  it("configures robots.txt for https://www.xauusdtracker.com with public allow and private disallow rules", () => {
    const config = robots();
    const rules = Array.isArray(config.rules) ? config.rules : [config.rules];
    const wildcard = rules.find((r) => r.userAgent === "*");

    expect(wildcard).toBeDefined();
    expect(wildcard?.allow).toBe("/");
    expect(wildcard?.disallow).toEqual(
      expect.arrayContaining([
        "/api/",
        "/admin/",
        "/dashboard/",
        "/account/",
        "/payment/",
        "/checkout/",
        "/login",
        "/register",
        "/forgot-password",
      ])
    );
    expect(config.sitemap).toBe("https://www.xauusdtracker.com/sitemap.xml");
    expect(config.host).toBe("https://www.xauusdtracker.com");
  });

  it("generates sitemap.xml containing only public indexable routes on https://www.xauusdtracker.com", () => {
    const entries = sitemap();
    const urls = entries.map((e) => e.url);

    expect(urls).toEqual([
      "https://www.xauusdtracker.com/",
      "https://www.xauusdtracker.com/pricing",
      "https://www.xauusdtracker.com/guides",
      "https://www.xauusdtracker.com/guides/xauusd-order-flow-and-order-book",
      "https://www.xauusdtracker.com/guides/xauusd-liquidity-zones-and-sessions",
      "https://www.xauusdtracker.com/guides/xauusd-position-size-and-risk-guide",
      "https://www.xauusdtracker.com/company",
      "https://www.xauusdtracker.com/terms",
      "https://www.xauusdtracker.com/privacy",
      "https://www.xauusdtracker.com/delete-account",
      "https://www.xauusdtracker.com/disclaimer",
    ]);

    for (const entry of entries) {
      expect(entry.lastModified).toBeInstanceOf(Date);
      expect(entry.changeFrequency).toBeDefined();
      expect(typeof entry.priority).toBe("number");
      expect(entry.priority).toBeGreaterThan(0);
      expect(entry.priority).toBeLessThanOrEqual(1);
    }
  });
});

describe("Technical SEO: Public Route Metadata Standards", () => {
  const routes = Object.entries(PUBLIC_ROUTE_SEO);

  it("ensures every public route has a unique 50-60 char rendered title and 140-160 char description", () => {
    const titles = new Set<string>();
    const descriptions = new Set<string>();

    for (const [key, cfg] of routes) {
      const renderedTitle =
        "absoluteTitle" in cfg ? cfg.absoluteTitle : `${cfg.title} | ${SITE_NAME}`;

      expect(renderedTitle.length, `${key} title "${renderedTitle}" length`).toBeGreaterThanOrEqual(50);
      expect(renderedTitle.length, `${key} title "${renderedTitle}" length`).toBeLessThanOrEqual(60);
      expect(cfg.description.length, `${key} description length`).toBeGreaterThanOrEqual(140);
      expect(cfg.description.length, `${key} description length`).toBeLessThanOrEqual(160);

      titles.add(renderedTitle);
      descriptions.add(cfg.description);
    }

    expect(titles.size).toBe(routes.length);
    expect(descriptions.size).toBe(routes.length);
  });

  it("generates self-referencing canonical URLs and complete Open Graph + Twitter card tags", () => {
    for (const [, cfg] of routes) {
      const meta = buildPublicMetadata(cfg);
      const expectedCanonical = cfg.path === "/" ? "/" : cfg.path;
      const expectedFullUrl = cfg.path === "/" ? `${SITE_URL}/` : `${SITE_URL}${cfg.path}`;

      expect(meta.alternates?.canonical).toBe(expectedCanonical);
      expect(meta.openGraph).toBeDefined();
      expect(meta.openGraph?.url).toBe(expectedFullUrl);
      expect(meta.openGraph?.title).toBeTruthy();
      expect(meta.openGraph?.description).toBe(cfg.description);
      expect(meta.openGraph?.images).toBeTruthy();

      expect(meta.twitter).toBeDefined();
      expect((meta.twitter as { card?: string })?.card).toBe("summary_large_image");
      expect(meta.twitter?.title).toBeTruthy();
      expect(meta.twitter?.description).toBe(cfg.description);
      expect(meta.twitter?.images).toBeTruthy();
    }
  });
});

describe("Structured Data (JSON-LD Schema) Validation", () => {
  const allDocs = [
    { name: "global", doc: buildGlobalGraphSchema() },
    { name: "home", doc: buildHomePageSchema() },
    { name: "pricing", doc: buildPricingPageSchema() },
    {
      name: "terms",
      doc: buildLegalPageSchema({
        name: "Terms of Service — XAUUSD Tracker",
        breadcrumbLabel: "Terms of Service",
        description: PUBLIC_ROUTE_SEO.terms.description,
        path: PUBLIC_ROUTE_SEO.terms.path,
      }),
    },
    {
      name: "privacy",
      doc: buildLegalPageSchema({
        name: "Privacy Policy — XAUUSD Tracker",
        breadcrumbLabel: "Privacy Policy",
        description: PUBLIC_ROUTE_SEO.privacy.description,
        path: PUBLIC_ROUTE_SEO.privacy.path,
      }),
    },
    {
      name: "disclaimer",
      doc: buildLegalPageSchema({
        name: "Risk Disclosure & Market Disclaimer — XAUUSD Tracker",
        breadcrumbLabel: "Risk Disclaimer",
        description: PUBLIC_ROUTE_SEO.disclaimer.description,
        path: PUBLIC_ROUTE_SEO.disclaimer.path,
      }),
    },
    {
      name: "company",
      doc: buildLegalPageSchema({
        name: "XAUUSDTRACKER LLC — Company Details & Legal Notice",
        breadcrumbLabel: "Company Details",
        description: PUBLIC_ROUTE_SEO.company.description,
        path: PUBLIC_ROUTE_SEO.company.path,
      }),
    },
  ];

  it("serializes every schema document to valid JSON with zero placeholders and valid production URLs", () => {
    const collectUrls = (val: unknown, out: string[]) => {
      if (typeof val === "string") {
        if (val.startsWith("http://") || val.startsWith("https://")) {
          out.push(val);
        }
        return;
      }
      if (Array.isArray(val)) {
        val.forEach((v) => collectUrls(v, out));
      } else if (val && typeof val === "object") {
        Object.values(val).forEach((v) => collectUrls(v, out));
      }
    };

    for (const { name, doc } of allDocs) {
      const serialized = serializeJsonLd(doc);
      expect(() => JSON.parse(serialized), `${name} JSON-LD parse`).not.toThrow();
      expect(serialized).not.toContain("<");
      expect(serialized).not.toMatch(/example\.com|placeholder|TBD|TODO|\[your|\[briefly|\[competitor/i);

      const parsed = JSON.parse(serialized);
      expect(parsed["@context"]).toBe("https://schema.org");

      const urls: string[] = [];
      collectUrls(parsed, urls);
      expect(urls.length).toBeGreaterThan(0);
      for (const u of urls) {
        expect(
          u.startsWith("https://www.xauusdtracker.com") || u.startsWith("https://schema.org"),
          `${name} unexpected URL: ${u}`
        ).toBe(true);
      }
    }
  });

  it("includes WebSite + Organization globally, SoftwareApplication on home, and Product + FAQPage on pricing", () => {
    const globalTypes = (buildGlobalGraphSchema()["@graph"] ?? []).map((n) => n["@type"]);
    expect(globalTypes).toEqual(expect.arrayContaining(["WebSite", "Organization"]));

    const homeTypes = (buildHomePageSchema()["@graph"] ?? []).flatMap((n) =>
      Array.isArray(n["@type"]) ? n["@type"] : [n["@type"]]
    );
    expect(homeTypes).toEqual(
      expect.arrayContaining(["SoftwareApplication", "WebApplication", "BreadcrumbList"])
    );

    const pricingGraph = buildPricingPageSchema()["@graph"] ?? [];
    const pricingTypes = pricingGraph.map((n) => n["@type"]);
    expect(pricingTypes).toEqual(expect.arrayContaining(["Product", "FAQPage", "BreadcrumbList"]));

    const faqNode = pricingGraph.find((n) => n["@type"] === "FAQPage");
    expect((faqNode?.mainEntity as unknown[])?.length).toBe(PRICING_FAQS.length);
  });

  it("escapes `<` characters safely in serializeJsonLd to prevent script breakout", () => {
    const safe = serializeJsonLd({
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: "</script><script>alert(1)</script>",
    });
    expect(safe).not.toContain("</script>");
    expect(JSON.parse(safe).name).toBe("</script><script>alert(1)</script>");
  });
});

describe("GEO & Featured Snippet Guide Pages", () => {
  it("gives every guide a 50-60 char rendered title, 140-160 char description, 5-7 FAQs, and 40-60 word direct answers", () => {
    expect(SEO_GUIDES.length).toBe(3);

    for (const guide of SEO_GUIDES) {
      const renderedTitle = `${guide.title} | ${SITE_NAME}`;
      expect(renderedTitle.length, `${guide.slug} title "${renderedTitle}"`).toBeGreaterThanOrEqual(50);
      expect(renderedTitle.length, `${guide.slug} title "${renderedTitle}"`).toBeLessThanOrEqual(60);
      expect(guide.description.length, `${guide.slug} description`).toBeGreaterThanOrEqual(140);
      expect(guide.description.length, `${guide.slug} description`).toBeLessThanOrEqual(160);
      expect(guide.faqs.length, `${guide.slug} FAQ count`).toBeGreaterThanOrEqual(5);
      expect(guide.faqs.length, `${guide.slug} FAQ count`).toBeLessThanOrEqual(7);

      for (const section of guide.sections) {
        const wordCount = section.directAnswer.trim().split(/\s+/).length;
        expect(wordCount, `${guide.slug}#${section.id} answer words (${wordCount})`).toBeGreaterThanOrEqual(40);
        expect(wordCount, `${guide.slug}#${section.id} answer words (${wordCount})`).toBeLessThanOrEqual(60);
      }
    }
  });

  it("produces valid Article + FAQPage + BreadcrumbList JSON-LD for every guide and CollectionPage for /guides", () => {
    const indexJson = serializeJsonLd(buildGuidesIndexSchema(SEO_GUIDES));
    const parsedIndex = JSON.parse(indexJson);
    const indexTypes = parsedIndex["@graph"].map((n: { "@type": string }) => n["@type"]);
    expect(indexTypes).toEqual(expect.arrayContaining(["CollectionPage", "BreadcrumbList"]));

    for (const guide of SEO_GUIDES) {
      const serialized = serializeJsonLd(buildGuidePageSchema(guide));
      expect(() => JSON.parse(serialized)).not.toThrow();
      const parsed = JSON.parse(serialized);
      const types = parsed["@graph"].map((n: { "@type": string }) => n["@type"]);
      expect(types).toEqual(expect.arrayContaining(["Article", "FAQPage", "BreadcrumbList"]));
    }
  });
});
