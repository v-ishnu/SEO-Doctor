import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db/mongoose';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import {
  deletePaymentScreenshot,
  MAX_PROOF_SIZE_BYTES,
  savePaymentScreenshot,
} from '@/lib/security/paymentProofStorage';
import { checkRateLimit } from '@/lib/security/rateLimiter';
import {
  ManualPaymentError,
  submitManualPaymentProof,
} from '@/lib/services/manualPayments';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest): Promise<NextResponse> {
  const originCheck = isSameOriginRequest(req);
  if (!originCheck.allowed) {
    return NextResponse.json({ error: originCheck.reason }, { status: 403 });
  }

  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Please sign in to submit payment proof.' }, { status: 401 });
  }

  const limit = await checkRateLimit({
    bucket: 'manual-btc-submit',
    clientKey: user.id,
    limit: 10,
    windowSeconds: 3600,
  });
  if (!limit.allowed) {
    return NextResponse.json(
      { error: 'Too many payment proof submissions. Please try again later.' },
      { status: 429 }
    );
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json({ error: 'Invalid multipart form data.' }, { status: 400 });
  }

  const paymentReference = String(formData.get('paymentReference') ?? '').trim();
  const transactionId = String(formData.get('transactionId') ?? '').trim();
  const submittedAmountBtc = String(formData.get('submittedAmountBtc') ?? '').trim();
  const customerNotes = String(formData.get('customerNotes') ?? '').trim();
  const fileEntry = formData.get('screenshot');

  if (!paymentReference) {
    return NextResponse.json({ error: 'Payment reference ID is required.' }, { status: 400 });
  }
  if (!transactionId) {
    return NextResponse.json({ error: 'Bitcoin Transaction ID (TXID) is required.' }, { status: 400 });
  }
  if (!submittedAmountBtc) {
    return NextResponse.json({ error: 'Amount sent in BTC is required.' }, { status: 400 });
  }
  if (!(fileEntry instanceof File)) {
    return NextResponse.json(
      { error: 'Payment screenshot image (JPG, PNG, or WebP) is required.' },
      { status: 400 }
    );
  }
  if (fileEntry.size > MAX_PROOF_SIZE_BYTES) {
    return NextResponse.json(
      { error: 'Screenshot exceeds maximum allowed size of 5 MB.' },
      { status: 400 }
    );
  }

  const arrayBuffer = await fileEntry.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  let saved: { filename: string; mimeType: string; sizeBytes: number };
  try {
    saved = await savePaymentScreenshot(buffer);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Invalid screenshot upload.' },
      { status: 400 }
    );
  }

  try {
    await connectToDatabase();
    const updated = await submitManualPaymentProof({
      userId: user.id,
      paymentReference,
      transactionId,
      submittedAmountBtc,
      customerNotes: customerNotes || null,
      screenshotFilename: saved.filename,
      screenshotMimeType: saved.mimeType,
      screenshotSizeBytes: saved.sizeBytes,
    });

    return NextResponse.json(
      {
        payment: {
          id: updated._id.toString(),
          paymentReference: updated.paymentReference,
          subscriptionPlanId: updated.subscriptionPlanId,
          duration: updated.duration,
          expectedAmountInr: updated.expectedAmountInr,
          expectedAmountBtc: updated.expectedAmountBtc,
          submittedAmountBtc: updated.submittedAmountBtc,
          transactionId: updated.transactionId,
          status: updated.status,
          submittedAt: updated.submittedAt ? updated.submittedAt.toISOString() : null,
        },
        message:
          'Payment proof submitted and queued for manual admin verification. Your subscription will be activated only after verification.',
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    await deletePaymentScreenshot(saved.filename);
    if (err instanceof ManualPaymentError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ error: 'Could not submit payment proof.' }, { status: 500 });
  }
}
