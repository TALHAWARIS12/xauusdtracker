"use client";

import { useMarketData } from "@/hooks/useMarketData";
import { useClientSubscription } from "@/hooks/useClientSubscription";
import { GoldSpotCard } from "@/components/market/GoldSpotCard";

interface HomeSpotWidgetProps {
  isPro?: boolean;
}

export function HomeSpotWidget({ isPro }: HomeSpotWidgetProps) {
  const market = useMarketData();
  const { isSubscribed } = useClientSubscription();
  return <GoldSpotCard market={market} isPro={isPro ?? isSubscribed} />;
}
