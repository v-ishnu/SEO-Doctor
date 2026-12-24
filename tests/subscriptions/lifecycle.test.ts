import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AdminAuditLogModel } from '@/lib/models/AdminAuditLog';
import { ManualPaymentModel } from '@/lib/models/ManualPayment';
import { MonthlyQuotaCycleModel } from '@/lib/models/MonthlyQuotaCycle';
import { NotificationModel } from '@/lib/models/Notification';
import { QuotaAllocationModel } from '@/lib/models/QuotaAllocation';
import { SubscriptionModel } from '@/lib/models/Subscription';
import { SubscriptionHistoryModel } from '@/lib/models/SubscriptionHistory';
import { UsageQuotaModel } from '@/lib/models/UsageQuota';
import { UserModel } from '@/lib/models/User';
import { getEffectiveUserPlan } from '@/lib/plans';
import { assignOrManageSubscription } from '@/lib/services/manualPayments';
import {
  adjustUserCurrentQuota,
  reconcileMonthlyQuotaCycles,
  resolveUserQuotaContext,
} from '@/lib/services/quotaAllocations';
import {
  evaluateSubscriptionState,
  getUserSubscriptionSnapshot,
  reconcileExpiredSubscriptions,
  validateSubscriptionEntitlement,
} from '@/lib/services/subscriptions';
import { getUserUsageSummary, reservePlanQuota } from '@/lib/services/usageQuota';
import {
  formatReadableUtcDate,
  getRemainingDaysInfo,
  isSubscriptionExpiredAt,
} from '@/lib/subscriptions/dates';

