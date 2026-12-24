import { NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/db/mongoose';
import { getEnv } from '@/lib/env';
import {
  BtcpayConfigError,
  createBtcpayClient,
  getBtcpayConfig,
  verifyBtcpayWebhookSignature,
} from '@/lib/services/btcpay';
import { reconcileBtcpayInvoice } from '@/lib/services/paymentReconcile';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface BtcpayWebhookPayload {
  deliveryId?: string;
  webhookId?: string;
  invoiceId?: string;
  type?: string;
  storeId?: string;
}

export async function POST(request: Request): Promise<NextResponse> {
  let btcpayCfg;
  try {
    btcpayCfg = getBtcpayConfig(getEnv());
  } catch (error) {
    const msg = error instanceof BtcpayConfigError ? error.message : 'BTCPay not configured.';
    return NextResponse.json({ error: msg }, { status: 503 });
  }

  if (!btcpayCfg.webhookSecret) {
    return NextResponse.json(
      { error: 'BTCPAY_WEBHOOK_SECRET is not configured.' },
      { status: 503 }
    );
  }

  // Must read exact raw body text for HMAC verification.
  const rawBody = await request.text();
  const sigHeader = request.headers.get('btcpay-sig');

  if (!verifyBtcpayWebhookSignature(rawBody, sigHeader, btcpayCfg.webhookSecret)) {
    return NextResponse.json({ error: 'Invalid webhook signature.' }, { status: 401 });
  }

  let payload: BtcpayWebhookPayload;
  try {
    payload = JSON.parse(rawBody) as BtcpayWebhookPayload;
  } catch {
    return NextResponse.json({ error: 'Malformed JSON webhook body.' }, { status: 400 });
  }

  const invoiceId = payload.invoiceId?.trim();
  const deliveryId = payload.deliveryId?.trim() || null;
  if (!invoiceId) {
    return NextResponse.json({ received: true, ignored: true });
  }

  if (payload.storeId && payload.storeId !== btcpayCfg.storeId) {
    return NextResponse.json({ received: true, ignored: true });
  }

  try {
    await connectToDatabase();
    const client = createBtcpayClient(btcpayCfg);
    const result = await reconcileBtcpayInvoice({
      invoiceId,
      btcpayClient: client,
      deliveryId,
    });

    return NextResponse.json({
      received: true,
      invoiceId,
      status: result.status,
      activatedNow: result.activatedNow,
    });
  } catch (error) {
    // Change #5: Return 500 WITHOUT recording deliveryId so BTCPay retries cleanly.
    console.error(`[btcpay-webhook] Failed to reconcile invoice ${invoiceId}:`, error);
    return NextResponse.json(
      { error: 'Temporary error reconciling invoice; please retry.' },
      { status: 500 }
    );
  }
}
