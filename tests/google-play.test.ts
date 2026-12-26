import { describe, it, expect } from "vitest";
import { resolveEntitlement, type GoogleSubscriptionPurchaseV2 } from "@/lib/google-play";

const NOW = new Date("2026-12-26T00:00:00.000Z");
const future = "2027-01-26T00:00:00.000Z";
const past = "2026-12-01T00:00:00.000Z";

function purchase(
  state: GoogleSubscriptionPurchaseV2["subscriptionState"],
  expiryTime: string,
  basePlanId = "monthly",
  productId = "xau_pro"
): GoogleSubscriptionPurchaseV2 {
  return {
    subscriptionState: state,
    lineItems: [{ productId, expiryTime, offerDetails: { basePlanId } }],
  };
}

describe("resolveEntitlement", () => {
  it("grants access for an active monthly plan", () => {
    const e = resolveEntitlement(purchase("SUBSCRIPTION_STATE_ACTIVE", future), NOW);
    expect(e.hasAccess).toBe(true);
    expect(e.planId).toBe("monthly");
  });

  it("grants access for yearly and during grace period", () => {
    expect(resolveEntitlement(purchase("SUBSCRIPTION_STATE_ACTIVE", future, "yearly"), NOW).planId).toBe("yearly");
    expect(resolveEntitlement(purchase("SUBSCRIPTION_STATE_IN_GRACE_PERIOD", future), NOW).hasAccess).toBe(true);
  });

  it("keeps access after cancel until the paid period ends", () => {
    expect(resolveEntitlement(purchase("SUBSCRIPTION_STATE_CANCELED", future), NOW).hasAccess).toBe(true);
    expect(resolveEntitlement(purchase("SUBSCRIPTION_STATE_CANCELED", past), NOW).hasAccess).toBe(false);
  });

  it("gives no access on hold, paused, expired or pending", () => {
    for (const s of [
      "SUBSCRIPTION_STATE_ON_HOLD",
      "SUBSCRIPTION_STATE_PAUSED",
      "SUBSCRIPTION_STATE_EXPIRED",
      "SUBSCRIPTION_STATE_PENDING",
    ] as const) {
      expect(resolveEntitlement(purchase(s, future), NOW).hasAccess).toBe(false);
    }
  });

  it("gives no access when the period already ended or the plan is unknown", () => {
    expect(resolveEntitlement(purchase("SUBSCRIPTION_STATE_ACTIVE", past), NOW).hasAccess).toBe(false);
    expect(resolveEntitlement(purchase("SUBSCRIPTION_STATE_ACTIVE", future, "weekly"), NOW).hasAccess).toBe(false);
  });
});
