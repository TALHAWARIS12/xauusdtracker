import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { COPYTRADE_BROKER_URL, COPYTRADE_CTA_LABEL } from "@/lib/broker";

const ROOT = process.cwd();

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf-8");
}

describe("Copytrade with Tracker — Official Partner Broker Integration", () => {
  it("exports the exact UEXO broker registration URL with cmp and refid parameters", () => {
    expect(COPYTRADE_BROKER_URL).toBe(
      "https://client.uexo.com/en/register?cmp=1j7d2z4q&refid=1378"
    );

    const parsed = new URL(COPYTRADE_BROKER_URL);
    expect(parsed.protocol).toBe("https:");
    expect(parsed.hostname).toBe("client.uexo.com");
    expect(parsed.pathname).toBe("/en/register");
    expect(parsed.searchParams.get("cmp")).toBe("1j7d2z4q");
    expect(parsed.searchParams.get("refid")).toBe("1378");
  });

  it("exports the exact Copytrade with Tracker CTA label", () => {
    expect(COPYTRADE_CTA_LABEL).toBe("Copytrade with Tracker");
  });

  it("renders a bright yellow external button in CopytradeButton component", () => {
    const src = readProjectFile("components/broker/CopytradeButton.tsx");
    expect(src).toContain("COPYTRADE_BROKER_URL");
    expect(src).toContain("COPYTRADE_CTA_LABEL");
    expect(src).toContain("bg-yellow-400");
    expect(src).toContain('target="_blank"');
    expect(src).toContain('rel="noopener noreferrer"');
  });

  it("shows the Copytrade button on account creation (/register) without auto-redirecting it away", () => {
    const src = readProjectFile("app/(auth)/register/page.tsx");
    expect(src).toContain("CopytradeButton");
    expect(src).toContain("register-success-copytrade-btn");
    expect(src).toContain("register-page-copytrade-btn");
    // Ensure registration success does not immediately redirect away before user can click
    expect(src).not.toContain('router.push("/login?enrolled=true")');
  });

  it("retains the Copytrade button in the enrolled notice on /login", () => {
    const src = readProjectFile("app/(auth)/login/page.tsx");
    expect(src).toContain("CopytradeButton");
    expect(src).toContain("login-enrolled-copytrade-btn");
  });

  it("displays CopytradeBanner unconditionally on /dashboard for paid Pro and free users alike", () => {
    const src = readProjectFile("components/dashboard/DashboardClient.tsx");
    expect(src).toContain("CopytradeBanner");
    expect(src).toContain('id="dashboard-copytrade-banner"');
    expect(src).toContain('buttonId="dashboard-copytrade-btn"');

    // Verify it is NOT gated behind `!isSubscribed`
    const bannerIdx = src.indexOf("<CopytradeBanner");
    expect(bannerIdx).toBeGreaterThan(-1);
    const precedingSnippet = src.slice(Math.max(0, bannerIdx - 120), bannerIdx);
    expect(precedingSnippet).not.toContain("!isSubscribed");
    expect(precedingSnippet).not.toContain("isSubscribed ?");
  });

  it("includes Copytrade CTA on PaymentSuccessModal and Account Overview page", () => {
    const modalSrc = readProjectFile("components/dashboard/PaymentSuccessModal.tsx");
    expect(modalSrc).toContain("CopytradeButton");
    expect(modalSrc).toContain("payment-success-copytrade-btn");

    const accountSrc = readProjectFile("app/account/page.tsx");
    expect(accountSrc).toContain("CopytradeBanner");
    expect(accountSrc).toContain("account-copytrade-btn");
  });
});
