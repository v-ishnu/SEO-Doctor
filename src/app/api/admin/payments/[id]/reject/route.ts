import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { connectToDatabase } from '@/lib/db/mongoose';
import { requireAdminUser } from '@/lib/security/adminAuth';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { ManualPaymentError, rejectManualPayment } from '@/lib/services/manualPayments';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const RejectSchema = z.object({
  rejectionReason: z.string().trim().min(3, 'Rejection reason is required.').max(1000),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const originCheck = isSameOriginRequest(req);
  if (!originCheck.allowed) {
    return NextResponse.json({ error: originCheck.reason }, { status: 403 });
  }

  const auth = await requireAdminUser();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  const parsed = RejectSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Rejection reason is required.' },
      { status: 400 }
    );
  }

  try {
    await connectToDatabase();
    const updated = await rejectManualPayment({
      paymentId: id,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      rejectionReason: parsed.data.rejectionReason,
    });
    return NextResponse.json(
      {
        payment: {
          id: updated._id.toString(),
          paymentReference: updated.paymentReference,
          status: updated.status,
          rejectionReason: updated.rejectionReason,
          verifiedByEmail: updated.verifiedByEmail,
          verifiedAt: updated.verifiedAt ? updated.verifiedAt.toISOString() : null,
        },
        message: 'Payment rejected and customer notified.',
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof ManualPaymentError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ error: 'Could not reject payment.' }, { status: 500 });
  }
}
