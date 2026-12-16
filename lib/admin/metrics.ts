import { prisma } from "@/lib/prisma";
import { computeCountryBreakdown } from "@/lib/analytics/geo-intelligence";

export function normalizePlanToMonthlyUsd(
  priceUsd: number,
  billingInterval?: string | null
): number {
  if (!Number.isFinite(priceUsd) || priceUsd <= 0) return 0;
  switch ((billingInterval || "month").toLowerCase()) {
    case "year":
      return priceUsd / 12;
    case "week":
      return (priceUsd * 52) / 12;
    case "day":
      return priceUsd * 30;
    case "month":
    default:
      return priceUsd;
  }
}

export async function getAdminOverviewMetrics() {
  const now = new Date();
  const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  const [
    totalUsers,
    activeUsers,
    suspendedUsers,
    adminUsers,
    usersToday,
    usersThisWeek,
    usersThisMonth,
    activeUnexpiredSubs,
    activeExpiredCount,
    inactiveSubsCount,
    canceledSubsCount,
    totalCompletedRealRev,
    revLast30d,
    revToday,
    sandboxCompletedRev,
    pendingPaymentsAgg,
    pendingPaybillCount,
    failedPaymentsCount,
    refundedPaymentsAgg,
    totalVisits,
    visitsToday,
    uniqueTotalRows,
    uniqueTodayRows,
    onboardingCompleted,
    onboardingDismissed,
    referralGroups,
  ] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: { status: "ACTIVE" } }),
    prisma.user.count({ where: { status: "SUSPENDED" } }),
    prisma.user.count({ where: { role: "ADMIN" } }),
    prisma.user.count({ where: { createdAt: { gte: oneDayAgo } } }),
    prisma.user.count({ where: { createdAt: { gte: sevenDaysAgo } } }),
    prisma.user.count({ where: { createdAt: { gte: thirtyDaysAgo } } }),
    // Fetch only truly ACTIVE & unexpired subscriptions for exact breakdown and plan-normalized MRR
    prisma.subscription.findMany({
      where: {
        status: "ACTIVE",
        user: { status: "ACTIVE" },
        OR: [{ currentPeriodEnd: null }, { currentPeriodEnd: { gt: now } }],
      },
      select: {
        id: true,
        source: true,
        planId: true,
        plan: {
          select: {
            id: true,
            name: true,
            priceUsd: true,
            billingInterval: true,
          },
        },
      },
    }),
    // Subscriptions marked ACTIVE in DB whose currentPeriodEnd has already passed
    prisma.subscription.count({
      where: {
        status: "ACTIVE",
        currentPeriodEnd: { lte: now },
      },
    }),
    prisma.subscription.count({ where: { status: "INACTIVE" } }),
    prisma.subscription.count({ where: { status: "CANCELED" } }),
    // Real completed revenue (explicitly excluding STRIPE_SANDBOX test records per Spec §4.7)
    prisma.payment.aggregate({
      where: { status: "COMPLETED", provider: { not: "STRIPE_SANDBOX" } },
      _sum: { amount: true },
      _count: { id: true },
    }),
    prisma.payment.aggregate({
      where: {
        status: "COMPLETED",
        provider: { not: "STRIPE_SANDBOX" },
        createdAt: { gte: thirtyDaysAgo },
      },
      _sum: { amount: true },
      _count: { id: true },
    }),
    prisma.payment.aggregate({
      where: {
        status: "COMPLETED",
        provider: { not: "STRIPE_SANDBOX" },
        createdAt: { gte: oneDayAgo },
      },
      _sum: { amount: true },
      _count: { id: true },
    }),
    prisma.payment.aggregate({
      where: { status: "COMPLETED", provider: "STRIPE_SANDBOX" },
      _sum: { amount: true },
      _count: { id: true },
    }),
    prisma.payment.aggregate({
      where: { status: "PENDING" },
      _sum: { amount: true },
      _count: { id: true },
    }),
    prisma.payment.count({
      where: { status: "PENDING", provider: { in: ["PAYBILL", "MANUAL"] } },
    }),
    prisma.payment.count({ where: { status: "FAILED" } }),
    prisma.payment.aggregate({
      where: { status: "REFUNDED" },
      _sum: { amount: true },
      _count: { id: true },
    }),
    prisma.siteVisit.count({ where: { path: { not: "/__account_geo__" } } }),
    prisma.siteVisit.count({
      where: { createdAt: { gte: oneDayAgo }, path: { not: "/__account_geo__" } },
    }),
    // Fast indexed COUNT(DISTINCT "ipHash") instead of transferring 331k rows to Node
    prisma.$queryRaw<Array<{ count: bigint }>>`
      SELECT COUNT(DISTINCT "ipHash") AS count
      FROM "SiteVisit"
      WHERE "path" <> '/__account_geo__' AND "ipHash" IS NOT NULL
    `,
    prisma.$queryRaw<Array<{ count: bigint }>>`
      SELECT COUNT(DISTINCT "ipHash") AS count
      FROM "SiteVisit"
      WHERE "path" <> '/__account_geo__'
        AND "ipHash" IS NOT NULL
        AND "createdAt" >= ${oneDayAgo}
    `,
    prisma.userOnboarding.count({ where: { status: "COMPLETED" } }),
    prisma.userOnboarding.count({ where: { status: "DISMISSED" } }),
    prisma.referralEarning.groupBy({
      by: ["status"],
      _sum: { commissionUsd: true },
      _count: { id: true },
    }),
  ]);

  let paidActiveCount = 0;
  let manualVipActiveCount = 0;
  let referralActiveCount = 0;
  let normalizedMrrUsd = 0;
  const activeByPlan: Record<string, { planName: string; count: number }> = {};

  for (const sub of activeUnexpiredSubs) {
    const planKey = sub.plan?.id ?? sub.planId ?? "unassigned";
    const planName = sub.plan?.name ?? (sub.planId ? sub.planId : "Unassigned Plan");
    if (!activeByPlan[planKey]) {
      activeByPlan[planKey] = { planName, count: 0 };
    }
    activeByPlan[planKey].count += 1;

    if (sub.source === "MANUAL_OVERRIDE") {
      manualVipActiveCount += 1;
    } else if (sub.source === "REFERRAL") {
      referralActiveCount += 1;
    } else {
      paidActiveCount += 1;
      // Use real plan price/interval from DB; fallback to $48/mo only when plan relation is null
      const priceUsd = sub.plan?.priceUsd ?? 48;
      const interval = sub.plan?.billingInterval ?? "month";
      normalizedMrrUsd += normalizePlanToMonthlyUsd(priceUsd, interval);
    }
  }

  const uniqueVisitorsTotal = Number(uniqueTotalRows[0]?.count ?? 0);
  const uniqueVisitorsToday = Number(uniqueTodayRows[0]?.count ?? 0);
  const conversionRatePercent =
    uniqueVisitorsTotal > 0
      ? Number(((totalUsers / uniqueVisitorsTotal) * 100).toFixed(2))
      : 0;

  let referralOwedUsd = 0;
  let referralPaidOutUsd = 0;
  let totalReferralRecords = 0;
  for (const grp of referralGroups) {
    totalReferralRecords += grp._count.id;
    if (grp.status === "GRANTED") {
      referralOwedUsd += grp._sum.commissionUsd ?? 0;
    } else if (grp.status === "PAID_OUT") {
      referralPaidOutUsd += grp._sum.commissionUsd ?? 0;
    }
  }

  return {
    generatedAt: now.toISOString(),
    users: {
      total: totalUsers,
      active: activeUsers,
      suspended: suspendedUsers,
      admins: adminUsers,
      newLast24h: usersToday,
      newLast7d: usersThisWeek,
      newLast30d: usersThisMonth,
    },
    subscriptions: {
      activeTotal: activeUnexpiredSubs.length,
      paidActive: paidActiveCount,
      manualVipActive: manualVipActiveCount,
      referralActive: referralActiveCount,
      expiredOverdue: activeExpiredCount,
      inactive: inactiveSubsCount,
      canceled: canceledSubsCount,
      byPlan: Object.entries(activeByPlan).map(([planId, info]) => ({
        planId,
        planName: info.planName,
        activeCount: info.count,
      })),
    },
    revenue: {
      estimatedMrrUsd: Number(normalizedMrrUsd.toFixed(2)),
      totalCompletedUsd: Number((totalCompletedRealRev._sum.amount ?? 0).toFixed(2)),
      totalCompletedCount: totalCompletedRealRev._count.id,
      last30dUsd: Number((revLast30d._sum.amount ?? 0).toFixed(2)),
      last30dCount: revLast30d._count.id,
      last24hUsd: Number((revToday._sum.amount ?? 0).toFixed(2)),
      last24hCount: revToday._count.id,
      pendingUsd: Number((pendingPaymentsAgg._sum.amount ?? 0).toFixed(2)),
      pendingCount: pendingPaymentsAgg._count.id,
      pendingManualPaybillCount: pendingPaybillCount,
      failedCount: failedPaymentsCount,
      refundedUsd: Number((refundedPaymentsAgg._sum.amount ?? 0).toFixed(2)),
      refundedCount: refundedPaymentsAgg._count.id,
      sandboxExcludedCount: sandboxCompletedRev._count.id,
      sandboxExcludedUsd: Number((sandboxCompletedRev._sum.amount ?? 0).toFixed(2)),
    },
    traffic: {
      totalPageviews: totalVisits,
      pageviewsLast24h: visitsToday,
      uniqueVisitorsTotal,
      uniqueVisitorsLast24h: uniqueVisitorsToday,
      visitorToAccountConversionPercent: conversionRatePercent,
    },
    onboarding: {
      completed: onboardingCompleted,
      dismissed: onboardingDismissed,
      totalRecorded: onboardingCompleted + onboardingDismissed,
      completionRatePercent:
        onboardingCompleted + onboardingDismissed > 0
          ? Number(
              (
                (onboardingCompleted /
                  (onboardingCompleted + onboardingDismissed)) *
                100
              ).toFixed(1)
            )
          : 0,
    },
    referrals: {
      totalRecords: totalReferralRecords,
      owedCommissionUsd: Number(referralOwedUsd.toFixed(2)),
      paidOutCommissionUsd: Number(referralPaidOutUsd.toFixed(2)),
    },
  };
}

