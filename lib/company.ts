/**
 * Official corporate & legal entity information for XAUUSD Tracker.
 * Single source of truth used across Footer, Legal pages, Checkout,
 * Payment Receipts, Support Desk, and Organization JSON-LD schema.
 */
export const COMPANY_INFO = {
  brandName: "XAUUSD Tracker",
  legalName: "XAUUSDTRACKER LLC",
  entityType: "Limited Liability Company (LLC)",
  jurisdiction: "State of New Mexico, United States",
  address: {
    street: "1209 Mountain Road Pl NE, Ste R",
    city: "Albuquerque",
    state: "NM",
    postalCode: "87110",
    country: "United States",
    countryCode: "US",
    full: "1209 Mountain Road Pl NE, Ste R, Albuquerque, NM 87110, United States",
    short: "1209 Mountain Road Pl NE, Ste R, Albuquerque, NM 87110, USA",
  },
  supportEmail: "Support@xauusdtracker.com",
  websiteUrl: "https://www.xauusdtracker.com",
  websiteHost: "www.xauusdtracker.com",
} as const;
