import mongoose from 'mongoose';
import { MonthlyQuotaCycleModel } from '@/lib/models/MonthlyQuotaCycle';
import {
  getCurrentUsagePeriod,
  getNextUsageResetIso,
  getPlanLimits,
  isContentAnalyzerEligible,
  type PaidPlan,
  type UserPlan,
} from '@/lib/plans';
import {
  addUtcMonths,
  buildCycleId,
  syncUserMonthlyQuotaCycles,
} from '@/lib/services/quotaAllocations';
import { getUserSubscriptionSnapshot, type SubscriptionSnapshot } from '@/lib/services/subscriptions';

export interface ContentAnalysisQuotaStatus {
  eligible: boolean;
  reason: string | null;
  plan: UserPlan;
  planLabel: string;
  subscriptionStatus: SubscriptionSnapshot['status'];
  subscriptionEndDate: string | null;
  cycleId: string | null;
  allocated: number;
  bonus: number;
  limit: number;
  used: number;
  remaining: number;
  cycleStart: string | null;
  cycleEnd: string | null;
  resetAt: string | null;
}

/**
 * Resolves the billing anniversary window `[periodStart, periodEnd)` covering `now`
 * for an active paid subscription without modifying existing `site_scans` or
 * `ai_suggestions` cycles or mutating customer subscriptions.
 */
function resolveActiveAnniversaryWindow(
  snapshot: SubscriptionSnapshot,
  now: Date
): { start: Date; end: Date } {
  const subStart = snapshot.startDate ? new Date(snapshot.startDate) : null;
  const subEnd = snapshot.endDate ? new Date(snapshot.endDate) : null;

  if (subStart && subEnd && subStart.getTime() <= now.getTime() && now.getTime() < subEnd.getTime()) {
    let cursor = new Date(subStart.getTime());
    for (let i = 0; i < 60; i += 1) {
      const next = addUtcMonths(subStart, i + 1);
      const boundedEnd = new Date(Math.min(next.getTime(), subEnd.getTime()));
      if (now.getTime() < boundedEnd.getTime()) {
        return { start: cursor, end: boundedEnd };
      }
      cursor = boundedEnd;
      if (cursor.getTime() >= subEnd.getTime()) break;
    }
  }

  // Fallback to current UTC calendar month bounded by subscription expiry if set.
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
  const nextMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 0, 0, 0));
  return {
    start: monthStart,
    end: subEnd && subEnd.getTime() < nextMonth.getTime() ? subEnd : nextMonth,
  };
}

/**
 * Ensures an active paid subscriber has an isolated `content_analyses` document
 * in the existing `monthly_quota_cycles` collection for their current billing cycle.
 * Idempotent via unique `{ subscriptionId, quotaType, billingPeriodStart }`.
 */
async function ensureActiveContentAnalysisCycle(params: {
  userId: string;
  snapshot: SubscriptionSnapshot;
  plan: PaidPlan;
  allocatedQuota: number;
  now: Date;
}) {
  const { userId, snapshot, plan, allocatedQuota, now } = params;
  const userOid = new mongoose.Types.ObjectId(userId);
  const subscriptionId = snapshot.subscriptionId ?? `legacy:${userId}:${plan}`;

  await syncUserMonthlyQuotaCycles(userId, now);

  let activeCycle = await MonthlyQuotaCycleModel.findOne({
    userId: userOid,
    subscriptionId,
    quotaType: 'content_analyses',
    status: 'ACTIVE',
    billingPeriodStart: { $lte: now },
    billingPeriodEnd: { $gt: now },
  }).lean();

  if (activeCycle) {
    return activeCycle;
  }

  // Also align to an existing active `site_scans` cycle window if present.
  const existingScanCycle = await MonthlyQuotaCycleModel.findOne({
    userId: userOid,
    subscriptionId,
    quotaType: 'site_scans',
    status: 'ACTIVE',
    billingPeriodStart: { $lte: now },
    billingPeriodEnd: { $gt: now },
  }).lean();

  const window = existingScanCycle
    ? { start: existingScanCycle.billingPeriodStart, end: existingScanCycle.billingPeriodEnd }
    : resolveActiveAnniversaryWindow(snapshot, now);

  const cycleId = buildCycleId(subscriptionId, 'content_analyses', window.start);

  try {
    await MonthlyQuotaCycleModel.updateOne(
      {
        subscriptionId,
        quotaType: 'content_analyses',
        billingPeriodStart: window.start,
      },
      {
        $setOnInsert: {
          cycleId,
          userId: userOid,
          subscriptionId,
          planId: plan,
          quotaType: 'content_analyses',
          billingPeriodStart: window.start,
          billingPeriodEnd: window.end,
          allocatedQuota,
          bonusQuota: 0,
          consumedQuota: 0,
          remainingQuota: allocatedQuota,
          status: 'ACTIVE',
          sourceAllocationRef: `content_analyzer_lazy:${getCurrentUsagePeriod(now)}`,
        },
      },
      { upsert: true }
    );
  } catch (err) {
    const code = (err as { code?: number } | null)?.code;
    if (code !== 11000) throw err;
  }

  activeCycle = await MonthlyQuotaCycleModel.findOne({
    subscriptionId,
    quotaType: 'content_analyses',
    billingPeriodStart: window.start,
  }).lean();

  return activeCycle;
}

