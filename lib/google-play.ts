import crypto from "crypto";

/**
 * Minimal Google Play Developer API client (no extra dependency).
 *
 * Required environment variables (server-side only, never expose to the client):
 *  - GOOGLE_PLAY_SERVICE_ACCOUNT_JSON : full JSON key of a Google Cloud service account
 *                                       that is invited in Play Console (Users and permissions)
 *  - GOOGLE_PLAY_PACKAGE_NAME         : optional, defaults to com.xautracker.xau_tracker
 */

export const GOOGLE_PLAY_PACKAGE_NAME =
  process.env.GOOGLE_PLAY_PACKAGE_NAME?.trim() || "com.xautracker.xau_tracker";

/** Subscription (product) ID created in Play Console. Base plans: "monthly" and "yearly". */
export const GOOGLE_PLAY_PRODUCT_ID = "xau_pro";

const SCOPE = "https://www.googleapis.com/auth/androidpublisher";
const API_BASE = "https://androidpublisher.googleapis.com/androidpublisher/v3";

export type GoogleSubscriptionState =
  | "SUBSCRIPTION_STATE_UNSPECIFIED"
  | "SUBSCRIPTION_STATE_PENDING"
  | "SUBSCRIPTION_STATE_ACTIVE"
  | "SUBSCRIPTION_STATE_PAUSED"
  | "SUBSCRIPTION_STATE_IN_GRACE_PERIOD"
  | "SUBSCRIPTION_STATE_ON_HOLD"
  | "SUBSCRIPTION_STATE_CANCELED"
  | "SUBSCRIPTION_STATE_EXPIRED"
  | "SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED";

export interface GoogleSubscriptionPurchaseV2 {
  subscriptionState: GoogleSubscriptionState;
  latestOrderId?: string;
  linkedPurchaseToken?: string;
  acknowledgementState?:
    | "ACKNOWLEDGEMENT_STATE_UNSPECIFIED"
    | "ACKNOWLEDGEMENT_STATE_PENDING"
    | "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED";
  externalAccountIdentifiers?: {
    obfuscatedExternalAccountId?: string;
    obfuscatedExternalProfileId?: string;
  };
  testPurchase?: Record<string, never>;
  lineItems?: Array<{
    productId?: string;
    expiryTime?: string;
    offerDetails?: { basePlanId?: string };
  }>;
}

export class GooglePlayConfigError extends Error {}

interface ServiceAccountKey {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

function loadServiceAccount(): ServiceAccountKey {
  const raw = process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) {
    throw new GooglePlayConfigError("GOOGLE_PLAY_SERVICE_ACCOUNT_JSON is not configured.");
  }
  try {
    const parsed = JSON.parse(raw) as ServiceAccountKey;
    if (!parsed.client_email || !parsed.private_key) {
      throw new Error("missing fields");
    }
    return parsed;
  } catch {
    throw new GooglePlayConfigError("GOOGLE_PLAY_SERVICE_ACCOUNT_JSON is not valid JSON.");
  }
}

function base64Url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

let cachedToken: { value: string; expiresAt: number } | null = null;

async function getAccessToken(): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) {
    return cachedToken.value;
  }
  const key = loadServiceAccount();
  const tokenUri = key.token_uri || "https://oauth2.googleapis.com/token";
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64Url(
    JSON.stringify({
      iss: key.client_email,
      scope: SCOPE,
      aud: tokenUri,
      iat: now,
      exp: now + 3600,
    })
  );
  const signature = crypto
    .createSign("RSA-SHA256")
    .update(`${header}.${claim}`)
    .sign(key.private_key);
  const assertion = `${header}.${claim}.${base64Url(signature)}`;

  const res = await fetch(tokenUri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  if (!res.ok) {
    throw new Error(`Google token request failed (${res.status}).`);
  }
  const json = (await res.json()) as { access_token: string; expires_in: number };
  cachedToken = {
    value: json.access_token,
    expiresAt: Date.now() + json.expires_in * 1000,
  };
  return json.access_token;
}

/** Fetches the latest state of a subscription purchase token from Google. */
export async function fetchSubscriptionPurchase(
  purchaseToken: string
): Promise<GoogleSubscriptionPurchaseV2> {
  const accessToken = await getAccessToken();
  const url = `${API_BASE}/applications/${encodeURIComponent(
    GOOGLE_PLAY_PACKAGE_NAME
  )}/purchases/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Google Play purchase lookup failed (${res.status}).`);
  }
  return (await res.json()) as GoogleSubscriptionPurchaseV2;
}

/** Google refunds the purchase automatically if it is not acknowledged within 3 days. */
export async function acknowledgeSubscription(
  productId: string,
  purchaseToken: string
): Promise<void> {
  const accessToken = await getAccessToken();
  const url = `${API_BASE}/applications/${encodeURIComponent(
    GOOGLE_PLAY_PACKAGE_NAME
  )}/purchases/subscriptions/${encodeURIComponent(
    productId
  )}/tokens/${encodeURIComponent(purchaseToken)}:acknowledge`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: "{}",
  });
  if (!res.ok) {
    throw new Error(`Google Play acknowledge failed (${res.status}).`);
  }
}

export interface GoogleEntitlement {
  hasAccess: boolean;
  planId: "monthly" | "yearly" | null;
  productId: string | null;
  expiresAt: Date | null;
  state: GoogleSubscriptionState;
}

/**
 * Turns Google's subscription resource into "does this user get Pro, until when".
 *  - ACTIVE and IN_GRACE_PERIOD keep access.
 *  - CANCELED keeps access until the already paid period ends.
 *  - ON_HOLD, PAUSED, EXPIRED and PENDING give no access.
 */
export function resolveEntitlement(
  purchase: GoogleSubscriptionPurchaseV2,
  now: Date = new Date()
): GoogleEntitlement {
  const item =
    purchase.lineItems?.find((l) => l.productId === GOOGLE_PLAY_PRODUCT_ID) ??
    purchase.lineItems?.[0];
  const expiresAt = item?.expiryTime ? new Date(item.expiryTime) : null;
  const basePlan = item?.offerDetails?.basePlanId;
  const planId = basePlan === "yearly" ? "yearly" : basePlan === "monthly" ? "monthly" : null;

  const state = purchase.subscriptionState;
  const stateAllowsAccess =
    state === "SUBSCRIPTION_STATE_ACTIVE" ||
    state === "SUBSCRIPTION_STATE_IN_GRACE_PERIOD" ||
    state === "SUBSCRIPTION_STATE_CANCELED";
  const notExpired = !!expiresAt && expiresAt.getTime() > now.getTime();

  return {
    hasAccess: stateAllowsAccess && notExpired && planId !== null,
    planId,
    productId: item?.productId ?? null,
    expiresAt,
    state,
  };
}
