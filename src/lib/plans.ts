import { getEnv, type AppEnv } from '@/lib/env';

export type UserPlan = 'free' | 'pro' | 'agency';
export type PaidPlan = 'pro' | 'agency';
export type PassDuration = '30d' | '1y';
export type ScanQuotaWindow = 'week' | 'month';

export const USER_PLANS: readonly UserPlan[] = ['free', 'pro', 'agency'];
export const PAID_PLANS: readonly PaidPlan[] = ['pro', 'agency'];
export const PASS_DURATIONS: readonly PassDuration[] = ['30d', '1y'];

export interface PlanLimits {
  plan: UserPlan;
  label: string;
  /** Maximum pages crawled per site/chosen-URLs scan. */
  maxPagesPerScan: number;
  /** Combined cap for site + chosen-URLs scans within `siteScansWindow`. */
  siteScansLimit: number;
  /** Free resets weekly (ISO week, Monday 00:00 UTC); Pro/Agency reset monthly (UTC). */
  siteScansWindow: ScanQuotaWindow;
  /** Monthly cap for AI fix suggestions across ALL plans (cache hits do not count). */
  aiSuggestionsPerMonth: number;
  /** Monthly cap for Content SEO Analyzer (0 on Free; paid plans only). */
  contentAnalysesPerMonth?: number;
}

export interface PassOffer {
  plan: PaidPlan;
  label: string;
  duration: PassDuration;
  durationLabel: string;
  durationDays: number;
  amountInr: number;
  currency: 'INR';
}

export function normalizeUserPlan(raw: unknown): UserPlan {
  if (raw === 'pro' || raw === 'agency' || raw === 'free') {
    return raw;
  }
  return 'free';
}

/**
 * Returns the user's effective plan at `now` using strict UTC timestamp math:
 * - `now < planExpiresAt` => active paid plan
 * - `now >= planExpiresAt` => expired (`free`)
 * - Missing or invalid `planExpiresAt` on a paid plan => expired (`free`); NEVER unlimited access.
 */
export function getEffectiveUserPlan(
  user: { plan?: unknown; planExpiresAt?: Date | string | null } | null | undefined,
  now: Date = new Date()
): { plan: UserPlan; expired: boolean; planExpiresAt: Date | null } {
  const basePlan = normalizeUserPlan(user?.plan);
  const rawExpiry = user?.planExpiresAt;
  const planExpiresAt =
    rawExpiry instanceof Date
      ? Number.isFinite(rawExpiry.getTime())
        ? rawExpiry
        : null
      : typeof rawExpiry === 'string' && rawExpiry.trim()
        ? (() => {
            const parsed = new Date(rawExpiry);
            return Number.isFinite(parsed.getTime()) ? parsed : null;
          })()
        : null;

  if (basePlan === 'free') {
    return { plan: 'free', expired: false, planExpiresAt: null };
  }

  // Fail closed: a paid plan without a valid UTC expiration timestamp must not grant unlimited access.
  if (!planExpiresAt || now.getTime() >= planExpiresAt.getTime()) {
    return { plan: 'free', expired: true, planExpiresAt };
  }

  return { plan: basePlan, expired: false, planExpiresAt };
}

type PlanEnv = Pick<
  AppEnv,
  | 'CRAWL_MAX_PAGES_LIMIT'
  | 'PLAN_FREE_MAX_PAGES'
  | 'PLAN_FREE_SITE_SCANS_PER_WEEK'
  | 'PLAN_FREE_AI_SUGGESTIONS_PER_MONTH'
  | 'PLAN_PRO_MAX_PAGES'
  | 'PLAN_PRO_SITE_SCANS_PER_MONTH'
  | 'PLAN_PRO_AI_SUGGESTIONS_PER_MONTH'
  | 'PLAN_AGENCY_MAX_PAGES'
  | 'PLAN_AGENCY_SITE_SCANS_PER_MONTH'
  | 'PLAN_AGENCY_AI_SUGGESTIONS_PER_MONTH'
  | 'PLAN_FREE_CONTENT_ANALYSES_PER_MONTH'
  | 'PLAN_PRO_CONTENT_ANALYSES_PER_MONTH'
  | 'PLAN_AGENCY_CONTENT_ANALYSES_PER_MONTH'
>;

type PriceEnv = Pick<
  AppEnv,
  | 'PLAN_PRO_PRICE_30D_INR'
  | 'PLAN_PRO_PRICE_1Y_INR'
  | 'PLAN_AGENCY_PRICE_30D_INR'
  | 'PLAN_AGENCY_PRICE_1Y_INR'
>;

/**
 * Single source of truth for plan limits. Every value comes from environment
 * variables (with defaults matching the product spec).
 */