export async function getAdminAnalytics(days = 14) {
  const clampedDays = Math.min(90, Math.max(1, days));
  const since = new Date(Date.now() - clampedDays * 24 * 60 * 60 * 1000);
  const now = new Date();

  const [
    topPagesResult,
    recentVisits,
    dailySignupsRaw,
    dailyRevenueRaw,
    dailyVisitsRaw,
    accountGeoRows,
    usersForGeo,
    paymentByProvider,
  ] = await Promise.all([
    prisma.siteVisit.groupBy({
      by: ["path"],
      where: { path: { not: "/__account_geo__" } },
      _count: { id: true },
      orderBy: { _count: { id: "desc" } },
      take: 10,
    }),
    prisma.siteVisit.findMany({
      where: { path: { not: "/__account_geo__" } },
      orderBy: { createdAt: "desc" },
      take: 15,
      select: {
        id: true,
        path: true,
        referrer: true,
        createdAt: true,
      },
    }),
    prisma.$queryRaw<Array<{ day: string; count: bigint }>>`
      SELECT TO_CHAR(DATE_TRUNC('day', "createdAt"), 'YYYY-MM-DD') AS day,
             COUNT(*) AS count
      FROM "User"
      WHERE "createdAt" >= ${since}
      GROUP BY 1
      ORDER BY 1 ASC
    `,
    prisma.$queryRaw<Array<{ day: string; revenue: number; count: bigint }>>`
      SELECT TO_CHAR(DATE_TRUNC('day', "createdAt"), 'YYYY-MM-DD') AS day,
             COALESCE(SUM("amount"), 0)::float AS revenue,
             COUNT(*) AS count
      FROM "Payment"
      WHERE "status" = 'COMPLETED'
        AND "provider" <> 'STRIPE_SANDBOX'
        AND "createdAt" >= ${since}
      GROUP BY 1
      ORDER BY 1 ASC
    `,
    prisma.$queryRaw<Array<{ day: string; visits: bigint; unique_visitors: bigint }>>`
      SELECT TO_CHAR(DATE_TRUNC('day', "createdAt"), 'YYYY-MM-DD') AS day,
             COUNT(*) AS visits,
             COUNT(DISTINCT "ipHash") AS unique_visitors
      FROM "SiteVisit"
      WHERE "path" <> '/__account_geo__'
        AND "createdAt" >= ${since}
      GROUP BY 1
      ORDER BY 1 ASC
    `,
    prisma.siteVisit.findMany({
      where: { path: "/__account_geo__" },
      select: { ipHash: true, userAgent: true },
    }),
    prisma.user.findMany({
      select: {
        id: true,
        email: true,
        subscription: {
          select: { status: true, currentPeriodEnd: true },
        },
        payments: {
          select: { provider: true, currency: true },
        },
      },
    }),
    prisma.payment.groupBy({
      by: ["provider", "status"],
      _count: { id: true },
      _sum: { amount: true },
    }),
  ]);

  const recordedGeoByUserId: Record<string, string> = {};
  for (const row of accountGeoRows) {
    if (row.ipHash && row.userAgent) {
      recordedGeoByUserId[row.ipHash] = row.userAgent;
    }
  }

  let verifiedGeoCount = 0;
  let inferredGeoCount = 0;
  const geoInput = usersForGeo.map((u) => {
    const recorded = recordedGeoByUserId[u.id] ?? null;
    if (recorded) {
      verifiedGeoCount += 1;
    } else {
      inferredGeoCount += 1;
    }
    const isUnexpiredPro =
      u.subscription?.status === "ACTIVE" &&
      (!u.subscription.currentPeriodEnd ||
        u.subscription.currentPeriodEnd.getTime() > now.getTime());

    return {
      id: u.id,
      email: u.email,
      isPro: isUnexpiredPro,
      recordedCountryCode: recorded,
      paymentProviders: u.payments.map((p) => p.provider),
      paymentCurrencies: u.payments.map((p) => p.currency),
    };
  });

  const geoAnalytics = computeCountryBreakdown(geoInput);

  return {
    windowDays: clampedDays,
    trends: {
      dailySignups: dailySignupsRaw.map((r) => ({
        day: r.day,
        count: Number(r.count),
      })),
      dailyRevenue: dailyRevenueRaw.map((r) => ({
        day: r.day,
        revenueUsd: Number((r.revenue ?? 0).toFixed(2)),
        paymentsCount: Number(r.count),
      })),
      dailyVisits: dailyVisitsRaw.map((r) => ({
        day: r.day,
        pageviews: Number(r.visits),
        uniqueVisitors: Number(r.unique_visitors),
      })),
    },
    topPages: topPagesResult.map((p) => ({
      path: p.path,
      hits: p._count.id,
    })),
    recentVisits: recentVisits.map((v) => ({
      id: v.id,
      path: v.path,
      referrer: v.referrer,
      createdAt: v.createdAt.toISOString(),
    })),
    geo: {
      verifiedGeoCount,
      inferredGeoCount,
      topCountry: geoAnalytics.topCountry,
      regionSummary: geoAnalytics.regionSummary,
      breakdown: geoAnalytics.breakdown,
    },
    paymentsByProvider: paymentByProvider.map((row) => ({
      provider: row.provider,
      status: row.status,
      count: row._count.id,
      totalUsd: Number((row._sum.amount ?? 0).toFixed(2)),
    })),
  };
}
