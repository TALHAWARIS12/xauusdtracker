import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf-8");
}

describe("US Banking Compliance — Copytrading Link Removal", () => {
  const SURFACES = [
    "app/(auth)/register/page.tsx",
    "app/(auth)/login/page.tsx",
    "app/account/page.tsx",
    "components/dashboard/DashboardClient.tsx",
    "components/dashboard/PaymentSuccessModal.tsx",
  ];

  it("removes external copytrading broker files so no broker affiliate URL is bundled", () => {
    expect(fs.existsSync(path.join(ROOT, "lib/broker.ts"))).toBe(false);
    expect(fs.existsSync(path.join(ROOT, "components/broker/CopytradeButton.tsx"))).toBe(false);
  });

  it("ensures no copytrading links, CTAs, or partner broker banners appear on auth, account, or dashboard surfaces", () => {
    for (const relPath of SURFACES) {
      const src = readProjectFile(relPath);
      expect(src, `${relPath} must not reference client.uexo.com`).not.toContain("uexo.com");
      expect(src, `${relPath} must not import CopytradeButton`).not.toContain("CopytradeButton");
      expect(src, `${relPath} must not import CopytradeBanner`).not.toContain("CopytradeBanner");
      expect(src, `${relPath} must not display Copytrade with Tracker`).not.toContain("Copytrade with Tracker");
      expect(src, `${relPath} must not display Official Partner Broker`).not.toContain("Official Partner Broker");
    }
  });
});