describe('Subscription UTC date utilities & lifecycle evaluation', () => {
  it('handles UTC formatting, midnight boundaries, and never produces negative remaining days', () => {
    const now = new Date('2026-12-24T23:59:00.000Z');

    expect(formatReadableUtcDate('2027-01-15T00:00:00.000Z')).toBe('15 January 2027');

    // 30 days remaining
    const d30 = getRemainingDaysInfo('2027-01-23T12:00:00.000Z', now);
    expect(d30.expired).toBe(false);
    expect(d30.daysRemaining).toBe(30);
    expect(d30.label).toBe('30 days remaining.');

    // Expiring tomorrow
    const tomorrow = getRemainingDaysInfo('2026-12-25T10:00:00.000Z', now);
    expect(tomorrow.expired).toBe(false);
    expect(tomorrow.daysRemaining).toBe(1);
    expect(tomorrow.label).toBe('1 day remaining.');

    // Expires today (2 minutes left before midnight UTC)
    const today = getRemainingDaysInfo('2026-12-24T23:59:59.000Z', now);
    expect(today.expired).toBe(false);
    expect(today.daysRemaining).toBe(0);
    expect(today.label).toBe('Expires today.');

    // Exact boundary: currentTime === endDate => EXPIRED
    expect(isSubscriptionExpiredAt('2026-12-24T23:59:00.000Z', now)).toBe(true);
    expect(isSubscriptionExpiredAt('2026-12-24T23:59:01.000Z', now)).toBe(false);

    // Expired 3 days ago (no negative remaining days!)
    const past3 = getRemainingDaysInfo('2026-12-21T12:00:00.000Z', now);
    expect(past3.expired).toBe(true);
    expect(past3.daysRemaining).toBe(0);
    expect(past3.daysSinceExpiry).toBe(3);
    expect(past3.label).toBe('Expired 3 days ago.');
  });

  it('fails closed for missing or invalid expiration dates on paid plans', () => {
    const now = new Date('2026-12-24T12:00:00.000Z');

    expect(getEffectiveUserPlan({ plan: 'pro', planExpiresAt: null }, now)).toMatchObject({
      plan: 'free',
      expired: true,
    });
    expect(getEffectiveUserPlan({ plan: 'agency', planExpiresAt: 'not-a-date' }, now)).toMatchObject({
      plan: 'free',
      expired: true,
    });

    const missingEnd = evaluateSubscriptionState(
      { userId: 'u1', planId: 'pro', status: 'ACTIVE', endDate: null },
      now
    );
    expect(missingEnd.status).toBe('EXPIRED');
    expect(missingEnd.effectivePlan).toBe('free');
    expect(missingEnd.isActive).toBe(false);
  });

  it('enforces all lifecycle statuses accurately (PENDING, ACTIVE, EXPIRED, CANCELLED, REVOKED)', () => {
    const now = new Date('2026-12-24T12:00:00.000Z');
    const future = new Date('2027-01-23T12:00:00.000Z');
    const past = new Date('2026-12-20T12:00:00.000Z');

    // New user without subscription
    const free = evaluateSubscriptionState({ userId: 'u0', planId: 'free' }, now);
    expect(free.effectivePlan).toBe('free');
    expect(free.status).toBe('ACTIVE');
    expect(free.isActive).toBe(false);

    // Pending (future start date)
    const pending = evaluateSubscriptionState(
      { userId: 'u1', planId: 'pro', status: 'ACTIVE', startDate: future, endDate: new Date('2027-02-23T12:00:00.000Z') },
      now
    );
    expect(pending.status).toBe('PENDING');
    expect(pending.effectivePlan).toBe('free');
    expect(pending.isActive).toBe(false);

    // Active
    const active = evaluateSubscriptionState(
      { userId: 'u2', planId: 'pro', status: 'ACTIVE', startDate: past, endDate: future },
      now
    );
    expect(active.status).toBe('ACTIVE');
    expect(active.effectivePlan).toBe('pro');
    expect(active.isActive).toBe(true);
    expect(active.remainingDays).toBe(30);

    // Expired
    const expired = evaluateSubscriptionState(
      { userId: 'u3', planId: 'agency', status: 'ACTIVE', startDate: new Date('2026-11-01T00:00:00Z'), endDate: past },
      now
    );
    expect(expired.status).toBe('EXPIRED');
    expect(expired.effectivePlan).toBe('free');
    expect(expired.planId).toBe('agency'); // historical plan preserved!

    // Cancelled
    const cancelled = evaluateSubscriptionState(
      { userId: 'u4', planId: 'pro', status: 'CANCELLED', startDate: past, endDate: future },
      now
    );
    expect(cancelled.status).toBe('CANCELLED');
    expect(cancelled.effectivePlan).toBe('free');
    expect(cancelled.isActive).toBe(false);

    // Revoked
    const revoked = evaluateSubscriptionState(
      { userId: 'u5', planId: 'agency', status: 'REVOKED', startDate: past, endDate: future },
      now
    );
    expect(revoked.status).toBe('REVOKED');
    expect(revoked.effectivePlan).toBe('free');
    expect(revoked.isActive).toBe(false);
  });
});

const mongoUri = process.env.MONGODB_URI;
const describeWithMongo = mongoUri ? describe : describe.skip;

