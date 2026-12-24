import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { connectToDatabase } from '@/lib/db/mongoose';
import { requireAdminUser } from '@/lib/security/adminAuth';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { approveManualPayment, ManualPaymentError } from '@/lib/services/manualPayments';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ApproveSchema = z.object({
  adminNote: z.string().max(1000).optional(),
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
  let body: unknown = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const parsed = ApproveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid approval payload.' }, { status: 400 });
  }

  try {
    await connectToDatabase();
    const updated = await approveManualPayment({
      paymentId: id,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      adminNote: parsed.data.adminNote ?? null,
    });
    return NextResponse.json(
      {
        payment: {
          id: updated._id.toString(),
          paymentReference: updated.paymentReference,
          status: updated.status,
          verifiedByEmail: updated.verifiedByEmail,
          verifiedAt: updated.verifiedAt ? updated.verifiedAt.toISOString() : null,
          subscriptionAssigned: updated.subscriptionAssigned,
        },
        message: 'Payment approved. Use Assign Subscription separately to activate the plan.',
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof ManualPaymentError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ error: 'Could not approve payment.' }, { status: 500 });
  }
}
