import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db/mongoose';
import { ManualPaymentModel } from '@/lib/models/ManualPayment';
import { isAdminUser } from '@/lib/security/adminAuth';
import { readPaymentScreenshot } from '@/lib/security/paymentProofStorage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  const { id } = await context.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return NextResponse.json({ error: 'Invalid payment ID.' }, { status: 400 });
  }

  await connectToDatabase();
  const payment = await ManualPaymentModel.findById(id)
    .select({ userId: 1, screenshotFilename: 1, screenshotMimeType: 1 })
    .lean();

  if (!payment || !payment.screenshotFilename || !payment.screenshotMimeType) {
    return NextResponse.json({ error: 'Screenshot not found.' }, { status: 404 });
  }

  const isOwner = payment.userId.toString() === user.id;
  if (!isOwner && !(await isAdminUser(user))) {
    return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
  }

  const fileBuffer = await readPaymentScreenshot(payment.screenshotFilename);
  if (!fileBuffer) {
    return NextResponse.json({ error: 'Screenshot file unavailable.' }, { status: 404 });
  }

  return new NextResponse(new Uint8Array(fileBuffer), {
    status: 200,
    headers: {
      'Content-Type': payment.screenshotMimeType,
      'Content-Disposition': 'inline',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
  });
}
