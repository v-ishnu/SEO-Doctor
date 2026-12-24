import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionUser } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db/mongoose';
import { getEnv, isRateLimitDisabled } from '@/lib/env';
import { PaymentModel } from '@/lib/models/Payment';
import { UserModel } from '@/lib/models/User';
import { getPassOffer } from '@/lib/plans';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { checkRateLimit } from '@/lib/security/rateLimiter';
import {
  BtcpayConfigError,
  createBtcpayClient,
} from '@/lib/services/btcpay';
import { resolveBtcpayConfig } from '@/lib/services/paymentConfig';
import { checkPlanSwitchConflict } from '@/lib/services/paymentReconcile';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Strictly ignore any client-supplied price, amount, currency, or userId.
const checkoutSchema = z
  .object({
    plan: z.enum(['pro', 'agency']),
    duration: z.enum(['30d', '1y']),
  })
  .strict();

export async function POST(request: Request): Promise<NextResponse> {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json(
      { error: 'Please sign in with Google to purchase a Pro or Agency pass.' },
      { status: 401 }
    );
  }

  const originCheck = isSameOriginRequest(request);
  if (!originCheck.allowed) {
    return NextResponse.json({ error: originCheck.reason }, { status: 403 });
  }

  const env = getEnv();
  await connectToDatabase();

  let btcpayCfg;
  try {
    const resolved = await resolveBtcpayConfig();
    if (!resolved.enabled || !resolved.configured || !resolved.config) {
      return NextResponse.json(
        { error: 'BTCPay Server is currently disabled or not configured.' },
        { status: 503 }
      );
    }
    btcpayCfg = resolved.config;
  } catch (error) {
    const msg =
      error instanceof BtcpayConfigError
        ? error.message
        : 'BTCPay Server is not configured on this server.';
    return NextResponse.json({ error: msg }, { status: 503 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = checkoutSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid checkout request. Choose plan ("pro" or "agency") and duration ("30d" or "1y").' },
      { status: 400 }
    );
  }

  // Change #4: Rate-limit checkout per signed-in userId.
  if (!isRateLimitDisabled()) {
    const rate = await checkRateLimit({
      bucket: 'btcpay-checkout',
      clientKey: `user:${user.id}`,
      limit: env.RATE_LIMIT_MAX_CHECKOUTS,
      windowSeconds: env.RATE_LIMIT_CHECKOUT_WINDOW_SECONDS,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many checkout attempts. Please wait before creating another invoice.' },
        { status: 429, headers: { 'Retry-After': String(rate.retryAfterSeconds) } }
      );
    }
  }

  const userDoc = await UserModel.findById(user.id).lean();
  if (!userDoc) {
    return NextResponse.json({ error: 'Account not found.' }, { status: 404 });
  }

  // Change #2: Block buying a different paid plan while one is active.
  const conflict = checkPlanSwitchConflict({
    currentPlan: userDoc.plan,
    currentExpiresAt: userDoc.planExpiresAt ?? null,
    requestedPlan: parsed.data.plan,
  });
  if (conflict.conflict) {
    return NextResponse.json(
      { error: conflict.reason, code: 'PLAN_SWITCH_CONFLICT' },
      { status: 409 }
    );
  }

  // Change #4: Limit open invoices per user.
  const now = new Date();
  const openCount = await PaymentModel.countDocuments({
    userId: new mongoose.Types.ObjectId(user.id),
    status: { $in: ['pending', 'processing'] },
    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
  });
  if (openCount >= env.BTCPAY_MAX_OPEN_INVOICES_PER_USER) {
    return NextResponse.json(
      {
        error: `You already have ${openCount} open invoice(s). Pay or wait for existing invoices to expire before creating another (max ${env.BTCPAY_MAX_OPEN_INVOICES_PER_USER}).`,
        code: 'TOO_MANY_OPEN_INVOICES',
      },
      { status: 429 }
    );
  }

  // Server decides exact price & duration from config.
  const offer = getPassOffer(parsed.data.plan, parsed.data.duration, env);
  const authOrigin = process.env.AUTH_URL?.trim().replace(/\/+$/, '') || new URL(request.url).origin;
  const client = createBtcpayClient(btcpayCfg);
  const orderId = `${user.id}-${offer.plan}-${offer.duration}-${Date.now()}`;

  try {
    const invoice = await client.createInvoice({
      amountInr: offer.amountInr,
      currency: 'INR',
      orderId,
      plan: offer.plan,
      duration: offer.duration,
      userId: user.id,
      redirectUrl: `${authOrigin}/billing?invoice=returned`,
      expirationMinutes: btcpayCfg.expirationMinutes,
    });

    let expectedBtc: string | null = null;
    let exchangeRateInrPerBtc: number | null = null;
    try {
      const methods = await client.getInvoicePaymentMethods(invoice.id);
      const btc = methods.find(
        (m) =>
          (m.paymentMethodId ?? '').toUpperCase().includes('BTC') ||
          (m.cryptoCode ?? '').toUpperCase() === 'BTC'
      );
      expectedBtc = btc?.amount ?? null;
      const rate = btc?.rate ? Number(btc.rate) : Number.NaN;
      exchangeRateInrPerBtc = Number.isFinite(rate) && rate > 0 ? rate : null;
    } catch {
      // BTCPay webhook/recheck will populate exact BTC & rate details.
    }

    const expiresAt = invoice.expirationTime
      ? new Date(invoice.expirationTime * 1000)
      : new Date(Date.now() + btcpayCfg.expirationMinutes * 60_000);

    const payment = await PaymentModel.create({
      userId: new mongoose.Types.ObjectId(user.id),
      invoiceId: invoice.id,
      btcpayStoreId: btcpayCfg.storeId,
      network: btcpayCfg.network,
      plan: offer.plan,
      duration: offer.duration,
      durationDays: offer.durationDays,
      amountInr: offer.amountInr,
      currency: 'INR',
      expectedBtc,
      amountBtc: '0',
      exchangeRateInrPerBtc,
      status: 'pending',
      btcpayStatus: invoice.status ?? 'New',
      additionalStatus: invoice.additionalStatus ?? 'None',
      checkoutUrl: invoice.checkoutLink ?? null,
      expiresAt,
    });

    return NextResponse.json(
      {
        paymentId: payment._id.toString(),
        invoiceId: payment.invoiceId,
        checkoutUrl: payment.checkoutUrl,
        network: payment.network,
        plan: payment.plan,
        duration: payment.duration,
        amountInr: payment.amountInr,
        expectedBtc: payment.expectedBtc,
        expiresAt: payment.expiresAt?.toISOString() ?? null,
      },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('[POST /api/payments/checkout] BTCPay invoice creation failed:', error);
    return NextResponse.json(
      { error: 'Could not create Bitcoin invoice with BTCPay Server right now.' },
      { status: 502 }
    );
  }
}