/**
 * Checks live DB subscription entitlement and monthly `content_analyses` quota status.
 * Strictly blocks Free-plan, expired, pending, cancelled, and revoked subscriptions.
 */
export async function getContentAnalysisQuotaStatus(
  userId: string,
  now: Date = new Date()
): Promise<ContentAnalysisQuotaStatus> {
  const snapshot = await getUserSubscriptionSnapshot(userId, now);
  const limits = getPlanLimits(snapshot.effectivePlan);

  if (snapshot.effectivePlan === 'free' || !isContentAnalyzerEligible(snapshot.effectivePlan, limits)) {
    const reason = snapshot.isExpired
      ? 'Your paid subscription has expired. Renew your Pro or Agency plan to use Content SEO Analyzer.'
      : snapshot.status === 'PENDING'
        ? 'Your paid subscription is pending activation. Content SEO Analyzer unlocks once active.'
        : snapshot.status === 'CANCELLED' || snapshot.status === 'REVOKED'
          ? `Your subscription is ${snapshot.status.toLowerCase()}. An active Pro or Agency plan is required.`
          : 'Content SEO Analyzer is available exclusively on active Pro and Agency plans.';
    return {
      eligible: false,
      reason,
      plan: snapshot.effectivePlan,
      planLabel: limits.label,
      subscriptionStatus: snapshot.status,
      subscriptionEndDate: snapshot.endDate,
      cycleId: null,
      allocated: 0,
      bonus: 0,
      limit: 0,
      used: 0,
      remaining: 0,
      cycleStart: null,
      cycleEnd: null,
      resetAt: null,
    };
  }

  const paidPlan: PaidPlan = snapshot.effectivePlan;
  const activeCycle = await ensureActiveContentAnalysisCycle({
    userId,
    snapshot,
    plan: paidPlan,
    allocatedQuota: limits.contentAnalysesPerMonth ?? 0,
    now,
  });

  if (!activeCycle) {
    return {
      eligible: false,
      reason: 'Could not initialize your monthly Content SEO Analyzer quota cycle.',
      plan: paidPlan,
      planLabel: limits.label,
      subscriptionStatus: snapshot.status,
      subscriptionEndDate: snapshot.endDate,
      cycleId: null,
      allocated: limits.contentAnalysesPerMonth ?? 0,
      bonus: 0,
      limit: limits.contentAnalysesPerMonth ?? 0,
      used: 0,
      remaining: 0,
      cycleStart: null,
      cycleEnd: null,
      resetAt: getNextUsageResetIso(now),
    };
  }

  const bonus = activeCycle.bonusQuota ?? 0;
  const effectiveLimit = Math.max(0, activeCycle.allocatedQuota + bonus);
  const used = activeCycle.consumedQuota;
  const remaining = Math.max(0, effectiveLimit - used);

  return {
    eligible: true,
    reason: null,
    plan: paidPlan,
    planLabel: limits.label,
    subscriptionStatus: snapshot.status,
    subscriptionEndDate: snapshot.endDate,
    cycleId: activeCycle.cycleId,
    allocated: activeCycle.allocatedQuota,
    bonus,
    limit: effectiveLimit,
    used,
    remaining,
    cycleStart: activeCycle.billingPeriodStart.toISOString(),
    cycleEnd: activeCycle.billingPeriodEnd.toISOString(),
    resetAt: activeCycle.billingPeriodEnd.toISOString(),
  };
}

