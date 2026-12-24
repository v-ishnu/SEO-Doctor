import mongoose from 'mongoose';
import { MonthlyQuotaCycleModel } from '@/lib/models/MonthlyQuotaCycle';
import { UsageQuotaModel } from '@/lib/models/UsageQuota';
import {
  getCurrentUsagePeriod,
  getNextScanResetIso,
  getNextUsageResetIso,
  getPlanLimits,
  getScanUsagePeriod,
  type PlanLimits,
  type ScanQuotaWindow,
  type UserPlan,
} from '@/lib/plans';
import type { CycleSummaryItem, ResolvedQuotaContext } from '@/lib/services/quotaAllocations';

export type UsageMetric = 'siteScansUsed' | 'aiSuggestionsUsed';

export interface UsageReservationResult {
  allowed: boolean;
  used: number;
  limit: number;
  remaining: number;
  window: ScanQuotaWindow;
  period: string;
  resetAt: string;
}

export interface UsageSummary {
  plan: UserPlan;
  planLabel: string;
  /** Scan quota period (`YYYY-Www` for free, `CYC:...` or `YYYY-MM` for Pro/Agency). */
  period: string;
  /** Scan quota reset timestamp ISO string. */
  resetAt: string;
  scanPeriod: string;
  scanResetAt: string;
  siteScansWindow: ScanQuotaWindow;
  /** AI suggestion period (`CYC:...` for allocated paid plans, `YYYY-MM` otherwise). */
  aiPeriod: string;
  /** AI suggestion reset timestamp ISO string. */
  aiResetAt: string;
  limits: {
    maxPagesPerScan: number;
    siteScans: number;
    siteScansWindow: ScanQuotaWindow;
    aiSuggestionsPerMonth: number;
  };
  used: {
    siteScans: number;
    aiSuggestions: number;
  };
  remaining: {
    siteScans: number;
    aiSuggestions: number;
  };
  bonus?: {
    siteScans: number;
    aiSuggestions: number;
  };
  allocation?: {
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
  };
}

export interface UsageQuotaRecord {
  siteScansUsed: number;
  aiSuggestionsUsed: number;
  siteScansBonus?: number;
  aiSuggestionsBonus?: number;
}

export interface UsageQuotaStore {
  reserve(params: {
    userId: string;
    period: string;
    metric: UsageMetric;
    limit: number;
  }): Promise<{ allowed: boolean; used: number; effectiveLimit?: number }>;
  refund(params: {
    userId: string;
    period: string;
    metric: UsageMetric;
  }): Promise<void>;
  getUsage(userId: string, period: string): Promise<UsageQuotaRecord>;
}

/**
 * MongoDB-backed atomic usage quota store.
 *
 * Dual-key routing:
 * - Keys starting with `CYC:` operate atomically on `monthly_quota_cycles`
 *   (canonical per-subscription, per-billing-anniversary cycle documents).
 * - Legacy / Free keys (`YYYY-Www`, `YYYY-MM`, `sub:...`) operate atomically on `usage_quotas`.
 */
