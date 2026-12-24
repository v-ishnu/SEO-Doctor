import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db/mongoose';
import { getEnv } from '@/lib/env';
import { PaymentModel } from '@/lib/models/Payment';
import { UserModel } from '@/lib/models/User';
import { getAllPassOffers, getEffectiveUserPlan } from '@/lib/plans';
import { isBtcpayConfigured } from '@/lib/services/btcpay';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(): Promise<NextResponse> {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Please sign in to view billing.' }, { status: 401 });
  }

  const env = getEnv();
  await connectToDatabase();

  const [userDoc, payments] = await Promise.all([
    UserModel.findById(user.id).select({ plan: 1, planExpiresAt: 1 }).lean(),
    PaymentModel.find({ userId: new mongoose.Types.ObjectId(user.id) })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean(),
  ]);

  const effective = getEffectiveUserPlan(userDoc ?? user);

  return NextResponse.json(
    {
      network: env.BTCPAY_NETWORK,
      btcpayConfigured: isBtcpayConfigured(env),
      plan: effective.plan,
      planExpiresAt: effective.planExpiresAt ? effective.planExpiresAt.toISOString() : null,
      planExpired: effective.expired,
      offers: getAllPassOffers(env),
      payments: payments.map((p) => ({
        id: p._id.toString(),
        invoiceId: p.invoiceId,
        network: p.network,
        plan: p.plan,
        duration: p.duration,
        amountInr: p.amountInr,
        expectedBtc: p.expectedBtc,
        amountBtc: p.amountBtc,
        exchangeRateInrPerBtc: p.exchangeRateInrPerBtc,
        status: p.status,
        btcpayStatus: p.btcpayStatus,
        additionalStatus: p.additionalStatus,
        paidLate: p.paidLate,
        paidOver: p.paidOver,
        paidPartial: p.paidPartial,
        activated: p.activated,
        periodStart: p.periodStart ? p.periodStart.toISOString() : null,
        periodEnd: p.periodEnd ? p.periodEnd.toISOString() : null,
        reviewReason: p.reviewReason,
        checkoutUrl: p.checkoutUrl,
        expiresAt: p.expiresAt ? p.expiresAt.toISOString() : null,
        settledAt: p.settledAt ? p.settledAt.toISOString() : null,
        createdAt: p.createdAt.toISOString(),
      })),
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
