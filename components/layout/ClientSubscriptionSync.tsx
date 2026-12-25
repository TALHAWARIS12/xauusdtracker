"use client";

import { useEffect } from "react";
import {
  ClientSubscriptionState,
  hydrateClientSubscription,
} from "@/hooks/useClientSubscription";

interface ClientSubscriptionSyncProps {
  authenticated: boolean;
  userId?: string | null;
  email?: string | null;
  role?: "USER" | "ADMIN" | null;
  isSubscribed: boolean;
  isExpired: boolean;
  status?: string;
  planId?: string | null;
  previousPlanId?: string | null;
  planName?: string | null;
  currentPeriodEnd?: string | null;
  daysExpired?: number | null;
  daysRemaining?: number | null;
}

/**
 * Zero-request hydrator mounted by authenticated Server Components (/account, /checkout)
 * so the shared Header & client subscription store immediately reflect PostgreSQL truth.
 */
export function ClientSubscriptionSync(props: ClientSubscriptionSyncProps) {
  useEffect(() => {
    const payload: Partial<ClientSubscriptionState> = {
      authenticated: props.authenticated,
      userId: props.userId ?? null,
      email: props.email ?? null,
      role: props.role ?? null,
      isSubscribed: props.isSubscribed,
      isExpired: props.isExpired,
      status: props.status ?? (props.isSubscribed ? "ACTIVE" : "INACTIVE"),
      planId: props.planId ?? null,
      previousPlanId: props.previousPlanId ?? null,
      planName: props.planName ?? null,
      currentPeriodEnd: props.currentPeriodEnd ?? null,
      daysExpired: props.daysExpired ?? null,
      daysRemaining: props.daysRemaining ?? null,
    };
    hydrateClientSubscription(payload);
  }, [
    props.authenticated,
    props.userId,
    props.email,
    props.role,
    props.isSubscribed,
    props.isExpired,
    props.status,
    props.planId,
    props.previousPlanId,
    props.planName,
    props.currentPeriodEnd,
    props.daysExpired,
    props.daysRemaining,
  ]);

  return null;
}
