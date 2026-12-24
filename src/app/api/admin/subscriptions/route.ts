import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { connectToDatabase } from '@/lib/db/mongoose';
import { AdminAuditLogModel } from '@/lib/models/AdminAuditLog';
import { QuotaAllocationModel } from '@/lib/models/QuotaAllocation';
import { SubscriptionModel } from '@/lib/models/Subscription';
import { SubscriptionHistoryModel } from '@/lib/models/SubscriptionHistory';
import { UserModel } from '@/lib/models/User';
import { requireAdminUser } from '@/lib/security/adminAuth';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import {
  assignOrManageSubscription,
  ManualPaymentError,
} from '@/lib/services/manualPayments';
import {
  reconcileMonthlyQuotaCycles,
  resolveUserQuotaContext,
} from '@/lib/services/quotaAllocations';
import {
  evaluateSubscriptionState,
  reconcileExpiredSubscriptions,
} from '@/lib/services/subscriptions';
import { getUserUsageSummary } from '@/lib/services/usageQuota';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ManageSubscriptionSchema = z.object({
  userId: z.string().trim().min(1),
  planId: z.enum(['free', 'pro', 'agency']),
  action: z.enum(['assign', 'change', 'extend', 'shorten', 'renew', 'cancel', 'revoke']),
  startDate: z.string().optional(),
  endDate: z.string().nullable().optional(),
  extendDays: z.number().int().min(1).max(3650).optional(),
  extendMonths: z.number().int().min(1).max(120).optional(),
  paymentId: z.string().nullable().optional(),
  idempotencyKey: z.string().trim().max(120).optional(),
  note: z.string().max(1000).optional(),
  cancellationReason: z.string().max(500).optional(),
});

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const auth = await requireAdminUser();
  if (!auth.ok) return auth.response;

  const search = req.nextUrl.searchParams.get('search')?.trim() ?? '';
  const statusFilter = req.nextUrl.searchParams.get('status')?.trim().toUpperCase() ?? 'ALL';

  await connectToDatabase();
  await reconcileExpiredSubscriptions();
  await reconcileMonthlyQuotaCycles();

  const userQuery = search
    ? {
        $or: [
          { email: { $regex: escapeRegex(search), $options: 'i' } },
          { name: { $regex: escapeRegex(search), $options: 'i' } },
        ],
      }
    : {};

  const now = new Date();
  const [users, subscriptions, history, quotaAllocations, auditLogs] = await Promise.all([
    UserModel.find(userQuery)
      .select({ name: 1, email: 1, plan: 1, planExpiresAt: 1, subscriptionStatus: 1, createdAt: 1 })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean(),
    SubscriptionModel.find({}).lean(),
    SubscriptionHistoryModel.find({}).sort({ createdAt: -1 }).limit(100).lean(),
    QuotaAllocationModel.find({}).sort({ createdAt: -1 }).limit(100).lean(),
    AdminAuditLogModel.find({ targetType: { $in: ['user', 'payment'] } })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean(),
  ]);

  const subByUser = new Map(subscriptions.map((s) => [s.userId.toString(), s]));
  const userEmailMap = new Map(
    users.map((u) => [u._id.toString(), u.email ?? u.name ?? u._id.toString()])
  );

  const mappedUsers = await Promise.all(
    users.map(async (u) => {
      const uid = u._id.toString();
      const sub = subByUser.get(uid);
      const snap = evaluateSubscriptionState(
        sub
          ? {
              userId: uid,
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
            }
          : {
              userId: uid,
              planId: u.plan,
              status:
                u.subscriptionStatus === 'revoked'
                  ? 'REVOKED'
                  : u.subscriptionStatus === 'cancelled'
                    ? 'CANCELLED'
                    : u.subscriptionStatus === 'pending'
                      ? 'PENDING'
                      : u.subscriptionStatus === 'expired'
                        ? 'EXPIRED'
                        : 'ACTIVE',
              endDate: u.planExpiresAt ?? null,
            },
        now
      );

      const qCtx = await resolveUserQuotaContext(uid, now);
      const usage = await getUserUsageSummary({
        userId: uid,
        plan: snap.effectivePlan,
        quotaContext: qCtx,
        now,
      });

      return {
        id: uid,
        name: u.name ?? null,
        email: u.email ?? null,
        storedPlan: snap.planId,
        effectivePlan: snap.effectivePlan,
        planExpired: snap.isExpired,
        activatedAt: snap.activatedAt,
        formattedStartDate: snap.formattedStartDate,
        formattedEndDate: snap.formattedEndDate,
        remainingLabel: snap.remainingLabel,
        planExpiresAt: snap.endDate,
        subscriptionStatus: snap.status,
        subscriptionId: snap.subscriptionId,
        quota: {
          siteScansLimit: usage.limits.siteScans,
          siteScansUsed: usage.used.siteScans,
          siteScansRemaining: usage.remaining.siteScans,
          siteScansBonus: usage.bonus?.siteScans ?? 0,
          siteScansWindow: usage.siteScansWindow,
          aiLimit: usage.limits.aiSuggestionsPerMonth,
          aiUsed: usage.used.aiSuggestions,
          aiRemaining: usage.remaining.aiSuggestions,
          aiBonus: usage.bonus?.aiSuggestions ?? 0,
          nextResetAt: usage.scanResetAt,
          totalAllocatedMonths: qCtx.totalAllocatedMonths,
          totalSiteScansEntitled: qCtx.totalSiteScansEntitled,
          totalAiSuggestionsEntitled: qCtx.totalAiSuggestionsEntitled,
        },
      };
    })
  );

  const filteredUsers = mappedUsers.filter(
    (u) => statusFilter === 'ALL' || u.subscriptionStatus === statusFilter
  );

  return NextResponse.json(
    {
      users: filteredUsers,
      history: history.map((h) => ({
        id: h._id.toString(),
        userId: h.userId.toString(),
        userLabel: userEmailMap.get(h.userId.toString()) ?? h.userId.toString(),
        planId: h.planId,
        paymentReference: h.paymentReference,
        startDate: h.startDate.toISOString(),
        endDate: h.endDate ? h.endDate.toISOString() : null,
        status: h.status,
        note: h.note,
        assignedByEmail: h.assignedByEmail,
        createdAt: h.createdAt.toISOString(),
      })),
      quotaAllocations: quotaAllocations.map((a) => ({
        id: a._id.toString(),
        allocationRef: a.allocationRef,
        userId: a.userId.toString(),
        userLabel: userEmailMap.get(a.userId.toString()) ?? a.userId.toString(),
        paymentReference: a.paymentReference,
        source: a.source,
        planId: a.planId,
        billingMonths: a.billingMonths,
        durationDays: a.durationDays,
        cycleStart: a.cycleStart.toISOString(),
        cycleEnd: a.cycleEnd.toISOString(),
        monthlySiteScansQuota: a.monthlySiteScansQuota,
        totalSiteScansAllocated: a.totalSiteScansAllocated,
        monthlyAiSuggestionsQuota: a.monthlyAiSuggestionsQuota,
        totalAiSuggestionsAllocated: a.totalAiSuggestionsAllocated,
        note: a.note,
        allocatedByEmail: a.allocatedByEmail,
        createdAt: a.createdAt.toISOString(),
      })),
      auditLogs: auditLogs.map((l) => ({
        id: l._id.toString(),
        actorEmail: l.actorEmail,
        action: l.action,
        targetType: l.targetType,
        targetId: l.targetId,
        details: l.details,
        createdAt: l.createdAt.toISOString(),
      })),
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const originCheck = isSameOriginRequest(req);
  if (!originCheck.allowed) {
    return NextResponse.json({ error: originCheck.reason }, { status: 403 });
  }

  const auth = await requireAdminUser();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const parsed = ManageSubscriptionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid subscription payload.' },
      { status: 400 }
    );
  }

  const startDate = parsed.data.startDate ? new Date(parsed.data.startDate) : undefined;
  const endDate =
    parsed.data.endDate === null
      ? null
      : parsed.data.endDate
        ? new Date(parsed.data.endDate)
        : undefined;

  if (startDate && Number.isNaN(startDate.getTime())) {
    return NextResponse.json({ error: 'Invalid start date.' }, { status: 400 });
  }
  if (endDate && Number.isNaN(endDate.getTime())) {
    return NextResponse.json({ error: 'Invalid expiration date.' }, { status: 400 });
  }

  try {
    await connectToDatabase();
    const result = await assignOrManageSubscription({
      userId: parsed.data.userId,
      planId: parsed.data.planId,
      action: parsed.data.action,
      startDate,
      endDate,
      extendDays: parsed.data.extendDays,
      extendMonths: parsed.data.extendMonths,
      paymentId: parsed.data.paymentId ?? null,
      idempotencyKey: parsed.data.idempotencyKey ?? null,
      note: parsed.data.note ?? null,
      cancellationReason: parsed.data.cancellationReason ?? null,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
    });

    return NextResponse.json(
      {
        subscription: {
          subscriptionId: result.subscriptionId,
          plan: result.plan,
          status: result.status,
          startDate: result.startDate ? result.startDate.toISOString() : null,
          planExpiresAt: result.planExpiresAt ? result.planExpiresAt.toISOString() : null,
          subscriptionStatus: result.subscriptionStatus,
          quotaAllocated: result.quotaAllocated ?? false,
          quotaBillingMonths: result.quotaBillingMonths ?? 0,
        },
        message:
          result.quotaBillingMonths && result.quotaBillingMonths > 0
            ? `Subscription updated and quota allocated for ${result.quotaBillingMonths} billing month(s).`
            : 'Subscription updated and logged.',
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof ManualPaymentError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ error: 'Could not update subscription.' }, { status: 500 });
  }
}
