import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import { getEnv } from '@/lib/env';
import type { QuotaAllocationDocument } from '@/lib/models/QuotaAllocation';
import { getPlanLimits } from '@/lib/plans';
import {
  addUtcMonths,
  buildMonthlyQuotaCycles,
  computeBillingMonths,
  evaluateQuotaContext,
} from '@/lib/services/quotaAllocations';
import {
  getUserUsageSummary,
  reservePlanQuota,
  type UsageQuotaRecord,
  type UsageQuotaStore,
} from '@/lib/services/usageQuota';

function createMemoryUsageStore(): UsageQuotaStore {
  const rows = new Map<string, Required<UsageQuotaRecord>>();
  const key = (userId: string, period: string) => `${userId}::${period}`;

  return {
    async reserve({ userId, period, metric, limit }) {
      const k = key(userId, period);
      const row = rows.get(k) ?? {
        siteScansUsed: 0,
        aiSuggestionsUsed: 0,
        siteScansBonus: 0,
        aiSuggestionsBonus: 0,
      };
      const bonus = metric === 'siteScansUsed' ? row.siteScansBonus : row.aiSuggestionsBonus;
      const effectiveLimit = Math.max(0, limit + bonus);
      if (row[metric] >= effectiveLimit) {
        rows.set(k, row);
        return { allowed: false, used: row[metric], effectiveLimit };
      }
      row[metric] += 1;
      rows.set(k, row);
      return { allowed: true, used: row[metric], effectiveLimit };
    },
    async refund({ userId, period, metric }) {
      const k = key(userId, period);
      const row = rows.get(k);
      if (row && row[metric] > 0) row[metric] -= 1;
    },
    async getUsage(userId, period) {
      return (
        rows.get(key(userId, period)) ?? {
          siteScansUsed: 0,
          aiSuggestionsUsed: 0,
          siteScansBonus: 0,
          aiSuggestionsBonus: 0,
        }
      );
    },
  };
}

function makeAllocDoc(params: {
  ref: string;
  userId: mongoose.Types.ObjectId;
  subId: string;
  planId: 'pro' | 'agency';
  cycleStart: Date;
  cycleEnd: Date;
  createdAt: Date;
  source?: QuotaAllocationDocument['source'];
}): QuotaAllocationDocument {
  const limits = getPlanLimits(params.planId, getEnv({ NODE_ENV: 'test' }));
  const billingMonths = computeBillingMonths({
    startDate: params.cycleStart,
    endDate: params.cycleEnd,
  });
  const cycles = buildMonthlyQuotaCycles({
    subscriptionId: params.subId,
    cycleStart: params.cycleStart,
    cycleEnd: params.cycleEnd,
    billingMonths,
    limits,
  });
  return {
    _id: new mongoose.Types.ObjectId(),
    allocationRef: params.ref,
    userId: params.userId,
    subscriptionId: params.subId,
    paymentReference: params.ref,
    source: params.source ?? 'btcpay',
    planId: params.planId,
    durationDays: Math.round((params.cycleEnd.getTime() - params.cycleStart.getTime()) / 86_400_000),
    billingMonths,
    cycleStart: params.cycleStart,
    cycleEnd: params.cycleEnd,
    monthlySiteScansQuota: limits.siteScansLimit,
    monthlyAiSuggestionsQuota: limits.aiSuggestionsPerMonth,
    totalSiteScansAllocated: limits.siteScansLimit * billingMonths,
    totalAiSuggestionsAllocated: limits.aiSuggestionsPerMonth * billingMonths,
    cycles,
    note: null,
    allocatedBy: params.userId,
    allocatedByEmail: 'test@seo-doctor',
    createdAt: params.createdAt,
  };
}