/**
 * Atomically reserves 1 unit from the user's active `content_analyses` cycle.
 * Concurrent requests cannot exceed `allocatedQuota + bonusQuota`.
 */
export async function reserveContentAnalysisQuota(
  userId: string,
  now: Date = new Date()
): Promise<
  | {
      allowed: true;
      plan: PaidPlan;
      status: ContentAnalysisQuotaStatus;
    }
  | {
      allowed: false;
      httpStatus: 403 | 429;
      code: 'PLAN_NOT_ELIGIBLE' | 'QUOTA_EXCEEDED';
      error: string;
      status: ContentAnalysisQuotaStatus;
    }
> {
  const status = await getContentAnalysisQuotaStatus(userId, now);
  if (!status.eligible || status.plan === 'free' || !status.cycleId) {
    return {
      allowed: false,
      httpStatus: 403,
      code: 'PLAN_NOT_ELIGIBLE',
      error: status.reason ?? 'Content SEO Analyzer requires an active Pro or Agency subscription.',
      status,
    };
  }

  const userOid = new mongoose.Types.ObjectId(userId);
  const updated = await MonthlyQuotaCycleModel.findOneAndUpdate(
    {
      cycleId: status.cycleId,
      userId: userOid,
      quotaType: 'content_analyses',
      status: 'ACTIVE',
      $expr: {
        $lt: ['$consumedQuota', { $add: ['$allocatedQuota', { $ifNull: ['$bonusQuota', 0] }] }],
      },
    },
    [
      {
        $set: {
          consumedQuota: { $add: ['$consumedQuota', 1] },
          remainingQuota: {
            $max: [
              0,
              {
                $subtract: [
                  { $add: ['$allocatedQuota', { $ifNull: ['$bonusQuota', 0] }] },
                  { $add: ['$consumedQuota', 1] },
                ],
              },
            ],
          },
        },
      },
    ],
    { new: true }
  ).lean();

  if (!updated) {
    const resetDate = status.resetAt ? status.resetAt.slice(0, 10) : 'next billing cycle';
    return {
      allowed: false,
      httpStatus: 429,
      code: 'QUOTA_EXCEEDED',
      error: `Monthly Content SEO Analyzer quota exhausted (${status.used}/${status.limit} used on ${status.planLabel} plan). Resets on ${resetDate} (UTC).`,
      status: {
        ...status,
        used: status.limit,
        remaining: 0,
      },
    };
  }

  const bonus = updated.bonusQuota ?? 0;
  const effectiveLimit = Math.max(0, updated.allocatedQuota + bonus);
  return {
    allowed: true,
    plan: status.plan,
    status: {
      ...status,
      used: updated.consumedQuota,
      remaining: Math.max(0, effectiveLimit - updated.consumedQuota),
    },
  };
}

/**
 * Refunds 1 unit back to the exact `content_analyses` cycle it was charged from.
 * Never affects unrelated quota types.
 */
export async function refundContentAnalysisQuota(
  userId: string,
  cycleId: string
): Promise<void> {
  if (!cycleId.startsWith('CYC:')) return;
  const userOid = new mongoose.Types.ObjectId(userId);
  await MonthlyQuotaCycleModel.updateOne(
    {
      cycleId,
      userId: userOid,
      quotaType: 'content_analyses',
      consumedQuota: { $gt: 0 },
    },
    [
      {
        $set: {
          consumedQuota: { $max: [0, { $subtract: ['$consumedQuota', 1] }] },
          remainingQuota: {
            $max: [
              0,
              {
                $subtract: [
                  { $add: ['$allocatedQuota', { $ifNull: ['$bonusQuota', 0] }] },
                  { $max: [0, { $subtract: ['$consumedQuota', 1] }] },
                ],
              },
            ],
          },
        },
      },
    ]
  );
}
