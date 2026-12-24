import { describe, expect, it } from 'vitest';
import { getEnv } from '@/lib/env';
import {
  getIsoWeekPeriod,
  getNextIsoWeekResetIso,
  getNextScanResetIso,
  getPlanLimits,
  getScanUsagePeriod,
} from '@/lib/plans';
import {
  getUserUsageSummary,
  reservePlanQuota,
  type UsageMetric,
  type UsageQuotaStore,
} from '@/lib/services/usageQuota';

function createMemoryStore(): {
  store: UsageQuotaStore;
  raw: Map<string, { siteScansUsed: number; aiSuggestionsUsed: number }>;
} {
  const raw = new Map<string, { siteScansUsed: number; aiSuggestionsUsed: number }>();
  const keyOf = (userId: string, period: string) => `${userId}:${period}`;
  return {
    raw,
    store: {
      async reserve({ userId, period, metric, limit }) {
        const k = keyOf(userId, period);
        const doc = raw.get(k) ?? { siteScansUsed: 0, aiSuggestionsUsed: 0 };
        if (doc[metric] >= limit) {
          return { allowed: false, used: doc[metric] };
        }
        doc[metric] += 1;
        raw.set(k, doc);
        return { allowed: true, used: doc[metric] };
      },
      async refund({ userId, period, metric }: { userId: string; period: string; metric: UsageMetric }) {
        const k = keyOf(userId, period);
        const doc = raw.get(k);
        if (doc && doc[metric] > 0) doc[metric] -= 1;
      },
      async getUsage(userId, period) {
        return raw.get(keyOf(userId, period)) ?? { siteScansUsed: 0, aiSuggestionsUsed: 0 };
      },
    },
  };
}