export const mongoUsageQuotaStore: UsageQuotaStore = {
  async reserve({ userId, period, metric, limit }) {
    const oid = new mongoose.Types.ObjectId(userId);

    // Canonical billing-cycle reservation (atomic check + increment + remainingQuota recompute).
    if (period.startsWith('CYC:')) {
      const updated = await MonthlyQuotaCycleModel.findOneAndUpdate(
        {
          cycleId: period,
          userId: oid,
          status: 'ACTIVE',
          $expr: {
            $lt: [
              '$consumedQuota',
              {
                $max: [0, { $add: ['$allocatedQuota', { $ifNull: ['$bonusQuota', 0] }] }],
              },
            ],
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
        const current = await MonthlyQuotaCycleModel.findOne({ cycleId: period, userId: oid }).lean();
        const effectiveLimit = current
          ? Math.max(0, current.allocatedQuota + (current.bonusQuota ?? 0))
          : limit;
        return {
          allowed: false,
          used: current?.consumedQuota ?? effectiveLimit,
          effectiveLimit,
        };
      }

      return {
        allowed: true,
        used: updated.consumedQuota,
        effectiveLimit: Math.max(0, updated.allocatedQuota + (updated.bonusQuota ?? 0)),
      };
    }

    const bonusField = metric === 'siteScansUsed' ? 'siteScansBonus' : 'aiSuggestionsBonus';

    try {
      await UsageQuotaModel.updateOne(
        { userId: oid, period },
        {
          $setOnInsert: {
            siteScansUsed: 0,
            aiSuggestionsUsed: 0,
            siteScansBonus: 0,
            aiSuggestionsBonus: 0,
          },
        },
        { upsert: true }
      );
    } catch (error) {
      const code = (error as { code?: number } | null)?.code;
      if (code !== 11000) throw error;
    }

    const updated = await UsageQuotaModel.findOneAndUpdate(
      {
        userId: oid,
        period,
        $expr: {
          $lt: [
            `$${metric}`,
            {
              $max: [
                0,
                {
                  $add: [limit, { $ifNull: [`$${bonusField}`, 0] }],
                },
              ],
            },
          ],
        },
      },
      { $inc: { [metric]: 1 } },
      { new: true }
    ).lean();

    if (!updated) {
      const current = await UsageQuotaModel.findOne({ userId: oid, period }).lean();
      const effectiveLimit = Math.max(0, limit + (current?.[bonusField] ?? 0));
      return {
        allowed: false,
        used: current?.[metric] ?? effectiveLimit,
        effectiveLimit,
      };
    }

    const effectiveLimit = Math.max(0, limit + (updated[bonusField] ?? 0));
    return { allowed: true, used: updated[metric], effectiveLimit };
  },

  async refund({ userId, period, metric }) {
    const oid = new mongoose.Types.ObjectId(userId);
    if (period.startsWith('CYC:')) {
      await MonthlyQuotaCycleModel.findOneAndUpdate(
        { cycleId: period, userId: oid, consumedQuota: { $gt: 0 } },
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
      return;
    }

    await UsageQuotaModel.findOneAndUpdate(
      { userId: oid, period, [metric]: { $gt: 0 } },
      { $inc: { [metric]: -1 } }
    );
  },

  async getUsage(userId, period) {
    const oid = new mongoose.Types.ObjectId(userId);
    if (period.startsWith('CYC:')) {
      const doc = await MonthlyQuotaCycleModel.findOne({ cycleId: period, userId: oid }).lean();
      if (!doc) {
        return {
          siteScansUsed: 0,
          aiSuggestionsUsed: 0,
          siteScansBonus: 0,
          aiSuggestionsBonus: 0,
        };
      }
      return {
        siteScansUsed: doc.quotaType === 'site_scans' ? doc.consumedQuota : 0,
        aiSuggestionsUsed: doc.quotaType === 'ai_suggestions' ? doc.consumedQuota : 0,
        siteScansBonus: doc.quotaType === 'site_scans' ? doc.bonusQuota ?? 0 : 0,
        aiSuggestionsBonus: doc.quotaType === 'ai_suggestions' ? doc.bonusQuota ?? 0 : 0,
      };
    }

    const doc = await UsageQuotaModel.findOne({ userId: oid, period }).lean();
    return {
      siteScansUsed: doc?.siteScansUsed ?? 0,
      aiSuggestionsUsed: doc?.aiSuggestionsUsed ?? 0,
      siteScansBonus: doc?.siteScansBonus ?? 0,
      aiSuggestionsBonus: doc?.aiSuggestionsBonus ?? 0,
    };
  },
};

export async function reservePlanQuota(params: {
  userId: string;
  plan: UserPlan;
  metric: UsageMetric;
  store?: UsageQuotaStore;
  now?: Date;
  limitsOverride?: PlanLimits;
  quotaContext?: ResolvedQuotaContext;
}): Promise<UsageReservationResult> {
  const now = params.now ?? new Date();
  const isScanMetric = params.metric === 'siteScansUsed';
  const ctx = params.quotaContext;
  const planLimits = params.limitsOverride ?? getPlanLimits(ctx?.plan ?? params.plan);

  const window: ScanQuotaWindow = isScanMetric
    ? ctx?.siteScansWindow ?? planLimits.siteScansWindow
    : 'month';
  const period = isScanMetric
    ? ctx?.scanPeriod ?? getScanUsagePeriod(planLimits.plan, now)
    : ctx?.aiPeriod ?? getCurrentUsagePeriod(now);
  const resetAt = isScanMetric
    ? ctx?.scanResetAt ?? getNextScanResetIso(planLimits.plan, now)
    : ctx?.aiResetAt ?? getNextUsageResetIso(now);
  const baseLimit = isScanMetric
    ? ctx?.siteScansLimit ?? planLimits.siteScansLimit
    : ctx?.aiSuggestionsLimit ?? planLimits.aiSuggestionsPerMonth;
  const store = params.store ?? mongoUsageQuotaStore;

  const outcome = await store.reserve({
    userId: params.userId,
    period,
    metric: params.metric,
    limit: baseLimit,
  });

  const effectiveLimit = outcome.effectiveLimit ?? baseLimit;
  return {
    allowed: outcome.allowed,
    used: outcome.used,
    limit: effectiveLimit,
    remaining: Math.max(0, effectiveLimit - outcome.used),
    window,
    period,
    resetAt,
  };
}

export const reserveMonthlyQuota = reservePlanQuota;

export async function getUserUsageSummary(params: {
  userId: string;
  plan: UserPlan;
  store?: UsageQuotaStore;
  now?: Date;
  quotaContext?: ResolvedQuotaContext;
}): Promise<UsageSummary> {
  const now = params.now ?? new Date();
  const ctx = params.quotaContext;
  const planLimits = getPlanLimits(ctx?.plan ?? params.plan);
  const scanPeriod = ctx?.scanPeriod ?? getScanUsagePeriod(planLimits.plan, now);
  const scanResetAt = ctx?.scanResetAt ?? getNextScanResetIso(planLimits.plan, now);
  const aiPeriod = ctx?.aiPeriod ?? getCurrentUsagePeriod(now);
  const aiResetAt = ctx?.aiResetAt ?? getNextUsageResetIso(now);
  const siteScansBase = ctx?.siteScansLimit ?? planLimits.siteScansLimit;
  const aiBase = ctx?.aiSuggestionsLimit ?? planLimits.aiSuggestionsPerMonth;
  const maxPagesPerScan = ctx?.maxPagesPerScan ?? planLimits.maxPagesPerScan;
  const siteScansWindow = ctx?.siteScansWindow ?? planLimits.siteScansWindow;
  const store = params.store ?? mongoUsageQuotaStore;

  const [scanDoc, aiDoc] =
    scanPeriod === aiPeriod
      ? [await store.getUsage(params.userId, scanPeriod), null]
      : await Promise.all([
          store.getUsage(params.userId, scanPeriod),
          store.getUsage(params.userId, aiPeriod),
        ]);
  const aiSource = aiDoc ?? scanDoc;

  const siteScansBonus = scanDoc.siteScansBonus ?? 0;
  const aiSuggestionsBonus = aiSource.aiSuggestionsBonus ?? 0;
  const effectiveSiteScansLimit = Math.max(0, siteScansBase + siteScansBonus);
  const effectiveAiLimit = Math.max(0, aiBase + aiSuggestionsBonus);
  const siteScansUsed = scanDoc.siteScansUsed;
  const aiSuggestionsUsed = aiSource.aiSuggestionsUsed;

  return {
    plan: ctx?.plan ?? planLimits.plan,
    planLabel: ctx?.planLabel ?? planLimits.label,
    period: scanPeriod,
    resetAt: scanResetAt,
    scanPeriod,
    scanResetAt,
    siteScansWindow,
    aiPeriod,
    aiResetAt,
    limits: {
      maxPagesPerScan,
      siteScans: effectiveSiteScansLimit,
      siteScansWindow,
      aiSuggestionsPerMonth: effectiveAiLimit,
    },
    used: {
      siteScans: siteScansUsed,
      aiSuggestions: aiSuggestionsUsed,
    },
    remaining: {
      siteScans: Math.max(0, effectiveSiteScansLimit - siteScansUsed),
      aiSuggestions: Math.max(0, effectiveAiLimit - aiSuggestionsUsed),
    },
    bonus: {
      siteScans: siteScansBonus,
      aiSuggestions: aiSuggestionsBonus,
    },
    ...(ctx
      ? {
          allocation: {
            cycleIndex: ctx.cycleIndex,
            cycleStart: ctx.cycleStart,
            cycleEnd: ctx.cycleEnd,
            totalAllocatedMonths: ctx.totalAllocatedMonths,
            totalSiteScansEntitled: ctx.totalSiteScansEntitled,
            totalAiSuggestionsEntitled: ctx.totalAiSuggestionsEntitled,
            upcomingCyclesCount: ctx.upcomingCyclesCount,
            cycles: ctx.cycles,
            historicalCycles: ctx.historicalCycles ?? [],
          },
        }
      : {}),
  };
}

export function shouldRefundScanQuota(params: {
  status: 'completed' | 'failed' | 'cancelled';
  pages?: Array<{ status: string }>;
}): boolean {
  if (params.status === 'failed') return true;
  const pages = params.pages ?? [];
  if (pages.length === 0) return true;
  const actuallyChecked = pages.filter(
    (p) => p.status === 'ok' || p.status === 'redirect' || p.status === 'failed'
  ).length;
  return actuallyChecked === 0;
}
