import mongoose from 'mongoose';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionUser } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db/mongoose';
import { ManualPaymentModel } from '@/lib/models/ManualPayment';
import { PaymentModel } from '@/lib/models/Payment';
import { ScanModel } from '@/lib/models/Scan';
import { SubscriptionHistoryModel } from '@/lib/models/SubscriptionHistory';
import { UserModel } from '@/lib/models/User';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { resolveUserQuotaContext } from '@/lib/services/quotaAllocations';
import { getUserSubscriptionSnapshot } from '@/lib/services/subscriptions';
import { getUserUsageSummary } from '@/lib/services/usageQuota';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UpdateProfileSchema = z
  .object({
    name: z.string().trim().min(1, 'Name cannot be empty.').max(80, 'Name is too long.').optional(),
    image: z
      .string()
      .trim()
      .max(500)
      .refine(
        (val) => val === '' || /^https?:\/\//i.test(val),
        'Avatar URL must start with https:// or http://.'
      )
      .optional(),
  })
  .strict();

/**
 * Returns the authenticated user's complete profile, subscription snapshot,
 * authoritative monthly quota usage, sanitized billing history, and recent activity.
 * Never exposes internal secrets, admin metadata, or another user's records.
 */
export async function GET(): Promise<NextResponse> {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Please sign in to view your profile.' }, { status: 401 });
  }

  await connectToDatabase();
  const userOid = new mongoose.Types.ObjectId(user.id);

  const [
    userDoc,
    subscription,
    quotaContext,
    manualPayments,
    btcpayPayments,
    recentScans,
    subHistory,
    totalScansCount,
  ] = await Promise.all([
    UserModel.findById(userOid)
      .select({ name: 1, email: 1, emailVerified: 1, image: 1, createdAt: 1 })
      .lean(),
    getUserSubscriptionSnapshot(user.id),
    resolveUserQuotaContext(user.id),
    ManualPaymentModel.find({ userId: userOid })
      .select({
        paymentReference: 1,
        subscriptionPlanId: 1,
        duration: 1,
        paymentMethod: 1,
        cryptoAsset: 1,
        networkLabel: 1,
        expectedAmountInr: 1,
        expectedAmountBtc: 1,
        status: 1,
        createdAt: 1,
      })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean(),
    PaymentModel.find({ userId: userOid })
      .select({
        invoiceId: 1,
        plan: 1,
        duration: 1,
        network: 1,
        amountInr: 1,
        expectedBtc: 1,
        amountBtc: 1,
        status: 1,
        createdAt: 1,
      })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean(),
    ScanModel.find({ userId: userOid })
      .select({ normalizedUrl: 1, finalUrl: 1, mode: 1, status: 1, overallScore: 1, siteHealthScore: 1, createdAt: 1 })
      .sort({ createdAt: -1 })
      .limit(10)
      .lean(),
    SubscriptionHistoryModel.find({ userId: userOid })
      .select({ planId: 1, paymentReference: 1, startDate: 1, endDate: 1, status: 1, createdAt: 1 })
      .sort({ createdAt: -1 })
      .limit(15)
      .lean(),
    ScanModel.countDocuments({ userId: userOid }),
  ]);

  if (!userDoc) {
    return NextResponse.json({ error: 'Account not found.' }, { status: 404 });
  }

  const usage = await getUserUsageSummary({
    userId: user.id,
    plan: quotaContext.plan,
    quotaContext,
  });

  // Merge manual crypto and BTCPay payment records without exposing admin notes or wallet config.
  const billingHistory = [
    ...manualPayments.map((p) => ({
      id: p._id.toString(),
      paymentReference: p.paymentReference,
      method: 'manual_crypto' as const,
      methodLabel: `Manual Crypto (${p.cryptoAsset ?? 'BTC'} · ${p.networkLabel ?? 'Bitcoin'})`,
      plan: p.subscriptionPlanId,
      duration: p.duration,
      amountInr: p.expectedAmountInr,
      cryptoAmount: `${p.expectedAmountBtc} ${p.cryptoAsset ?? 'BTC'}`,
      status: p.status,
      date: p.createdAt.toISOString(),
    })),
    ...btcpayPayments.map((p) => ({
      id: p._id.toString(),
      paymentReference: p.invoiceId,
      method: 'btcpay' as const,
      methodLabel: `BTCPay Server (${p.network})`,
      plan: p.plan,
      duration: p.duration,
      amountInr: p.amountInr,
      cryptoAmount: `${p.amountBtc ?? p.expectedBtc ?? '0'} BTC`,
      status: p.status,
      date: p.createdAt.toISOString(),
    })),
  ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  const durationDays =
    subscription.startDate && subscription.endDate
      ? Math.max(
          1,
          Math.round(
            (new Date(subscription.endDate).getTime() - new Date(subscription.startDate).getTime()) /
              86_400_000
          )
        )
      : null;

  return NextResponse.json(
    {
      profile: {
        id: userDoc._id.toString(),
        name: userDoc.name ?? null,
        email: userDoc.email ?? null,
        emailVerified: Boolean(userDoc.emailVerified),
        image: userDoc.image ?? null,
        accountStatus: 'Active',
        createdAt: userDoc.createdAt ? userDoc.createdAt.toISOString() : null,
      },
      subscription: {
        ...subscription,
        durationDays,
        nextCycleDate: usage.scanResetAt,
      },
      usage,
      billingHistory,
      activity: {
        totalScansCount,
        recentScans: recentScans.map((s) => ({
          id: s._id.toString(),
          url: s.finalUrl ?? s.normalizedUrl,
          mode: s.mode ?? 'single',
          status: s.status,
          score: s.mode === 'single' ? s.overallScore : s.siteHealthScore,
          createdAt: s.createdAt.toISOString(),
        })),
        subscriptionChanges: subHistory.map((h) => ({
          id: h._id.toString(),
          planId: h.planId,
          status: h.status,
          paymentReference: h.paymentReference,
          startDate: h.startDate.toISOString(),
          endDate: h.endDate ? h.endDate.toISOString() : null,
          createdAt: h.createdAt.toISOString(),
        })),
      },
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

/**
 * Allows an authenticated user to update ONLY their display name and avatar URL.
 * Rejects any attempt to supply `plan`, `role`, `id`, `email`, `emailVerified`, etc.
 */
export async function PATCH(req: NextRequest): Promise<NextResponse> {
  const originCheck = isSameOriginRequest(req);
  if (!originCheck.allowed) {
    return NextResponse.json({ error: originCheck.reason }, { status: 403 });
  }

  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Please sign in to update your profile.' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = UpdateProfileSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid profile update fields.' },
      { status: 400 }
    );
  }

  const updates: Record<string, string | null> = {};
  if (parsed.data.name !== undefined) updates.name = parsed.data.name;
  if (parsed.data.image !== undefined) {
    updates.image = parsed.data.image === '' ? null : parsed.data.image;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: 'No changes provided.' }, { status: 400 });
  }

  await connectToDatabase();
  const updated = await UserModel.findByIdAndUpdate(
    new mongoose.Types.ObjectId(user.id),
    { $set: updates },
    { new: true }
  )
    .select({ name: 1, email: 1, image: 1 })
    .lean();

  if (!updated) {
    return NextResponse.json({ error: 'Account not found.' }, { status: 404 });
  }

  return NextResponse.json(
    {
      profile: {
        id: updated._id.toString(),
        name: updated.name ?? null,
        email: updated.email ?? null,
        image: updated.image ?? null,
      },
      message: 'Profile updated successfully.',
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