describe('free plan weekly site-scan quota (ISO weeks, Monday 00:00 UTC)', () => {
  it('reads PLAN_FREE_SITE_SCANS_PER_WEEK and keeps Pro/Agency and AI monthly', () => {
    const env = getEnv({ NODE_ENV: 'test', PLAN_FREE_SITE_SCANS_PER_WEEK: '4' });
    expect(getPlanLimits('free', env)).toMatchObject({
      siteScansLimit: 4,
      siteScansWindow: 'week',
      aiSuggestionsPerMonth: 5,
    });
    expect(getPlanLimits('pro', env)).toMatchObject({
      siteScansLimit: 30,
      siteScansWindow: 'month',
      aiSuggestionsPerMonth: 100,
    });
    expect(getPlanLimits('agency', env)).toMatchObject({
      siteScansLimit: 200,
      siteScansWindow: 'month',
      aiSuggestionsPerMonth: 500,
    });
  });

  it('computes accurate ISO week keys and Monday 00:00 UTC reset across year boundaries', () => {
    // Normal week: Mon 2026-12-21 .. Sun 2026-12-27 -> 2026-W52, resets Mon 2026-12-28 00:00 UTC
    expect(getIsoWeekPeriod(new Date('2026-12-21T00:00:00.000Z'))).toBe('2026-W52');
    expect(getIsoWeekPeriod(new Date('2026-12-23T15:30:00.000Z'))).toBe('2026-W52');
    expect(getIsoWeekPeriod(new Date('2026-12-27T23:59:59.999Z'))).toBe('2026-W52');
    expect(getNextIsoWeekResetIso(new Date('2026-12-21T00:00:00.000Z'))).toBe('2026-12-28T00:00:00.000Z');
    expect(getNextIsoWeekResetIso(new Date('2026-12-23T15:30:00.000Z'))).toBe('2026-12-28T00:00:00.000Z');
    expect(getNextIsoWeekResetIso(new Date('2026-12-27T23:59:59.999Z'))).toBe('2026-12-28T00:00:00.000Z');

    // New week starts Monday 00:00:00.000 UTC
    expect(getIsoWeekPeriod(new Date('2026-12-28T00:00:00.000Z'))).toBe('2026-W53');

    // New Year boundaries (ISO week-numbering year differs from calendar year!)
    expect(getIsoWeekPeriod(new Date('2026-12-31T12:00:00.000Z'))).toBe('2026-W53');
    expect(getIsoWeekPeriod(new Date('2027-01-01T00:00:00.000Z'))).toBe('2026-W53');
    expect(getIsoWeekPeriod(new Date('2027-01-03T23:59:59.000Z'))).toBe('2026-W53');
    expect(getIsoWeekPeriod(new Date('2027-01-04T00:00:00.000Z'))).toBe('2027-W01');

    // Dec 30, 2024 (Monday) already belongs to 2025-W01!
    expect(getIsoWeekPeriod(new Date('2024-12-30T00:00:00.000Z'))).toBe('2025-W01');
    expect(getIsoWeekPeriod(new Date('2025-01-01T00:00:00.000Z'))).toBe('2025-W01');

    // Paid plan uses UTC month window
    expect(getScanUsagePeriod('pro', new Date('2026-12-23T12:00:00.000Z'))).toBe('2026-12');
    expect(getNextScanResetIso('pro', new Date('2026-12-23T12:00:00.000Z'))).toBe('2027-01-01T00:00:00.000Z');
  });

  it('enforces 3/week atomically under parallel requests and resets next Monday 00:00 UTC', async () => {
    const { store } = createMemoryStore();
    const sunday = new Date('2026-12-27T23:59:00.000Z'); // 2026-W52
    const monday = new Date('2026-12-28T00:00:00.000Z'); // 2026-W53

    const burst = await Promise.all(
      Array.from({ length: 10 }, () =>
        reservePlanQuota({ userId: 'u1', plan: 'free', metric: 'siteScansUsed', store, now: sunday })
      )
    );
    expect(burst.filter((r) => r.allowed)).toHaveLength(3);
    expect(burst.filter((r) => !r.allowed)).toHaveLength(7);
    expect(burst[0]?.period).toBe('2026-W52');
    expect(burst[0]?.window).toBe('week');
    expect(burst[0]?.resetAt).toBe('2026-12-28T00:00:00.000Z');

    // 1 minute later (Monday 00:00 UTC): fresh week allows scans again!
    const nextWeek = await reservePlanQuota({
      userId: 'u1',
      plan: 'free',
      metric: 'siteScansUsed',
      store,
      now: monday,
    });
    expect(nextWeek.allowed).toBe(true);
    expect(nextWeek.period).toBe('2026-W53');
    expect(nextWeek.remaining).toBe(2);
  });

  it('keeps scan week and AI month counters strictly separate and refunds to original period', async () => {
    const { store } = createMemoryStore();
    const wed = new Date('2026-12-23T10:00:00.000Z'); // week 2026-W52, month 2026-12

    const scan1 = await reservePlanQuota({ userId: 'u2', plan: 'free', metric: 'siteScansUsed', store, now: wed });
    const ai1 = await reservePlanQuota({ userId: 'u2', plan: 'free', metric: 'aiSuggestionsUsed', store, now: wed });
    expect(scan1.period).toBe('2026-W52');
    expect(ai1.period).toBe('2026-12');

    const summary = await getUserUsageSummary({ userId: 'u2', plan: 'free', store, now: wed });
    expect(summary.scanPeriod).toBe('2026-W52');
    expect(summary.aiPeriod).toBe('2026-12');
    expect(summary.siteScansWindow).toBe('week');
    expect(summary.used).toEqual({ siteScans: 1, aiSuggestions: 1 });
    expect(summary.remaining).toEqual({ siteScans: 2, aiSuggestions: 4 });

    // Refund scan1 to its ORIGINAL period (2026-W52) even after crossing into 2026-W53!
    await store.refund({ userId: 'u2', period: scan1.period, metric: 'siteScansUsed' });
    const afterRefund = await getUserUsageSummary({ userId: 'u2', plan: 'free', store, now: wed });
    expect(afterRefund.used.siteScans).toBe(0);
    expect(afterRefund.used.aiSuggestions).toBe(1); // AI monthly counter untouched!
  });

  it('isolates counters cleanly when switching between free and paid plans', async () => {
    const { store } = createMemoryStore();
    const now = new Date('2026-12-23T10:00:00.000Z'); // 2026-W52 / 2026-12

    // Exhaust all 3 Free weekly scans
    for (let i = 0; i < 3; i += 1) {
      expect((await reservePlanQuota({ userId: 'u3', plan: 'free', metric: 'siteScansUsed', store, now })).allowed).toBe(true);
    }
    expect((await reservePlanQuota({ userId: 'u3', plan: 'free', metric: 'siteScansUsed', store, now })).allowed).toBe(false);

    // Upgrade to Pro -> monthly counter is independent & starts at 0!
    const proScan = await reservePlanQuota({ userId: 'u3', plan: 'pro', metric: 'siteScansUsed', store, now });
    expect(proScan.allowed).toBe(true);
    expect(proScan.period).toBe('2026-12');
    expect(proScan.window).toBe('month');
    expect(proScan.remaining).toBe(29);

    // AI suggestion charged while Pro still shares the same monthly AI counter
    await reservePlanQuota({ userId: 'u3', plan: 'pro', metric: 'aiSuggestionsUsed', store, now });

    // Revert to Free same week -> Free weekly scan limit (3/3) is still remembered,
    // while Pro's 1 monthly scan did NOT touch Free's weekly counter.
    const freeSummary = await getUserUsageSummary({ userId: 'u3', plan: 'free', store, now });
    expect(freeSummary.used.siteScans).toBe(3);
    expect(freeSummary.remaining.siteScans).toBe(0);
    expect(freeSummary.used.aiSuggestions).toBe(1);
    expect(freeSummary.remaining.aiSuggestions).toBe(4);
  });
});
