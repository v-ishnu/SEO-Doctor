import crypto from 'node:crypto';
import mongoose from 'mongoose';
import {
  SubscriptionModel,
  type SubscriptionDocument,
  type SubscriptionLifecycleStatus,
} from '@/lib/models/Subscription';
import { SubscriptionHistoryModel } from '@/lib/models/SubscriptionHistory';
import { UserModel } from '@/lib/models/User';
import { normalizeUserPlan, type UserPlan } from '@/lib/plans';
import {
  formatReadableUtcDate,
  getRemainingDaysInfo,
  isSubscriptionExpiredAt,
  parseUtcDate,
} from '@/lib/subscriptions/dates';

const PLAN_RANK: Record<UserPlan, number> = {
  free: 0,
  pro: 1,
  agency: 2,
};

export const PLAN_NAMES: Record<UserPlan, string> = {
  free: 'Free',
  pro: 'Pro',
  agency: 'Agency',
};

export function generateSubscriptionId(now: Date = new Date()): string {
  const stamp = now.toISOString().slice(0, 10).replace(/-/g, '');
  const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `SUB-${stamp}-${rand}`;
}

export interface SubscriptionSnapshot {
  subscriptionId: string | null;
  userId: string;
  /** Stored/historical plan on the subscription record (never hidden on expiry). */
  planId: UserPlan;
  planName: string;
  /** Effective plan currently enforced by backend entitlement checks. */
  effectivePlan: UserPlan;
  effectivePlanName: string;
  status: SubscriptionLifecycleStatus;
  isActive: boolean;
  isExpired: boolean;
  startDate: string | null;
  endDate: string | null;
  activatedAt: string | null;
  formattedStartDate: string | null;
  formattedEndDate: string | null;
  remainingDays: number;
  daysSinceExpiry: number;
  remainingLabel: string;
  paymentReference: string | null;
  autoRenew: boolean;
  cancelledAt: string | null;
  cancellationReason: string | null;
}

/**
 * Pure, timezone-independent evaluation of a subscription record at `now`.
 *
 * Rules:
 * - Free plan with no paid subscription is `ACTIVE` as `'free'`.
 * - Paid plan (`pro`/`agency`) requires:
 *   1. `status === 'ACTIVE'`
 *   2. valid UTC `startDate` <= `now` (if set)
 *   3. valid UTC `endDate` > `now` (missing/invalid => `EXPIRED`, NEVER unlimited!)
 */
