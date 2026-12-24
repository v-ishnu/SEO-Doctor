import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionUser } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db/mongoose';
import { getEnv, isRateLimitDisabled } from '@/lib/env';
import { PaymentModel } from '@/lib/models/Payment';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { checkRateLimit } from '@/lib/security/rateLimiter';
import {
  BtcpayConfigError,
  createBtcpayClient,
  getBtcpayConfig,
} from '@/lib/services/btcpay';
import { reconcileBtcpayInvoice } from '@/lib/services/paymentReconcile';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const recheckSchema = z.object({
  invoiceId: z.string().trim().min(1).max(128).optional(),
});

/**
 * Re-checks the signed-in user's pending/processing invoices directly against
 * BTCPay Server (Change #5). Reuses the exact same verification & activation
 * logic as the webhook.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Please sign in to re-check invoices.' }, { status: 401 });
  }

  const originCheck = isSameOriginRequest(request);
  if (!originCheck.allowed) {
    return NextResponse.json({ error: originCheck.reason }, { status: 403 });
  }

  let env;
  let btcpayCfg;
  try {
    env = getEnv();
    btcpayCfg = getBtcpayConfig(env);
  } catch (error) {
    const msg = error instanceof BtcpayConfigError ? error.message : 'BTCPay not configured.';
    return NextResponse.json({ error: msg }, { status: 503 });
  }

  if (!isRateLimitDisabled()) {
    const rate = await checkRateLimit({
      bucket: 'btcpay-recheck',
      clientKey: `user:${user.id}`,
      limit: env.RATE_LIMIT_MAX_PAYMENT_RECHECKS,
      windowSeconds: env.RATE_LIMIT_PAYMENT_RECHECK_WINDOW_SECONDS,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many re-check requests. Please wait before trying again.' },
        { status: 429, headers: { 'Retry-After': String(rate.retryAfterSeconds) } }
      );
    }
  }

  let requestedInvoiceId: string | undefined;
  try {
    const raw = await request.text();
    if (raw.trim()) {
      const parsed = recheckSchema.safeParse(JSON.parse(raw));
      if (!parsed.success) {
        return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
      }
      requestedInvoiceId = parsed.data.invoiceId;
    }
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  await connectToDatabase();
  const filter: Record<string, unknown> = {
    userId: new mongoose.Types.ObjectId(user.id),
    activated: false,
  };
  if (requestedInvoiceId) {
    filter.invoiceId = requestedInvoiceId;
  } else {
    filter.status = { $in: ['pending', 'processing', 'underpaid'] };
  }

  const candidates = await PaymentModel.find(filter)
    .select({ invoiceId: 1 })
    .limit(10)
    .lean();

  const client = createBtcpayClient(btcpayCfg);
  const results = [];
  for (const row of candidates) {
    try {
      const res = await reconcileBtcpayInvoice({
        invoiceId: row.invoiceId,
        btcpayClient: client,
      });
      results.push({
        invoiceId: row.invoiceId,
        status: res.status,
        activatedNow: res.activatedNow,
        message: res.message,
      });
    } catch (err) {
      results.push({
        invoiceId: row.invoiceId,
        status: 'error',
        activatedNow: false,
        message: err instanceof Error ? err.message : 'Failed to reach BTCPay Server.',
      });
    }
  }

  return NextResponse.json({ checked: results.length, results }, { headers: { 'Cache-Control': 'no-store' } });
}