export function getPlanLimits(plan: UserPlan, env?: PlanEnv): PlanLimits {
  const e = env ?? getEnv();
  const base: Record<UserPlan, PlanLimits> = {
    free: {
      plan: 'free',
      label: 'Free',
      maxPagesPerScan: e.PLAN_FREE_MAX_PAGES,
      siteScansLimit: e.PLAN_FREE_SITE_SCANS_PER_WEEK,
      siteScansWindow: 'week',
      aiSuggestionsPerMonth: e.PLAN_FREE_AI_SUGGESTIONS_PER_MONTH,
      contentAnalysesPerMonth: e.PLAN_FREE_CONTENT_ANALYSES_PER_MONTH,
    },
    pro: {
      plan: 'pro',
      label: 'Pro',
      maxPagesPerScan: e.PLAN_PRO_MAX_PAGES,
      siteScansLimit: e.PLAN_PRO_SITE_SCANS_PER_MONTH,
      siteScansWindow: 'month',
      aiSuggestionsPerMonth: e.PLAN_PRO_AI_SUGGESTIONS_PER_MONTH,
      contentAnalysesPerMonth: e.PLAN_PRO_CONTENT_ANALYSES_PER_MONTH,
    },
    agency: {
      plan: 'agency',
      label: 'Agency',
      maxPagesPerScan: e.PLAN_AGENCY_MAX_PAGES,
      siteScansLimit: e.PLAN_AGENCY_SITE_SCANS_PER_MONTH,
      siteScansWindow: 'month',
      aiSuggestionsPerMonth: e.PLAN_AGENCY_AI_SUGGESTIONS_PER_MONTH,
      contentAnalysesPerMonth: e.PLAN_AGENCY_CONTENT_ANALYSES_PER_MONTH,
    },
  };

  const limits = base[normalizeUserPlan(plan)];
  // Optional operator ceiling (0 or unset = plan limit applies as configured).
  const serverCap = e.CRAWL_MAX_PAGES_LIMIT ?? 0;
  return {
    ...limits,
    maxPagesPerScan:
      serverCap > 0 ? Math.min(limits.maxPagesPerScan, serverCap) : limits.maxPagesPerScan,
  };
}

/**
 * Paid-plan gate for Content SEO Analyzer.
 * Free users are unconditionally excluded regardless of env defaults.
 */
export function isContentAnalyzerEligible(
  effectivePlan: UserPlan,
  limits?: Pick<PlanLimits, 'contentAnalysesPerMonth'>
): boolean {
  if (effectivePlan === 'free') return false;
  const resolved = limits ?? getPlanLimits(effectivePlan);
  return (resolved.contentAnalysesPerMonth ?? 0) > 0;
}

/**
 * Single source of truth for prepaid pass prices in INR (server-side only).
 */
export function getPassOffer(plan: PaidPlan, duration: PassDuration, env?: PriceEnv): PassOffer {
  const e = env ?? getEnv();
  const durationDays = duration === '1y' ? 365 : 30;
  const durationLabel = duration === '1y' ? '1 year (365 days)' : '30 days';
  const label = plan === 'agency' ? 'Agency' : 'Pro';
  const amountInr =
    plan === 'pro'
      ? duration === '1y'
        ? e.PLAN_PRO_PRICE_1Y_INR
        : e.PLAN_PRO_PRICE_30D_INR
      : duration === '1y'
        ? e.PLAN_AGENCY_PRICE_1Y_INR
        : e.PLAN_AGENCY_PRICE_30D_INR;

  return {
    plan,
    label,
    duration,
    durationLabel,
    durationDays,
    amountInr,
    currency: 'INR',
  };
}

export function getAllPassOffers(env?: PriceEnv): PassOffer[] {
  const e = env ?? getEnv();
  return [
    getPassOffer('pro', '30d', e),
    getPassOffer('pro', '1y', e),
    getPassOffer('agency', '30d', e),
    getPassOffer('agency', '1y', e),
  ];
}

/** UTC monthly key (`YYYY-MM`). Used for Pro/Agency site scans and ALL AI suggestions. */
export function getCurrentUsagePeriod(now: Date = new Date()): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

/** Next UTC month reset timestamp (1st of next month at 00:00:00.000 UTC). */
export function getNextUsageResetIso(now: Date = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 0, 0, 0)).toISOString();
}

/**
 * ISO-8601 week key (`YYYY-Www`, Monday 00:00 UTC start) using the Thursday
 * rule so New Year boundaries always carry the correct ISO week-numbering year.
 */
export function getIsoWeekPeriod(now: Date = new Date()): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const dayNum = d.getUTCDay() || 7; // Mon=1 .. Sun=7
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/** Next Monday at 00:00:00.000 UTC. */
export function getNextIsoWeekResetIso(now: Date = new Date()): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const dayNum = d.getUTCDay() || 7; // Mon=1 .. Sun=7
  d.setUTCDate(d.getUTCDate() + (8 - dayNum));
  return d.toISOString();
}

/** Period key for site / Chosen-URLs scans based on the plan's window. */
export function getScanUsagePeriod(plan: UserPlan, now: Date = new Date()): string {
  return normalizeUserPlan(plan) === 'free'
    ? getIsoWeekPeriod(now)
    : getCurrentUsagePeriod(now);
}

/** Reset timestamp ISO string for site / Chosen-URLs scans based on the plan's window. */
export function getNextScanResetIso(plan: UserPlan, now: Date = new Date()): string {
  return normalizeUserPlan(plan) === 'free'
    ? getNextIsoWeekResetIso(now)
    : getNextUsageResetIso(now);
}
