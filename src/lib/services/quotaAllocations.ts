import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { AdminAuditLogModel } from '@/lib/models/AdminAuditLog';
import {
  MonthlyQuotaCycleModel,
  type MonthlyQuotaCycleDocument,
  type QuotaCycleStatus,
  type QuotaType,
} from '@/lib/models/MonthlyQuotaCycle';
import {
  QuotaAllocationModel,
  type MonthlyQuotaCycle,
  type QuotaAllocationDocument,
  type QuotaAllocationSource,
} from '@/lib/models/QuotaAllocation';
import { SubscriptionModel } from '@/lib/models/Subscription';
import { UsageQuotaModel } from '@/lib/models/UsageQuota';
import {
  getCurrentUsagePeriod,
  getNextIsoWeekResetIso,
  getNextUsageResetIso,
  getPlanLimits,
  getScanUsagePeriod,
  type PaidPlan,
  type PlanLimits,
  type UserPlan,
} from '@/lib/plans';

const MS_PER_DAY = 86_400_000;

export function buildCycleId(
  subscriptionId: string,
  quotaType: QuotaType,
  periodStart: Date
): string {
  const datePart = periodStart.toISOString().slice(0, 10);
  return `CYC:${subscriptionId}:${quotaType}:${datePart}`;
}

/**
 * Adds whole UTC calendar months to `base`, clamping day-of-month to the target
 * month's last day (e.g. Jan 31 + 1 month => Feb 28; Jan 24 + 3 months => Apr 24).
 */