describe('Subscription Renewal & Multi-Month Quota Cycles', () => {
  const env = getEnv({ NODE_ENV: 'test' });
  const proLimits = getPlanLimits('pro', env);
  const agencyLimits = getPlanLimits('agency', env);
  const freeLimits = getPlanLimits('free', env);

  it('adds calendar months accurately including month-end clamping', () => {
    expect(addUtcMonths(new Date('2027-01-23T00:00:00.000Z'), 3).toISOString()).toBe(
      '2027-04-23T00:00:00.000Z'
    );
    expect(addUtcMonths(new Date('2027-01-31T00:00:00.000Z'), 1).toISOString()).toBe(
      '2027-02-28T00:00:00.000Z'
    );
    expect(
      computeBillingMonths({
        startDate: new Date('2027-01-23T00:00:00.000Z'),
        endDate: new Date('2027-04-23T00:00:00.000Z'),
      })
    ).toBe(3);
    expect(
      computeBillingMonths({
        startDate: new Date('2027-01-01T00:00:00.000Z'),
        endDate: new Date('2028-01-01T00:00:00.000Z'),
      })
    ).toBe(12);
  });

  it('1-month and 3-month purchases allocate exact monthly cycles from plan config (no hardcoding)', () => {
    const uid = new mongoose.Types.ObjectId();
    const start = new Date('2027-01-23T00:00:00.000Z');
    const oneMo = makeAllocDoc({
      ref: 'm1',
      userId: uid,
      subId: 'SUB-1',
      planId: 'pro',
      cycleStart: start,
      cycleEnd: addUtcMonths(start, 1),
      createdAt: start,
    });
    expect(oneMo.billingMonths).toBe(1);
    expect(oneMo.cycles).toHaveLength(1);
    expect(oneMo.totalSiteScansAllocated).toBe(proLimits.siteScansLimit);
    expect(oneMo.totalAiSuggestionsAllocated).toBe(proLimits.aiSuggestionsPerMonth);

    const threeMo = makeAllocDoc({
      ref: 'm3',
      userId: uid,
      subId: 'SUB-1',
      planId: 'pro',
      cycleStart: start,
      cycleEnd: addUtcMonths(start, 3),
      createdAt: start,
    });
    expect(threeMo.billingMonths).toBe(3);
    expect(threeMo.cycles).toHaveLength(3);
    expect(threeMo.totalSiteScansAllocated).toBe(proLimits.siteScansLimit * 3);
    expect(threeMo.totalAiSuggestionsAllocated).toBe(proLimits.aiSuggestionsPerMonth * 3);
    // Each monthly cycle receives its own unique period key so unused quota never carries over
    expect(new Set(threeMo.cycles.map((c) => c.periodKey)).size).toBe(3);
  });

  it('active 3-month renewal extends from current expiry and resets quota cleanly at each monthly boundary', async () => {
    const uid = new mongoose.Types.ObjectId();
    const store = createMemoryUsageStore();

    // Initial 1-month Pro subscription: Dec 23 -> Jan 23
    const initial = makeAllocDoc({
      ref: 'pay_init',
      userId: uid,
      subId: 'SUB-RENEW',
      planId: 'pro',
      cycleStart: new Date('2026-12-23T00:00:00.000Z'),
      cycleEnd: new Date('2027-01-23T00:00:00.000Z'),
      createdAt: new Date('2026-12-23T00:00:00.000Z'),
    });

    // Active user renews for 3 months starting at existing expiry: Jan 23 -> Apr 23
    const renewal = makeAllocDoc({
      ref: 'pay_renew_3m',
      userId: uid,
      subId: 'SUB-RENEW',
      planId: 'pro',
      cycleStart: new Date('2027-01-23T00:00:00.000Z'),
      cycleEnd: new Date('2027-04-23T00:00:00.000Z'),
      createdAt: new Date('2027-01-05T00:00:00.000Z'),
    });

    // Exhaust initial month's scan quota on Jan 10
    const jan10 = new Date('2027-01-10T00:00:00.000Z');
    const ctxJan10 = evaluateQuotaContext({
      effectivePlan: 'pro',
      subscriptionEndDate: renewal.cycleEnd,
      allocations: [initial, renewal],
      now: jan10,
      limitsOverride: proLimits,
    });
    expect(ctxJan10.totalAllocatedMonths).toBe(4);
    expect(ctxJan10.totalSiteScansEntitled).toBe(proLimits.siteScansLimit * 4);
    expect(ctxJan10.upcomingCyclesCount).toBe(3);

    for (let i = 0; i < proLimits.siteScansLimit; i++) {
      const r = await reservePlanQuota({
        userId: uid.toString(),
        plan: 'pro',
        metric: 'siteScansUsed',
        store,
        quotaContext: ctxJan10,
        now: jan10,
      });
      expect(r.allowed).toBe(true);
    }
    // Exhausted in cycle 1
    const blocked = await reservePlanQuota({
      userId: uid.toString(),
      plan: 'pro',
      metric: 'siteScansUsed',
      store,
      quotaContext: ctxJan10,
      now: jan10,
    });
    expect(blocked.allowed).toBe(false);

    // Renewal Month 1 (Jan 25) gets FULL fresh monthly quota
    const jan25 = new Date('2027-01-25T00:00:00.000Z');
    const ctxJan25 = evaluateQuotaContext({
      effectivePlan: 'pro',
      subscriptionEndDate: renewal.cycleEnd,
      allocations: [initial, renewal],
      now: jan25,
      limitsOverride: proLimits,
    });
    expect(ctxJan25.scanPeriod).not.toBe(ctxJan10.scanPeriod);
    const summaryJan25 = await getUserUsageSummary({
      userId: uid.toString(),
      plan: 'pro',
      store,
      quotaContext: ctxJan25,
      now: jan25,
    });
    expect(summaryJan25.remaining.siteScans).toBe(proLimits.siteScansLimit);
    expect(summaryJan25.used.siteScans).toBe(0);

    // Separate tools track separate counters (AI suggestions unaffected by scan consumption)
    expect(summaryJan25.remaining.aiSuggestions).toBe(proLimits.aiSuggestionsPerMonth);
    await reservePlanQuota({
      userId: uid.toString(),
      plan: 'pro',
      metric: 'aiSuggestionsUsed',
      store,
      quotaContext: ctxJan25,
      now: jan25,
    });
    const afterAi = await getUserUsageSummary({
      userId: uid.toString(),
      plan: 'pro',
      store,
      quotaContext: ctxJan25,
      now: jan25,
    });
    expect(afterAi.used.aiSuggestions).toBe(1);
    expect(afterAi.used.siteScans).toBe(0);

    // Renewal Month 2 (Feb 25) and Month 3 (Mar 25) each get fresh full quota
    const feb25 = new Date('2027-02-25T00:00:00.000Z');
    const mar25 = new Date('2027-03-25T00:00:00.000Z');
    const ctxFeb = evaluateQuotaContext({
      effectivePlan: 'pro',
      subscriptionEndDate: renewal.cycleEnd,
      allocations: [initial, renewal],
      now: feb25,
      limitsOverride: proLimits,
    });
    const ctxMar = evaluateQuotaContext({
      effectivePlan: 'pro',
      subscriptionEndDate: renewal.cycleEnd,
      allocations: [initial, renewal],
      now: mar25,
      limitsOverride: proLimits,
    });
    expect(new Set([ctxJan25.scanPeriod, ctxFeb.scanPeriod, ctxMar.scanPeriod]).size).toBe(3);
  });

  it('handles expired subscription renewal, upgrade, downgrade, and expiration blocking premium quota', async () => {
    const uid = new mongoose.Types.ObjectId();
    const store = createMemoryUsageStore();

    // Expired subscription falls back strictly to Free quota
    const expiredCtx = evaluateQuotaContext({
      effectivePlan: 'free',
      subscriptionEndDate: null,
      allocations: [],
      now: new Date('2027-02-01T00:00:00.000Z'),
      limitsOverride: freeLimits,
    });
    expect(expiredCtx.plan).toBe('free');
    expect(expiredCtx.siteScansLimit).toBe(freeLimits.siteScansLimit);
    expect(expiredCtx.siteScansWindow).toBe('week');

    // Expired user renews for 3 months starting Feb 1 -> May 1 (fresh period key!)
    const freshRenewal = makeAllocDoc({
      ref: 'pay_expired_renew',
      userId: uid,
      subId: 'SUB-EXP',
      planId: 'pro',
      cycleStart: new Date('2027-02-01T00:00:00.000Z'),
      cycleEnd: new Date('2027-05-01T00:00:00.000Z'),
      createdAt: new Date('2027-02-01T00:00:00.000Z'),
    });
    const feb2 = new Date('2027-02-02T00:00:00.000Z');
    const ctxRenewed = evaluateQuotaContext({
      effectivePlan: 'pro',
      subscriptionEndDate: freshRenewal.cycleEnd,
      allocations: [freshRenewal],
      now: feb2,
      limitsOverride: proLimits,
    });
    expect(ctxRenewed.totalAllocatedMonths).toBe(3);
    expect(ctxRenewed.siteScansLimit).toBe(proLimits.siteScansLimit);

    // Upgrade Pro -> Agency immediately reflects Agency limits
    const upgradeAlloc = makeAllocDoc({
      ref: 'pay_upgrade',
      userId: uid,
      subId: 'SUB-EXP',
      planId: 'agency',
      cycleStart: new Date('2027-02-10T00:00:00.000Z'),
      cycleEnd: new Date('2027-05-10T00:00:00.000Z'),
      createdAt: new Date('2027-02-10T00:00:00.000Z'),
      source: 'admin_change',
    });
    const feb15 = new Date('2027-02-15T00:00:00.000Z');
    const ctxUpgraded = evaluateQuotaContext({
      effectivePlan: 'agency',
      subscriptionEndDate: upgradeAlloc.cycleEnd,
      allocations: [freshRenewal, upgradeAlloc],
      now: feb15,
      limitsOverride: agencyLimits,
    });
    expect(ctxUpgraded.siteScansLimit).toBe(agencyLimits.siteScansLimit);
    expect(ctxUpgraded.aiSuggestionsLimit).toBe(agencyLimits.aiSuggestionsPerMonth);
    expect(ctxUpgraded.scanPeriod).toBe(upgradeAlloc.cycles[0]!.periodKey);

    // Downgrade Agency -> Pro enforces Pro cap cleanly
    const ctxDowngraded = evaluateQuotaContext({
      effectivePlan: 'pro',
      subscriptionEndDate: upgradeAlloc.cycleEnd,
      allocations: [freshRenewal, upgradeAlloc],
      now: feb15,
      limitsOverride: proLimits,
    });
    expect(ctxDowngraded.siteScansLimit).toBe(proLimits.siteScansLimit);
    const downSummary = await getUserUsageSummary({
      userId: uid.toString(),
      plan: 'pro',
      store,
      quotaContext: ctxDowngraded,
      now: feb15,
    });
    expect(downSummary.limits.siteScans).toBe(proLimits.siteScansLimit);
  });
});