describeWithMongo('Subscription DB reconciliation, extend policy, and entitlement checks', () => {
  let adminId: string;
  let userId: string;
  const userIds: mongoose.Types.ObjectId[] = [];

  beforeAll(async () => {
    await mongoose.connect(mongoUri!);
    await SubscriptionModel.init();
    const admin = await UserModel.create({
      name: 'Lifecycle Admin',
      email: `sub-admin-${Date.now()}@example.invalid`,
      role: 'admin',
      plan: 'free',
    });
    const user = await UserModel.create({
      name: 'Lifecycle User',
      email: `sub-user-${Date.now()}@example.invalid`,
      role: 'user',
      plan: 'free',
    });
    adminId = admin._id.toString();
    userId = user._id.toString();
    userIds.push(admin._id, user._id);
  });

  afterAll(async () => {
    await SubscriptionModel.deleteMany({ userId: { $in: userIds } });
    await SubscriptionHistoryModel.deleteMany({ userId: { $in: userIds } });
    await MonthlyQuotaCycleModel.deleteMany({ userId: { $in: userIds } });
    await QuotaAllocationModel.deleteMany({ userId: { $in: userIds } });
    await UsageQuotaModel.deleteMany({ userId: { $in: userIds } });
    await NotificationModel.deleteMany({ userId: { $in: userIds } });
    await AdminAuditLogModel.deleteMany({ actorUserId: { $in: userIds } });
    await ManualPaymentModel.deleteMany({ userId: { $in: userIds } });
    await UserModel.deleteMany({ _id: { $in: userIds } });
    await mongoose.disconnect();
  });

  it('activates, extends from existing endDate, enforces entitlements, cancels, revokes, and reconciles idempotently', async () => {
    const baseNow = new Date('2026-12-24T12:00:00.000Z');
    const end30 = new Date('2027-01-23T12:00:00.000Z');

    // 1. Activate Pro for 30 days
    await assignOrManageSubscription({
      userId,
      planId: 'pro',
      action: 'assign',
      startDate: baseNow,
      endDate: end30,
      actorUserId: adminId,
      actorEmail: 'admin@example.invalid',
      now: baseNow,
    });

    const activeCheck = await validateSubscriptionEntitlement({
      userId,
      requiredPlan: 'pro',
      now: baseNow,
    });
    expect(activeCheck.allowed).toBe(true);
    expect(activeCheck.snapshot.status).toBe('ACTIVE');

    // Agency entitlement still denied on Pro plan
    const agencyCheck = await validateSubscriptionEntitlement({
      userId,
      requiredPlan: 'agency',
      now: baseNow,
    });
    expect(agencyCheck.allowed).toBe(false);

    // 2. Extend active subscription by +30 days => adds to end30, NOT baseNow!
    const extended = await assignOrManageSubscription({
      userId,
      planId: 'pro',
      action: 'extend',
      extendDays: 30,
      actorUserId: adminId,
      actorEmail: 'admin@example.invalid',
      now: baseNow,
    });
    expect(extended.planExpiresAt?.toISOString()).toBe('2027-02-22T12:00:00.000Z');

    // 3. Cancel removes premium access immediately
    await assignOrManageSubscription({
      userId,
      planId: 'pro',
      action: 'cancel',
      cancellationReason: 'Customer requested cancellation',
      actorUserId: adminId,
      actorEmail: 'admin@example.invalid',
      now: baseNow,
    });
    const afterCancel = await validateSubscriptionEntitlement({
      userId,
      requiredPlan: 'pro',
      now: baseNow,
    });
    expect(afterCancel.allowed).toBe(false);
    expect(afterCancel.snapshot.status).toBe('CANCELLED');

    // 4. Re-activate then run scheduled expiration reconciliation twice (idempotent!)
    await assignOrManageSubscription({
      userId,
      planId: 'pro',
      action: 'assign',
      startDate: new Date('2026-12-01T00:00:00.000Z'),
      endDate: new Date('2027-01-01T00:00:00.000Z'),
      actorUserId: adminId,
      actorEmail: 'admin@example.invalid',
      now: baseNow,
    });

    const afterExpiry = new Date('2027-01-02T00:00:00.000Z');
    const firstRun = await reconcileExpiredSubscriptions(afterExpiry);
    expect(firstRun.subscriptionsExpired).toBeGreaterThanOrEqual(1);

    const secondRun = await reconcileExpiredSubscriptions(afterExpiry);
    expect(secondRun.subscriptionsExpired).toBe(0);

    const expiredSnap = await getUserSubscriptionSnapshot(userId, afterExpiry);
    expect(expiredSnap.status).toBe('EXPIRED');
    expect(expiredSnap.effectivePlan).toBe('free');
    expect(expiredSnap.planId).toBe('pro');
  });

  it('allocates 3 monthly quota cycles idempotently on 3-month renewal and applies manual adjustments atomically', async () => {
    const qUser = await UserModel.create({
      name: 'Quota User',
      email: `quota-user-${Date.now()}@example.invalid`,
      role: 'user',
      plan: 'free',
    });
    userIds.push(qUser._id);
    const qUserId = qUser._id.toString();
    const now = new Date('2026-12-25T10:00:00.000Z');
    const jan23 = new Date('2027-01-23T10:00:00.000Z');

    // Initial 1-month Pro subscription until 23 Jan 2027
    await assignOrManageSubscription({
      userId: qUserId,
      planId: 'pro',
      action: 'assign',
      startDate: now,
      endDate: jan23,
      idempotencyKey: `init-${qUserId}`,
      actorUserId: adminId,
      actorEmail: 'admin@example.invalid',
      now,
    });

    // Renew active Pro subscription for 3 months => 23 Apr 2027 + 3 monthly quota cycles
    const renewKey = `renew3m-${qUserId}`;
    const r1 = await assignOrManageSubscription({
      userId: qUserId,
      planId: 'pro',
      action: 'renew',
      extendMonths: 3,
      idempotencyKey: renewKey,
      actorUserId: adminId,
      actorEmail: 'admin@example.invalid',
      now,
    });
    expect(r1.planExpiresAt?.toISOString()).toBe('2027-04-23T10:00:00.000Z');
    expect(r1.quotaAllocated).toBe(true);
    expect(r1.quotaBillingMonths).toBe(3);

    // Repeating same renewal key must NOT allocate duplicate quota
    const r2 = await assignOrManageSubscription({
      userId: qUserId,
      planId: 'pro',
      action: 'renew',
      extendMonths: 3,
      idempotencyKey: renewKey,
      actorUserId: adminId,
      actorEmail: 'admin@example.invalid',
      now,
    });
    expect(r2.quotaAllocated).toBe(false);

    const allocCount = await QuotaAllocationModel.countDocuments({
      userId: qUser._id,
      allocationRef: `admin:${renewKey}`,
    });
    expect(allocCount).toBe(1);

    const ctx = await resolveUserQuotaContext(qUserId, now);
    expect(ctx.totalAllocatedMonths).toBe(4);
    expect(ctx.totalSiteScansEntitled).toBe(ctx.siteScansLimit * 4);
    expect(ctx.totalAiSuggestionsEntitled).toBe(ctx.aiSuggestionsLimit * 4);

    // Manual admin quota adjustment adds bonus idempotently without wiping used count
    const adjKey = `adj-${qUserId}`;
    const adj1 = await adjustUserCurrentQuota({
      userId: qUserId,
      siteScansDelta: 5,
      aiSuggestionsDelta: 10,
      reason: 'Customer support goodwill credit',
      actorUserId: adminId,
      actorEmail: 'admin@example.invalid',
      idempotencyKey: adjKey,
      now,
    });
    expect(adj1.duplicate).toBe(false);

    const adj2 = await adjustUserCurrentQuota({
      userId: qUserId,
      siteScansDelta: 5,
      aiSuggestionsDelta: 10,
      reason: 'Duplicate click',
      actorUserId: adminId,
      actorEmail: 'admin@example.invalid',
      idempotencyKey: adjKey,
      now,
    });
    expect(adj2.duplicate).toBe(true);

    const usageAfterAdj = await getUserUsageSummary({
      userId: qUserId,
      plan: ctx.plan,
      quotaContext: ctx,
      now,
    });
    expect(usageAfterAdj.limits.siteScans).toBe(ctx.siteScansLimit + 5);
    expect(usageAfterAdj.limits.aiSuggestionsPerMonth).toBe(ctx.aiSuggestionsLimit + 10);

    // Real MongoDB atomic reserve enforces limit + bonus
    const res = await reservePlanQuota({
      userId: qUserId,
      plan: ctx.plan,
      metric: 'siteScansUsed',
      quotaContext: ctx,
      now,
    });
    expect(res.allowed).toBe(true);
    expect(res.limit).toBe(ctx.siteScansLimit + 5);
    expect(res.used).toBe(1);

    // Materialized monthly_quota_cycles must exist for both quota types (1 initial + 3 renewal = 4 each)
    const scanCycles = await MonthlyQuotaCycleModel.find({
      userId: qUser._id,
      quotaType: 'site_scans',
    })
      .sort({ billingPeriodStart: 1 })
      .lean();
    expect(scanCycles).toHaveLength(4);
    expect(scanCycles[0]?.status).toBe('ACTIVE');
    expect(scanCycles[0]?.consumedQuota).toBe(1);
    expect(scanCycles[1]?.status).toBe('UPCOMING');
    expect(scanCycles[1]?.consumedQuota).toBe(0);
    expect(scanCycles[1]?.billingPeriodStart.toISOString()).toBe('2027-01-23T10:00:00.000Z');
    expect(scanCycles[2]?.billingPeriodStart.toISOString()).toBe('2027-02-23T10:00:00.000Z');
    expect(scanCycles[3]?.billingPeriodStart.toISOString()).toBe('2027-03-23T10:00:00.000Z');

    // Concurrent parallel reservations must NEVER exceed allocatedQuota + bonusQuota!
    const remainingToExhaust = ctx.siteScansLimit + 5 - 1;
    const burst = await Promise.all(
      Array.from({ length: remainingToExhaust + 5 }, () =>
        reservePlanQuota({
          userId: qUserId,
          plan: ctx.plan,
          metric: 'siteScansUsed',
          quotaContext: ctx,
          now,
        })
      )
    );
    expect(burst.filter((b) => b.allowed)).toHaveLength(remainingToExhaust);
    expect(burst.filter((b) => !b.allowed)).toHaveLength(5);

    // Transition to Cycle 2 (2027-01-24): Cycle 1 -> COMPLETED (no rollover), Cycle 2 -> ACTIVE with used=0
    const cycle2Now = new Date('2027-01-24T10:00:00.000Z');
    await reconcileMonthlyQuotaCycles(cycle2Now);
    // Running reconciler twice must be completely idempotent
    const secondSync = await reconcileMonthlyQuotaCycles(cycle2Now);
    expect(secondSync.completed).toBe(0);
    expect(secondSync.activated).toBe(0);

    const ctxCycle2 = await resolveUserQuotaContext(qUserId, cycle2Now);
    const cycle2Summary = await getUserUsageSummary({
      userId: qUserId,
      plan: ctxCycle2.plan,
      quotaContext: ctxCycle2,
      now: cycle2Now,
    });
    expect(cycle2Summary.used.siteScans).toBe(0);
    expect(cycle2Summary.remaining.siteScans).toBe(ctxCycle2.siteScansLimit);
    expect(ctxCycle2.scanPeriod).not.toBe(ctx.scanPeriod);

    const cycle1After = await MonthlyQuotaCycleModel.findOne({ cycleId: ctx.scanPeriod }).lean();
    expect(cycle1After?.status).toBe('COMPLETED');
    expect(cycle1After?.consumedQuota).toBe(ctx.siteScansLimit + 5);

    // Consume 2 scans in Cycle 2, then upgrade Pro -> Agency: consumedQuota MUST be preserved!
    await reservePlanQuota({
      userId: qUserId,
      plan: 'pro',
      metric: 'siteScansUsed',
      quotaContext: ctxCycle2,
      now: cycle2Now,
    });
    await reservePlanQuota({
      userId: qUserId,
      plan: 'pro',
      metric: 'siteScansUsed',
      quotaContext: ctxCycle2,
      now: cycle2Now,
    });
    await assignOrManageSubscription({
      userId: qUserId,
      planId: 'agency',
      action: 'change',
      startDate: cycle2Now,
      endDate: new Date('2027-04-23T10:00:00.000Z'),
      idempotencyKey: `upg-${qUserId}`,
      actorUserId: adminId,
      actorEmail: 'admin@example.invalid',
      now: cycle2Now,
    });
    const cycle2AfterUpgrade = await MonthlyQuotaCycleModel.findOne({
      cycleId: ctxCycle2.scanPeriod,
    }).lean();
    expect(cycle2AfterUpgrade?.planId).toBe('agency');
    expect(cycle2AfterUpgrade?.consumedQuota).toBe(2);
    expect(cycle2AfterUpgrade?.remainingQuota).toBe(
      (cycle2AfterUpgrade?.allocatedQuota ?? 0) - 2
    );
  });
});