export function addUtcMonths(base: Date, months: number): Date {
  const targetYear = base.getUTCFullYear();
  const targetMonthIndex = base.getUTCMonth() + months;
  const normalizedYear = targetYear + Math.floor(targetMonthIndex / 12);
  const normalizedMonth = ((targetMonthIndex % 12) + 12) % 12;
  const daysInTargetMonth = new Date(Date.UTC(normalizedYear, normalizedMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(base.getUTCDate(), daysInTargetMonth);
  return new Date(
    Date.UTC(
      normalizedYear,
      normalizedMonth,
      clampedDay,
      base.getUTCHours(),
      base.getUTCMinutes(),
      base.getUTCSeconds(),
      base.getUTCMilliseconds()
    )
  );
}

/**
 * Computes the number of billing months represented by a subscription window.
 * Never hardcodes plan quotas — used solely to determine how many monthly cycles
 * a purchase/renewal covers (e.g. 30d => 1, 2027-01-24..2027-04-24 => 3, 365d => 12).
 */
export function computeBillingMonths(params: {
  startDate: Date;
  endDate: Date;
  durationDays?: number | null;
}): number {
  const rawDays =
    params.durationDays && params.durationDays > 0
      ? params.durationDays
      : Math.max(0, (params.endDate.getTime() - params.startDate.getTime()) / MS_PER_DAY);

  if (rawDays <= 0) return 0;

  if (
    !params.durationDays &&
    params.startDate.getUTCDate() === params.endDate.getUTCDate()
  ) {
    const calDiff =
      (params.endDate.getUTCFullYear() - params.startDate.getUTCFullYear()) * 12 +
      (params.endDate.getUTCMonth() - params.startDate.getUTCMonth());
    if (calDiff >= 1) return calDiff;
  }

  if (rawDays >= 360 && rawDays <= 370) return 12;
  if (rawDays >= 27 && rawDays <= 32) return 1;
  return Math.max(1, Math.round(rawDays / 30.4375));
}

/**
 * Materializes explicit monthly quota cycles covering `[cycleStart, cycleEnd]`,
 * aligned to the subscription's billing anniversary day.
 * Each cycle receives the plan's full monthly quota (no upfront multi-month dump,
 * no rollover of unused quota).
 */
export function buildMonthlyQuotaCycles(params: {
  subscriptionId: string;
  cycleStart: Date;
  cycleEnd: Date;
  billingMonths: number;
  limits: Pick<PlanLimits, 'siteScansLimit' | 'aiSuggestionsPerMonth'>;
}): MonthlyQuotaCycle[] {
  const count = Math.max(1, params.billingMonths);
  const cycles: MonthlyQuotaCycle[] = [];

  for (let i = 0; i < count; i++) {
    const start = i === 0 ? new Date(params.cycleStart.getTime()) : addUtcMonths(params.cycleStart, i);
    const naturalEnd = addUtcMonths(params.cycleStart, i + 1);
    const end =
      i === count - 1
        ? new Date(Math.max(params.cycleEnd.getTime(), start.getTime() + 1000))
        : new Date(Math.min(naturalEnd.getTime(), params.cycleEnd.getTime()));

    cycles.push({
      index: i + 1,
      periodKey: buildCycleId(params.subscriptionId, 'site_scans', start),
      startDate: start,
      endDate: end,
      siteScansLimit: params.limits.siteScansLimit,
      aiSuggestionsLimit: params.limits.aiSuggestionsPerMonth,
    });
  }

  return cycles;
}

export interface AllocateQuotaResult {
  allocated: boolean;
  duplicate: boolean;
  allocation: QuotaAllocationDocument | null;
}

/**
 * Idempotently allocates monthly quota cycles for a subscription purchase, renewal,
 * extension, plan change, or admin assignment.
 *
 * Guarantees:
 * - Unique `allocationRef` on `quota_allocations` prevents duplicate grants.
 * - Unique `{ subscriptionId, quotaType, billingPeriodStart }` on `monthly_quota_cycles`
 *   prevents duplicate cycles.
 * - Never resets consumed usage in an active cycle during renewal or plan change.
 * - On `admin_change` (upgrade/downgrade), preserves `consumedQuota` on the active cycle
 *   and marks strictly future overlapping cycles `SUPERSEDED` (history preserved).
 */
export async function allocateSubscriptionQuota(params: {
  allocationRef: string;
  userId: string;
  subscriptionId: string;
  paymentReference?: string | null;
  source: QuotaAllocationSource;
  planId: PaidPlan;
  cycleStart: Date;
  cycleEnd: Date;
  durationDays?: number | null;
  note?: string | null;
  allocatedBy?: string | null;
  allocatedByEmail?: string | null;
  limitsOverride?: PlanLimits;
  now?: Date;
}): Promise<AllocateQuotaResult> {
  const now = params.now ?? new Date();
  const limits = params.limitsOverride ?? getPlanLimits(params.planId);
  const durationDays =
    params.durationDays && params.durationDays > 0
      ? params.durationDays
      : Math.max(1, Math.round((params.cycleEnd.getTime() - params.cycleStart.getTime()) / MS_PER_DAY));
  const billingMonths = computeBillingMonths({
    startDate: params.cycleStart,
    endDate: params.cycleEnd,
    durationDays: params.durationDays,
  });

  if (billingMonths <= 0) {
    return { allocated: false, duplicate: false, allocation: null };
  }

  const cycles = buildMonthlyQuotaCycles({
    subscriptionId: params.subscriptionId,
    cycleStart: params.cycleStart,
    cycleEnd: params.cycleEnd,
    billingMonths,
    limits,
  });

  const userOid = new mongoose.Types.ObjectId(params.userId);
  const actorOid =
    params.allocatedBy && mongoose.Types.ObjectId.isValid(params.allocatedBy)
      ? new mongoose.Types.ObjectId(params.allocatedBy)
      : null;

  const totalSiteScansAllocated = limits.siteScansLimit * billingMonths;
  const totalAiSuggestionsAllocated = limits.aiSuggestionsPerMonth * billingMonths;

  let doc: QuotaAllocationDocument;
  try {
    const created = await QuotaAllocationModel.create({
      allocationRef: params.allocationRef,
      userId: userOid,
      subscriptionId: params.subscriptionId,
      paymentReference: params.paymentReference ?? null,
      source: params.source,
      planId: params.planId,
      durationDays,
      billingMonths,
      cycleStart: params.cycleStart,
      cycleEnd: params.cycleEnd,
      monthlySiteScansQuota: limits.siteScansLimit,
      monthlyAiSuggestionsQuota: limits.aiSuggestionsPerMonth,
      totalSiteScansAllocated,
      totalAiSuggestionsAllocated,
      cycles,
      note: params.note?.trim().slice(0, 1000) || null,
      allocatedBy: actorOid,
      allocatedByEmail: params.allocatedByEmail ?? null,
    });
    doc = created.toObject();
  } catch (err) {
    const code = (err as { code?: number } | null)?.code;
    if (code === 11000) {
      const existing = await QuotaAllocationModel.findOne({
        allocationRef: params.allocationRef,
      }).lean();
      return { allocated: false, duplicate: true, allocation: existing };
    }
    throw err;
  }

  // On plan upgrade/downgrade (`admin_change`), update active overlapping cycle's
  // allocatedQuota WITHOUT resetting consumedQuota, and supersede future overlapping cycles.
  const isPlanChange = params.source === 'admin_change';
  if (isPlanChange) {
    for (const quotaType of ['site_scans', 'ai_suggestions'] as const) {
      const nextAllocated =
        quotaType === 'site_scans' ? limits.siteScansLimit : limits.aiSuggestionsPerMonth;

      // Mark strictly future UPCOMING cycles that overlap the new plan window as SUPERSEDED.
      await MonthlyQuotaCycleModel.updateMany(
        {
          userId: userOid,
          subscriptionId: params.subscriptionId,
          quotaType,
          status: 'UPCOMING',
          billingPeriodStart: { $gte: params.cycleStart, $lt: params.cycleEnd },
        },
        { $set: { status: 'SUPERSEDED' } }
      );

      // Update any ACTIVE cycle covering `now` in place while strictly preserving `consumedQuota`.
      const activeDoc = await MonthlyQuotaCycleModel.findOne({
        userId: userOid,
        subscriptionId: params.subscriptionId,
        quotaType,
        status: 'ACTIVE',
        billingPeriodStart: { $lte: now },
        billingPeriodEnd: { $gt: now },
      }).lean();
      if (activeDoc) {
        const remaining = Math.max(0, nextAllocated + (activeDoc.bonusQuota ?? 0) - activeDoc.consumedQuota);
        await MonthlyQuotaCycleModel.updateOne(
          { _id: activeDoc._id },
          {
            $set: {
              planId: params.planId,
              allocatedQuota: nextAllocated,
              remainingQuota: remaining,
              sourceAllocationRef: params.allocationRef,
            },
          }
        );
      }
    }
  }

  // Materialize isolated monthly quota cycle documents for both quota types.
  for (const c of cycles) {
    const cycleStatus: QuotaCycleStatus =
      c.endDate.getTime() <= now.getTime()
        ? 'COMPLETED'
        : c.startDate.getTime() <= now.getTime()
          ? 'ACTIVE'
          : 'UPCOMING';

    for (const [quotaType, allocated] of [
      ['site_scans', c.siteScansLimit],
      ['ai_suggestions', c.aiSuggestionsLimit],
    ] as const) {
      const cycleId = buildCycleId(params.subscriptionId, quotaType, c.startDate);
      try {
        await MonthlyQuotaCycleModel.updateOne(
          {
            subscriptionId: params.subscriptionId,
            quotaType,
            billingPeriodStart: c.startDate,
          },
          {
            $setOnInsert: {
              cycleId,
              userId: userOid,
              subscriptionId: params.subscriptionId,
              planId: params.planId,
              quotaType,
              billingPeriodStart: c.startDate,
              billingPeriodEnd: c.endDate,
              allocatedQuota: allocated,
              bonusQuota: 0,
              consumedQuota: 0,
              remainingQuota: allocated,
              status: cycleStatus,
              sourceAllocationRef: params.allocationRef,
            },
          },
          { upsert: true }
        );
      } catch (err) {
        const code = (err as { code?: number } | null)?.code;
        if (code !== 11000) throw err;
      }
    }
  }

  await SubscriptionModel.updateOne(
    { userId: userOid },
    {
      $inc: {
        totalAllocatedMonths: billingMonths,
        quotaAllocationCount: 1,
      },
    }
  );

  return { allocated: true, duplicate: false, allocation: doc };
}

/**
 * Idempotent quota-cycle lifecycle transition (used by BOTH scheduled worker job
 * AND on-demand runtime checks so correctness never depends solely on cron).
 *
 * - Elapsed cycles (`billingPeriodEnd <= now`) become `COMPLETED` (unused quota expires; NO rollover).
 * - Due upcoming cycles (`billingPeriodStart <= now < billingPeriodEnd`) become `ACTIVE`.
 */
export async function syncUserMonthlyQuotaCycles(
  userId: string,
  now: Date = new Date()
): Promise<{ completed: number; activated: number }> {
  const userOid = new mongoose.Types.ObjectId(userId);
  const [compRes, actRes] = await Promise.all([
    MonthlyQuotaCycleModel.updateMany(
      {
        userId: userOid,
        status: { $in: ['ACTIVE', 'UPCOMING'] },
        billingPeriodEnd: { $lte: now },
      },
      { $set: { status: 'COMPLETED' } }
    ),
    MonthlyQuotaCycleModel.updateMany(
      {
        userId: userOid,
        status: 'UPCOMING',
        billingPeriodStart: { $lte: now },
        billingPeriodEnd: { $gt: now },
      },
      { $set: { status: 'ACTIVE' } }
    ),
  ]);
  return {
    completed: compRes.modifiedCount,
    activated: actRes.modifiedCount,
  };
}

/**
 * Global idempotent background reconciliation job for `src/worker/index.ts`.
 * Completes elapsed monthly cycles and activates due cycles for active paid subscriptions.
 */
export async function reconcileMonthlyQuotaCycles(
  now: Date = new Date()
): Promise<{ completed: number; activated: number }> {
  const compRes = await MonthlyQuotaCycleModel.updateMany(
    {
      status: { $in: ['ACTIVE', 'UPCOMING'] },
      billingPeriodEnd: { $lte: now },
    },
    { $set: { status: 'COMPLETED' } }
  );

  // Only activate upcoming cycles belonging to users whose subscription is currently ACTIVE.
  const activeSubs = await SubscriptionModel.find({
    status: 'ACTIVE',
    planId: { $in: ['pro', 'agency'] },
    endDate: { $gt: now },
  })
    .select({ subscriptionId: 1 })
    .lean();

  let activated = 0;
  if (activeSubs.length > 0) {
    const activeSubIds = activeSubs.map((s) => s.subscriptionId);
    const actRes = await MonthlyQuotaCycleModel.updateMany(
      {
        subscriptionId: { $in: activeSubIds },
        status: 'UPCOMING',
        billingPeriodStart: { $lte: now },
        billingPeriodEnd: { $gt: now },
      },
      { $set: { status: 'ACTIVE' } }
    );
    activated = actRes.modifiedCount;
  }

  return { completed: compRes.modifiedCount, activated };
}

export interface CycleSummaryItem {
  cycleId: string;
  quotaType: QuotaType;
  planId: UserPlan;
  periodKey: string;
  startDate: string;
  endDate: string;
  siteScansLimit: number;
  aiSuggestionsLimit: number;
  allocatedQuota: number;
  bonusQuota: number;
  consumedQuota: number;
  remainingQuota: number;
  status: QuotaCycleStatus;
  isCurrent: boolean;
}

export interface ResolvedQuotaContext {
  plan: UserPlan;
  planLabel: string;
  scanPeriod: string;
  scanResetAt: string;
  aiPeriod: string;
  aiResetAt: string;
  siteScansLimit: number;
  aiSuggestionsLimit: number;
  maxPagesPerScan: number;
  siteScansWindow: 'week' | 'month';
  cycleIndex: number | null;
  cycleStart: string | null;
  cycleEnd: string | null;
  totalAllocatedMonths: number;
  totalSiteScansEntitled: number;
  totalAiSuggestionsEntitled: number;
  upcomingCyclesCount: number;
  cycles: Array<{
    periodKey: string;
    startDate: string;
    endDate: string;
    siteScansLimit: number;
    aiSuggestionsLimit: number;
    isCurrent: boolean;
  }>;
  historicalCycles?: CycleSummaryItem[];
}

/**
 * Pure helper to resolve a user's active quota cycle from subscription + allocations at `now`.
 * Used by unit tests and legacy fallback when materialized `monthly_quota_cycles` are absent.
 */
export function evaluateQuotaContext(params: {
  effectivePlan: UserPlan;
  subscriptionEndDate: Date | null;
  allocations: QuotaAllocationDocument[];
  now?: Date;
  limitsOverride?: PlanLimits;
}): ResolvedQuotaContext {
  const now = params.now ?? new Date();
  const plan = params.effectivePlan;
  const limits = params.limitsOverride ?? getPlanLimits(plan);

  if (plan === 'free') {
    return {
      plan: 'free',
      planLabel: limits.label,
      scanPeriod: getScanUsagePeriod('free', now),
      scanResetAt: getNextIsoWeekResetIso(now),
      aiPeriod: getCurrentUsagePeriod(now),
      aiResetAt: getNextUsageResetIso(now),
      siteScansLimit: limits.siteScansLimit,
      aiSuggestionsLimit: limits.aiSuggestionsPerMonth,
      maxPagesPerScan: limits.maxPagesPerScan,
      siteScansWindow: 'week',
      cycleIndex: null,
      cycleStart: null,
      cycleEnd: null,
      totalAllocatedMonths: 0,
      totalSiteScansEntitled: limits.siteScansLimit,
      totalAiSuggestionsEntitled: limits.aiSuggestionsPerMonth,
      upcomingCyclesCount: 0,
      cycles: [],
    };
  }

  const sortedAllocs = [...params.allocations]
    .filter((a) => a.source !== 'admin_adjust' && a.cycles.length > 0)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

  const activeOrFutureCycles: Array<{
    periodKey: string;
    startDate: Date;
    endDate: Date;
    siteScansLimit: number;
    aiSuggestionsLimit: number;
    index: number;
    allocPlan: UserPlan;
    createdAt: Date;
  }> = [];

  for (const alloc of sortedAllocs) {
    for (const c of alloc.cycles) {
      if (c.endDate.getTime() > now.getTime()) {
        activeOrFutureCycles.push({
          periodKey: c.periodKey,
          startDate: c.startDate,
          endDate: c.endDate,
          siteScansLimit: c.siteScansLimit,
          aiSuggestionsLimit: c.aiSuggestionsLimit,
          index: c.index,
          allocPlan: alloc.planId,
          createdAt: alloc.createdAt,
        });
      }
    }
  }

  const covering = activeOrFutureCycles
    .filter((c) => c.startDate.getTime() <= now.getTime() && now.getTime() < c.endDate.getTime())
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];

  const byStartIso = new Map<string, (typeof activeOrFutureCycles)[number]>();
  for (const c of activeOrFutureCycles) {
    byStartIso.set(c.startDate.toISOString().slice(0, 10), c);
  }
  const uniqueTimeline = [...byStartIso.values()].sort(
    (a, b) => a.startDate.getTime() - b.startDate.getTime()
  );

  const monthlyScans = limits.siteScansLimit;
  const monthlyAi = limits.aiSuggestionsPerMonth;

  const totalAllocatedMonths = uniqueTimeline.length;
  const totalSiteScansEntitled =
    totalAllocatedMonths > 0
      ? uniqueTimeline.reduce((acc, c) => acc + (c.allocPlan === plan ? c.siteScansLimit : monthlyScans), 0)
      : monthlyScans;
  const totalAiSuggestionsEntitled =
    totalAllocatedMonths > 0
      ? uniqueTimeline.reduce((acc, c) => acc + (c.allocPlan === plan ? c.aiSuggestionsLimit : monthlyAi), 0)
      : monthlyAi;

  const fallbackPeriod = getCurrentUsagePeriod(now);
  const fallbackReset = getNextUsageResetIso(now);

  const scanPeriod = covering ? covering.periodKey : fallbackPeriod;
  const aiPeriod = covering ? covering.periodKey : fallbackPeriod;
  const resetIso = covering ? covering.endDate.toISOString() : fallbackReset;

  const upcomingCyclesCount = uniqueTimeline.filter(
    (c) => c.startDate.getTime() > now.getTime()
  ).length;

  return {
    plan,
    planLabel: limits.label,
    scanPeriod,
    scanResetAt: resetIso,
    aiPeriod,
    aiResetAt: resetIso,
    siteScansLimit: monthlyScans,
    aiSuggestionsLimit: monthlyAi,
    maxPagesPerScan: limits.maxPagesPerScan,
    siteScansWindow: 'month',
    cycleIndex: covering?.index ?? null,
    cycleStart: covering ? covering.startDate.toISOString() : null,
    cycleEnd: covering ? covering.endDate.toISOString() : params.subscriptionEndDate?.toISOString() ?? null,
    totalAllocatedMonths,
    totalSiteScansEntitled,
    totalAiSuggestionsEntitled,
    upcomingCyclesCount,
    cycles: uniqueTimeline.slice(0, 18).map((c) => ({
      periodKey: c.periodKey,
      startDate: c.startDate.toISOString(),
      endDate: c.endDate.toISOString(),
      siteScansLimit: c.allocPlan === plan ? c.siteScansLimit : monthlyScans,
      aiSuggestionsLimit: c.allocPlan === plan ? c.aiSuggestionsLimit : monthlyAi,
      isCurrent: Boolean(covering && c.periodKey === covering.periodKey),
    })),
  };
}

function mapCycleDocToSummary(
  doc: MonthlyQuotaCycleDocument,
  activeCycleId: string | null
): CycleSummaryItem {
  return {
    cycleId: doc.cycleId,
    quotaType: doc.quotaType,
    planId: doc.planId,
    periodKey: doc.cycleId,
    startDate: doc.billingPeriodStart.toISOString(),
    endDate: doc.billingPeriodEnd.toISOString(),
    siteScansLimit: doc.quotaType === 'site_scans' ? doc.allocatedQuota : 0,
    aiSuggestionsLimit: doc.quotaType === 'ai_suggestions' ? doc.allocatedQuota : 0,
    allocatedQuota: doc.allocatedQuota,
    bonusQuota: doc.bonusQuota ?? 0,
    consumedQuota: doc.consumedQuota,
    remainingQuota: Math.max(0, doc.allocatedQuota + (doc.bonusQuota ?? 0) - doc.consumedQuota),
    status: doc.status,
    isCurrent: doc.cycleId === activeCycleId,
  };
}

/**
 * Live MongoDB resolver for a user's quota context (enforces expiry & transitions cycles
 * in real time even if a scheduled cron job has not run yet).
 */
export async function resolveUserQuotaContext(
  userId: string,
  now: Date = new Date()
): Promise<ResolvedQuotaContext> {
  const { getUserSubscriptionSnapshot } = await import('@/lib/services/subscriptions');
  const snapshot = await getUserSubscriptionSnapshot(userId, now);

  if (snapshot.effectivePlan === 'free' || !mongoose.Types.ObjectId.isValid(userId)) {
    return evaluateQuotaContext({
      effectivePlan: 'free',
      subscriptionEndDate: null,
      allocations: [],
      now,
    });
  }

  const userOid = new mongoose.Types.ObjectId(userId);
  // Real-time idempotent cycle sync so quota resets do not depend exclusively on cron.
  await syncUserMonthlyQuotaCycles(userId, now);

  const [allCycles, allocations] = await Promise.all([
    MonthlyQuotaCycleModel.find({
      userId: userOid,
      ...(snapshot.subscriptionId ? { subscriptionId: snapshot.subscriptionId } : {}),
    })
      .sort({ billingPeriodStart: 1 })
      .lean(),
    QuotaAllocationModel.find({
      userId: userOid,
      cycleEnd: { $gt: now },
    })
      .sort({ createdAt: 1 })
      .lean(),
  ]);

  if (allCycles.length === 0) {
    return evaluateQuotaContext({
      effectivePlan: snapshot.effectivePlan,
      subscriptionEndDate: snapshot.endDate ? new Date(snapshot.endDate) : null,
      allocations,
      now,
    });
  }

  const scanCycles = allCycles.filter(
    (c) => c.quotaType === 'site_scans' && c.status !== 'SUPERSEDED'
  );
  const aiCycles = allCycles.filter(
    (c) => c.quotaType === 'ai_suggestions' && c.status !== 'SUPERSEDED'
  );

  const activeScan =
    scanCycles.find(
      (c) =>
        c.status === 'ACTIVE' &&
        c.billingPeriodStart.getTime() <= now.getTime() &&
        now.getTime() < c.billingPeriodEnd.getTime()
    ) ?? null;
  const activeAi =
    aiCycles.find(
      (c) =>
        c.status === 'ACTIVE' &&
        c.billingPeriodStart.getTime() <= now.getTime() &&
        now.getTime() < c.billingPeriodEnd.getTime()
    ) ?? null;

  const limits = getPlanLimits(snapshot.effectivePlan);
  const activeAndUpcomingScans = scanCycles.filter(
    (c) => c.status === 'ACTIVE' || c.status === 'UPCOMING'
  );
  const activeAndUpcomingAi = aiCycles.filter(
    (c) => c.status === 'ACTIVE' || c.status === 'UPCOMING'
  );

  const totalAllocatedMonths = activeAndUpcomingScans.length;
  const totalSiteScansEntitled = activeAndUpcomingScans.reduce(
    (sum, c) => sum + c.allocatedQuota + (c.bonusQuota ?? 0),
    0
  );
  const totalAiSuggestionsEntitled = activeAndUpcomingAi.reduce(
    (sum, c) => sum + c.allocatedQuota + (c.bonusQuota ?? 0),
    0
  );

  const upcomingCyclesCount = scanCycles.filter((c) => c.status === 'UPCOMING').length;
  const fallbackPeriod = getCurrentUsagePeriod(now);
  const fallbackReset = getNextUsageResetIso(now);

  // Historical + active + upcoming cycles for UI dashboards (newest first).
  const historicalCycles = allCycles
    .filter((c) => c.quotaType === 'site_scans' || c.quotaType === 'ai_suggestions')
    .sort((a, b) => b.billingPeriodStart.getTime() - a.billingPeriodStart.getTime())
    .slice(0, 24)
    .map((c) =>
      mapCycleDocToSummary(
        c,
        c.quotaType === 'site_scans' ? activeScan?.cycleId ?? null : activeAi?.cycleId ?? null
      )
    );

  return {
    plan: snapshot.effectivePlan,
    planLabel: limits.label,
    scanPeriod: activeScan ? activeScan.cycleId : fallbackPeriod,
    scanResetAt: activeScan ? activeScan.billingPeriodEnd.toISOString() : fallbackReset,
    aiPeriod: activeAi ? activeAi.cycleId : fallbackPeriod,
    aiResetAt: activeAi ? activeAi.billingPeriodEnd.toISOString() : fallbackReset,
    siteScansLimit: activeScan ? activeScan.allocatedQuota : limits.siteScansLimit,
    aiSuggestionsLimit: activeAi ? activeAi.allocatedQuota : limits.aiSuggestionsPerMonth,
    maxPagesPerScan: limits.maxPagesPerScan,
    siteScansWindow: 'month',
    cycleIndex: activeScan
      ? scanCycles.findIndex((c) => c.cycleId === activeScan.cycleId) + 1
      : null,
    cycleStart: activeScan ? activeScan.billingPeriodStart.toISOString() : null,
    cycleEnd: activeScan
      ? activeScan.billingPeriodEnd.toISOString()
      : snapshot.endDate ?? null,
    totalAllocatedMonths,
    totalSiteScansEntitled,
    totalAiSuggestionsEntitled,
    upcomingCyclesCount,
    cycles: activeAndUpcomingScans.slice(0, 18).map((c) => ({
      periodKey: c.cycleId,
      startDate: c.billingPeriodStart.toISOString(),
      endDate: c.billingPeriodEnd.toISOString(),
      siteScansLimit: c.allocatedQuota,
      aiSuggestionsLimit:
        aiCycles.find(
          (a) => a.billingPeriodStart.getTime() === c.billingPeriodStart.getTime()
        )?.allocatedQuota ?? limits.aiSuggestionsPerMonth,
      isCurrent: Boolean(activeScan && c.cycleId === activeScan.cycleId),
    })),
    historicalCycles,
  };
}

/**
 * Admin manual quota adjustment for the user's current active period/cycle.
 * Idempotent via `idempotencyKey`, logged to `quota_allocations` and `admin_audit_logs`.
 * Never resets unrelated usage counters.
 */
export async function adjustUserCurrentQuota(params: {
  userId: string;
  siteScansDelta: number;
  aiSuggestionsDelta: number;
  reason: string;
  actorUserId: string;
  actorEmail: string | null;
  idempotencyKey?: string | null;
  now?: Date;
}): Promise<{
  duplicate: boolean;
  scanPeriod: string;
  aiPeriod: string;
  siteScansDelta: number;
  aiSuggestionsDelta: number;
}> {
  const now = params.now ?? new Date();
  const ctx = await resolveUserQuotaContext(params.userId, now);
  const userOid = new mongoose.Types.ObjectId(params.userId);
  const actorOid = new mongoose.Types.ObjectId(params.actorUserId);
  const cleanReason = params.reason.trim().slice(0, 500);
  if (cleanReason.length < 3) {
    throw new Error('A clear reason (at least 3 characters) is required for manual quota adjustments.');
  }

  const allocationRef =
    params.idempotencyKey?.trim() ||
    `admin_adjust:${params.userId}:${ctx.scanPeriod}:${crypto.randomUUID()}`;

  try {
    await QuotaAllocationModel.create({
      allocationRef,
      userId: userOid,
      subscriptionId: null,
      paymentReference: null,
      source: 'admin_adjust',
      planId: ctx.plan,
      durationDays: 0,
      billingMonths: 0,
      cycleStart: ctx.cycleStart ? new Date(ctx.cycleStart) : now,
      cycleEnd: new Date(ctx.scanResetAt),
      monthlySiteScansQuota: ctx.siteScansLimit,
      monthlyAiSuggestionsQuota: ctx.aiSuggestionsLimit,
      totalSiteScansAllocated: params.siteScansDelta,
      totalAiSuggestionsAllocated: params.aiSuggestionsDelta,
      cycles: [],
      note: cleanReason,
      allocatedBy: actorOid,
      allocatedByEmail: params.actorEmail,
    });
  } catch (err) {
    const code = (err as { code?: number } | null)?.code;
    if (code === 11000) {
      return {
        duplicate: true,
        scanPeriod: ctx.scanPeriod,
        aiPeriod: ctx.aiPeriod,
        siteScansDelta: params.siteScansDelta,
        aiSuggestionsDelta: params.aiSuggestionsDelta,
      };
    }
    throw err;
  }

  if (params.siteScansDelta !== 0) {
    if (ctx.scanPeriod.startsWith('CYC:')) {
      await MonthlyQuotaCycleModel.updateOne({ cycleId: ctx.scanPeriod, userId: userOid }, [
        {
          $set: {
            bonusQuota: { $add: [{ $ifNull: ['$bonusQuota', 0] }, params.siteScansDelta] },
            remainingQuota: {
              $max: [
                0,
                {
                  $subtract: [
                    {
                      $add: [
                        '$allocatedQuota',
                        { $add: [{ $ifNull: ['$bonusQuota', 0] }, params.siteScansDelta] },
                      ],
                    },
                    '$consumedQuota',
                  ],
                },
              ],
            },
          },
        },
      ]);
    } else {
      await UsageQuotaModel.updateOne(
        { userId: userOid, period: ctx.scanPeriod },
        {
          $inc: { siteScansBonus: params.siteScansDelta },
          $setOnInsert: { siteScansUsed: 0, aiSuggestionsUsed: 0, aiSuggestionsBonus: 0 },
        },
        { upsert: true }
      );
    }
  }

  if (params.aiSuggestionsDelta !== 0) {
    if (ctx.aiPeriod.startsWith('CYC:')) {
      await MonthlyQuotaCycleModel.updateOne({ cycleId: ctx.aiPeriod, userId: userOid }, [
        {
          $set: {
            bonusQuota: { $add: [{ $ifNull: ['$bonusQuota', 0] }, params.aiSuggestionsDelta] },
            remainingQuota: {
              $max: [
                0,
                {
                  $subtract: [
                    {
                      $add: [
                        '$allocatedQuota',
                        { $add: [{ $ifNull: ['$bonusQuota', 0] }, params.aiSuggestionsDelta] },
                      ],
                    },
                    '$consumedQuota',
                  ],
                },
              ],
            },
          },
        },
      ]);
    } else {
      await UsageQuotaModel.updateOne(
        { userId: userOid, period: ctx.aiPeriod },
        {
          $inc: { aiSuggestionsBonus: params.aiSuggestionsDelta },
          $setOnInsert: { siteScansUsed: 0, aiSuggestionsUsed: 0, siteScansBonus: 0 },
        },
        { upsert: true }
      );
    }
  }

  await AdminAuditLogModel.create({
    actorUserId: actorOid,
    actorEmail: params.actorEmail,
    action: 'quota_adjusted',
    targetType: 'user',
    targetId: params.userId,
    details: {
      allocationRef,
      plan: ctx.plan,
      scanPeriod: ctx.scanPeriod,
      aiPeriod: ctx.aiPeriod,
      siteScansDelta: params.siteScansDelta,
      aiSuggestionsDelta: params.aiSuggestionsDelta,
      reason: cleanReason,
    },
  });

  return {
    duplicate: false,
    scanPeriod: ctx.scanPeriod,
    aiPeriod: ctx.aiPeriod,
    siteScansDelta: params.siteScansDelta,
    aiSuggestionsDelta: params.aiSuggestionsDelta,
  };
}