export function evaluateSubscriptionState(
  input: {
    userId: string;
    subscriptionId?: string | null;
    planId?: unknown;
    status?: SubscriptionLifecycleStatus | null;
    startDate?: Date | string | null;
    endDate?: Date | string | null;
    activatedAt?: Date | string | null;
    paymentReference?: string | null;
    autoRenew?: boolean;
    cancelledAt?: Date | string | null;
    cancellationReason?: string | null;
  },
  now: Date = new Date()
): SubscriptionSnapshot {
  const planId = normalizeUserPlan(input.planId);
  const startDate = parseUtcDate(input.startDate);
  const endDate = parseUtcDate(input.endDate);
  const activatedAt = parseUtcDate(input.activatedAt);
  const cancelledAt = parseUtcDate(input.cancelledAt);
  const rawStatus: SubscriptionLifecycleStatus = input.status ?? 'ACTIVE';

  if (planId === 'free') {
    const resolvedStatus: SubscriptionLifecycleStatus =
      rawStatus === 'PENDING' ||
      rawStatus === 'EXPIRED' ||
      rawStatus === 'CANCELLED' ||
      rawStatus === 'REVOKED'
        ? rawStatus
        : 'ACTIVE';
    return {
      subscriptionId: input.subscriptionId ?? null,
      userId: input.userId,
      planId: 'free',
      planName: 'Free',
      effectivePlan: 'free',
      effectivePlanName: 'Free',
      status: resolvedStatus,
      isActive: false,
      isExpired: resolvedStatus === 'EXPIRED',
      startDate: startDate ? startDate.toISOString() : null,
      endDate: endDate ? endDate.toISOString() : null,
      activatedAt: activatedAt ? activatedAt.toISOString() : null,
      formattedStartDate: formatReadableUtcDate(startDate),
      formattedEndDate: formatReadableUtcDate(endDate),
      remainingDays: 0,
      daysSinceExpiry: 0,
      remainingLabel: resolvedStatus === 'EXPIRED' && endDate
        ? getRemainingDaysInfo(endDate, now).label
        : 'Free tier',
      paymentReference: input.paymentReference ?? null,
      autoRenew: false,
      cancelledAt: cancelledAt ? cancelledAt.toISOString() : null,
      cancellationReason: input.cancellationReason ?? null,
    };
  }

  // Paid plan evaluation
  const expired =
    rawStatus === 'EXPIRED' ||
    (rawStatus === 'ACTIVE' && isSubscriptionExpiredAt(endDate, now));
  const notStartedYet =
    rawStatus === 'ACTIVE' && !expired && Boolean(startDate && now.getTime() < startDate.getTime());

  let status: SubscriptionLifecycleStatus = rawStatus;
  if (rawStatus === 'ACTIVE' && expired) {
    status = 'EXPIRED';
  } else if (notStartedYet) {
    status = 'PENDING';
  }

  const isActive = status === 'ACTIVE' && !expired && !notStartedYet;
  const effectivePlan: UserPlan = isActive ? planId : 'free';
  const remaining = endDate
    ? getRemainingDaysInfo(endDate, now)
    : {
        daysRemaining: 0,
        daysSinceExpiry: 0,
        expired: status === 'EXPIRED',
        label: status === 'EXPIRED' ? 'Expired' : status === 'PENDING' ? 'Pending activation' : 'Inactive',
      };

  return {
    subscriptionId: input.subscriptionId ?? null,
    userId: input.userId,
    planId,
    planName: PLAN_NAMES[planId],
    effectivePlan,
    effectivePlanName: PLAN_NAMES[effectivePlan],
    status,
    isActive,
    isExpired: status === 'EXPIRED',
    startDate: startDate ? startDate.toISOString() : null,
    endDate: endDate ? endDate.toISOString() : null,
    activatedAt: activatedAt ? activatedAt.toISOString() : null,
    formattedStartDate: formatReadableUtcDate(startDate),
    formattedEndDate: formatReadableUtcDate(endDate),
    remainingDays: remaining.daysRemaining,
    daysSinceExpiry: remaining.daysSinceExpiry,
    remainingLabel:
      status === 'CANCELLED'
        ? 'Cancelled'
        : status === 'REVOKED'
          ? 'Revoked'
          : status === 'PENDING'
            ? notStartedYet && startDate
              ? `Starts ${formatReadableUtcDate(startDate)}`
              : 'Pending activation'
            : remaining.label,
    paymentReference: input.paymentReference ?? null,
    autoRenew: Boolean(input.autoRenew),
    cancelledAt: cancelledAt ? cancelledAt.toISOString() : null,
    cancellationReason: input.cancellationReason ?? null,
  };
}

/**
 * Loads the canonical subscription snapshot for a user from MongoDB.
 * If an `ACTIVE` paid subscription is past `endDate` (or lacks a valid `endDate`),
 * immediately reconciles it to `EXPIRED` in both `subscriptions` and `users`.
 */
export async function getUserSubscriptionSnapshot(
  userId: string,
  now: Date = new Date()
): Promise<SubscriptionSnapshot> {
  if (!mongoose.Types.ObjectId.isValid(userId)) {
    return evaluateSubscriptionState({ userId, planId: 'free', status: 'ACTIVE' }, now);
  }
  const userOid = new mongoose.Types.ObjectId(userId);
  const [sub, user] = await Promise.all([
    SubscriptionModel.findOne({ userId: userOid }).lean(),
    UserModel.findById(userOid)
      .select({ plan: 1, planExpiresAt: 1, subscriptionStatus: 1 })
      .lean(),
  ]);

  if (sub) {
    const snap = evaluateSubscriptionState(
      {
        userId,
        subscriptionId: sub.subscriptionId,
        planId: sub.planId,
        status: sub.status,
        startDate: sub.startDate,
        endDate: sub.endDate,
        activatedAt: sub.activatedAt,
        paymentReference: sub.paymentReference,
        autoRenew: sub.autoRenew,
        cancelledAt: sub.cancelledAt,
        cancellationReason: sub.cancellationReason,
      },
      now
    );

    // Opportunistic idempotent DB reconciliation when an ACTIVE paid record has expired.
    if (sub.status === 'ACTIVE' && snap.status === 'EXPIRED') {
      await markSubscriptionExpired(sub, now);
    }
    return snap;
  }

  // Legacy fallback: derive from `users.plan` / `users.planExpiresAt`.
  if (user && user.plan !== 'free') {
    const legacySnap = evaluateSubscriptionState(
      {
        userId,
        planId: user.plan,
        status:
          user.subscriptionStatus === 'revoked'
            ? 'REVOKED'
            : user.subscriptionStatus === 'cancelled'
              ? 'CANCELLED'
              : user.subscriptionStatus === 'pending'
                ? 'PENDING'
                : user.subscriptionStatus === 'expired'
                  ? 'EXPIRED'
                  : 'ACTIVE',
        endDate: user.planExpiresAt ?? null,
      },
      now
    );

    if (legacySnap.status === 'EXPIRED') {
      await UserModel.updateOne(
        { _id: userOid, plan: user.plan },
        { $set: { plan: 'free', subscriptionStatus: 'expired' } }
      );
    }
    return legacySnap;
  }

  return evaluateSubscriptionState(
    {
      userId,
      planId: 'free',
      status:
        user?.subscriptionStatus === 'revoked'
          ? 'REVOKED'
          : user?.subscriptionStatus === 'cancelled'
            ? 'CANCELLED'
            : user?.subscriptionStatus === 'expired'
              ? 'EXPIRED'
              : user?.subscriptionStatus === 'pending'
                ? 'PENDING'
                : 'ACTIVE',
      endDate: user?.planExpiresAt ?? null,
    },
    now
  );
}

