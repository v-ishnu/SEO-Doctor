import mongoose from 'mongoose';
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
  /** Scan quota period (`YYYY-Www` for free, `YYYY-MM` for Pro/Agency). */
  period: string;
  /** Scan quota reset timestamp ISO string. */
  resetAt: string;
  scanPeriod: string;
  scanResetAt: string;
  siteScansWindow: ScanQuotaWindow;
  /** AI suggestion period (always UTC month `YYYY-MM`). */
  aiPeriod: string;
  /** AI suggestion reset timestamp ISO string (1st of next UTC month). */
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
}

export interface UsageQuotaStore {
  reserve(params: {
    userId: string;
    period: string;
    metric: UsageMetric;
    limit: number;
  }): Promise<{ allowed: boolean; used: number }>;
  refund(params: {
    userId: string;
    period: string;
    metric: UsageMetric;
  }): Promise<void>;
  getUsage(userId: string, period: string): Promise<{ siteScansUsed: number; aiSuggestionsUsed: number }>;
}

/**
 * MongoDB-backed atomic usage quota store.
 *
 * Separate counters per window:
 * - Free site / Chosen-URLs scans use ISO week keys (`YYYY-Www`, Monday 00:00 UTC).
 * - Pro / Agency site / Chosen-URLs scans use UTC month keys (`YYYY-MM`).
 * - AI suggestions for ALL plans always use UTC month keys (`YYYY-MM`).
 *
 * Parallel safety:
 * 1. Ensures `{ userId, period }` exists using `$setOnInsert` (ignoring E11000).
 * 2. Executes a conditional `findOneAndUpdate` matching `[metric]: { $lt: limit }`
 *    with `$inc: { [metric]: 1 }`. MongoDB serializes single-document writes, so
 *    concurrent requests can never exceed `limit`.
 */
export const mongoUsageQuotaStore: UsageQuotaStore = {
  async reserve({ userId, period, metric, limit }) {
    const oid = new mongoose.Types.ObjectId(userId);

    if (limit <= 0) {
      const current = await UsageQuotaModel.findOne({ userId: oid, period }).lean();
      return { allowed: false, used: current?.[metric] ?? 0 };
    }

    try {
      await UsageQuotaModel.updateOne(
        { userId: oid, period },
        { $setOnInsert: { siteScansUsed: 0, aiSuggestionsUsed: 0 } },
        { upsert: true }
      );
    } catch (error) {
      const code = (error as { code?: number } | null)?.code;
      if (code !== 11000) throw error;
    }

    const updated = await UsageQuotaModel.findOneAndUpdate(
      { userId: oid, period, [metric]: { $lt: limit } },
      { $inc: { [metric]: 1 } },
      { new: true }
    ).lean();

    if (!updated) {
      const current = await UsageQuotaModel.findOne({ userId: oid, period }).lean();
      return { allowed: false, used: current?.[metric] ?? limit };
    }

    return { allowed: true, used: updated[metric] };
  },

  async refund({ userId, period, metric }) {
    const oid = new mongoose.Types.ObjectId(userId);
    await UsageQuotaModel.findOneAndUpdate(
      { userId: oid, period, [metric]: { $gt: 0 } },
      { $inc: { [metric]: -1 } }
    );
  },

  async getUsage(userId, period) {
    const oid = new mongoose.Types.ObjectId(userId);
    const doc = await UsageQuotaModel.findOne({ userId: oid, period }).lean();
    return {
      siteScansUsed: doc?.siteScansUsed ?? 0,
      aiSuggestionsUsed: doc?.aiSuggestionsUsed ?? 0,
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
}): Promise<UsageReservationResult> {
  const now = params.now ?? new Date();
  const planLimits = params.limitsOverride ?? getPlanLimits(params.plan);
  const isScanMetric = params.metric === 'siteScansUsed';
  const window: ScanQuotaWindow = isScanMetric ? planLimits.siteScansWindow : 'month';
  const period = isScanMetric
    ? getScanUsagePeriod(planLimits.plan, now)
    : getCurrentUsagePeriod(now);
  const resetAt = isScanMetric
    ? getNextScanResetIso(planLimits.plan, now)
    : getNextUsageResetIso(now);
  const limit = isScanMetric
    ? planLimits.siteScansLimit
    : planLimits.aiSuggestionsPerMonth;
  const store = params.store ?? mongoUsageQuotaStore;

  const outcome = await store.reserve({
    userId: params.userId,
    period,
    metric: params.metric,
    limit,
  });

  return {
    allowed: outcome.allowed,
    used: outcome.used,
    limit,
    remaining: Math.max(0, limit - outcome.used),
    window,
    period,
    resetAt,
  };
}

/** Alias kept for callers already importing `reserveMonthlyQuota`. */
export const reserveMonthlyQuota = reservePlanQuota;

export async function getUserUsageSummary(params: {
  userId: string;
  plan: UserPlan;
  store?: UsageQuotaStore;
  now?: Date;
}): Promise<UsageSummary> {
  const now = params.now ?? new Date();
  const planLimits = getPlanLimits(params.plan);
  const scanPeriod = getScanUsagePeriod(planLimits.plan, now);
  const scanResetAt = getNextScanResetIso(planLimits.plan, now);
  const aiPeriod = getCurrentUsagePeriod(now);
  const aiResetAt = getNextUsageResetIso(now);
  const store = params.store ?? mongoUsageQuotaStore;

  // Read scan period (week for free, month for paid) and AI period (always month) separately.
  const [scanDoc, aiDoc] =
    scanPeriod === aiPeriod
      ? [await store.getUsage(params.userId, scanPeriod), null]
      : await Promise.all([
          store.getUsage(params.userId, scanPeriod),
          store.getUsage(params.userId, aiPeriod),
        ]);
  const siteScansUsed = scanDoc.siteScansUsed;
  const aiSuggestionsUsed = (aiDoc ?? scanDoc).aiSuggestionsUsed;

  return {
    plan: planLimits.plan,
    planLabel: planLimits.label,
    period: scanPeriod,
    resetAt: scanResetAt,
    scanPeriod,
    scanResetAt,
    siteScansWindow: planLimits.siteScansWindow,
    aiPeriod,
    aiResetAt,
    limits: {
      maxPagesPerScan: planLimits.maxPagesPerScan,
      siteScans: planLimits.siteScansLimit,
      siteScansWindow: planLimits.siteScansWindow,
      aiSuggestionsPerMonth: planLimits.aiSuggestionsPerMonth,
    },
    used: {
      siteScans: siteScansUsed,
      aiSuggestions: aiSuggestionsUsed,
    },
    remaining: {
      siteScans: Math.max(0, planLimits.siteScansLimit - siteScansUsed),
      aiSuggestions: Math.max(0, planLimits.aiSuggestionsPerMonth - aiSuggestionsUsed),
    },
  };
}

/**
 * Determines whether a multi-page scan should refund its quota slot.
 * Refunds when:
 * - the scan failed, OR
 * - no pages were checked at all, OR
 * - every page was unverifiable (e.g., all 403/429/5xx/timeouts) or robots-blocked.
 */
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
