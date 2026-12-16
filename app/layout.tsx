import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { SupportWidget } from "@/components/support/SupportWidget";
import { VisitorTracker } from "@/components/analytics/VisitorTracker";
import { auth } from "@/auth";
import { getUserSubscription } from "@/lib/subscription";
import { DEFAULT_OG_IMAGE, PUBLIC_ROUTE_SEO, SITE_NAME, SITE_URL } from "@/lib/seo";
import { buildGlobalGraphSchema } from "@/lib/schema";
import { JsonLd } from "@/components/seo/JsonLd";

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  display: "swap",
  variable: "--font-inter",
});

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
  display: "swap",
  variable: "--font-plus-jakarta-sans",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
  variable: "--font-jetbrains-mono",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: PUBLIC_ROUTE_SEO.home.absoluteTitle,
    template: `%s | ${SITE_NAME}`,
  },
  description: PUBLIC_ROUTE_SEO.home.description,
  keywords: [
    "XAUUSD Tracker",
    "xauusdtracker.com",
    "XAUUSD live price",
    "gold price tracker",
    "XAUUSD signals",
    "gold order flow",
    "XAUUSD liquidation pools",
    "forex gold trading",
    "live gold chart",
  ],
  applicationName: SITE_NAME,
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  openGraph: {
    type: "website",
    locale: "en_US",
    url: `${SITE_URL}/`,
    siteName: SITE_NAME,
    title: PUBLIC_ROUTE_SEO.home.absoluteTitle,
    description: PUBLIC_ROUTE_SEO.home.description,
    images: [DEFAULT_OG_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: PUBLIC_ROUTE_SEO.home.absoluteTitle,
    description: PUBLIC_ROUTE_SEO.home.description,
    images: [DEFAULT_OG_IMAGE.url],
  },
};

export const viewport: Viewport = {
  themeColor: "#06080F",
};

const globalSchema = buildGlobalGraphSchema();

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  let session = null;
  try {
    session = await auth();
  } catch {}

  const subInfo = await getUserSubscription(session?.user?.id);

  return (
    <html
      lang="en"
      className={`dark ${inter.variable} ${plusJakartaSans.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        <JsonLd id="schema-global" data={globalSchema} />
      </head>
      <body className="flex min-h-screen flex-col">
        <Header
          session={session}
          isPro={subInfo.isSubscribed}
          isExpired={subInfo.isExpired}
          renewPlanId={subInfo.previousPlanId}
        />
        <main className="flex flex-1 flex-col">{children}</main>
        <Footer />
        <SupportWidget />
        <VisitorTracker />
      </body>
    </html>
  );
}