async function markSubscriptionExpired(
  sub: SubscriptionDocument,
  now: Date
): Promise<boolean> {
  // Conditional update ensures idempotency across concurrent requests/workers.
  const updated = await SubscriptionModel.findOneAndUpdate(
    { _id: sub._id, status: 'ACTIVE' },
    { $set: { status: 'EXPIRED' } },
    { new: true }
  ).lean();

  if (!updated) return false;

  await UserModel.updateOne(
    { _id: sub.userId },
    {
      $set: {
        plan: 'free',
        subscriptionStatus: 'expired',
        planExpiresAt: sub.endDate ?? now,
      },
    }
  );

  await SubscriptionHistoryModel.create({
    userId: sub.userId,
    planId: sub.planId,
    paymentId: null,
    paymentReference: sub.paymentReference ?? null,
    startDate: sub.startDate ?? sub.createdAt,
    endDate: sub.endDate ?? now,
    status: 'expired',
    note: 'Automatically marked EXPIRED when UTC endDate was reached.',
    assignedBy: sub.assignedBy ?? sub.userId,
    assignedByEmail: 'system@seo-doctor',
  });

  return true;
}

/**
 * Centralized backend entitlement validator.
 * Checks authenticated user, record existence, status, UTC start/end dates, and required plan.
 */
export async function validateSubscriptionEntitlement(params: {
  userId: string;
  requiredPlan: UserPlan;
  now?: Date;
}): Promise<{
  allowed: boolean;
  reason: string | null;
  snapshot: SubscriptionSnapshot;
}> {
  const snapshot = await getUserSubscriptionSnapshot(params.userId, params.now);
  const allowed = PLAN_RANK[snapshot.effectivePlan] >= PLAN_RANK[params.requiredPlan];
  if (allowed) {
    return { allowed: true, reason: null, snapshot };
  }

  let reason = `This action requires an active ${PLAN_NAMES[params.requiredPlan]} plan or higher.`;
  if (snapshot.status === 'EXPIRED') {
    reason = `Your ${snapshot.planName} subscription expired${snapshot.formattedEndDate ? ` on ${snapshot.formattedEndDate}` : ''}. Renew to restore ${PLAN_NAMES[params.requiredPlan]} access.`;
  } else if (snapshot.status === 'CANCELLED') {
    reason = `Your ${snapshot.planName} subscription was cancelled.`;
  } else if (snapshot.status === 'REVOKED') {
    reason = `Your ${snapshot.planName} subscription was revoked by an administrator.`;
  } else if (snapshot.status === 'PENDING') {
    reason = `Your ${snapshot.planName} subscription is pending activation.`;
  }

  return { allowed: false, reason, snapshot };
}

/**
 * Idempotent scheduled background reconciliation job.
 * Marks all overdue `ACTIVE` subscriptions (and legacy paid `users` docs past
 * `planExpiresAt` or missing a valid `planExpiresAt`) as `EXPIRED`.
 * Never extends, duplicates, or prematurely deactivates valid subscriptions.
 */
export async function reconcileExpiredSubscriptions(
  now: Date = new Date()
): Promise<{ subscriptionsExpired: number; legacyUsersExpired: number }> {
  const overdueSubs = await SubscriptionModel.find({
    status: 'ACTIVE',
    planId: { $in: ['pro', 'agency'] },
    $or: [{ endDate: { $lte: now } }, { endDate: null }],
  }).lean();

  let subscriptionsExpired = 0;
  for (const sub of overdueSubs) {
    const changed = await markSubscriptionExpired(sub, now);
    if (changed) subscriptionsExpired += 1;
  }

  const legacyRes = await UserModel.updateMany(
    {
      plan: { $in: ['pro', 'agency'] },
      $or: [{ planExpiresAt: { $lte: now } }, { planExpiresAt: null }],
    },
    {
      $set: {
        plan: 'free',
        subscriptionStatus: 'expired',
      },
    }
  );

  return {
    subscriptionsExpired,
    legacyUsersExpired: legacyRes.modifiedCount,
  };
}
