import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db/mongoose';
import { buildCsvDocument } from '@/lib/export/csv';
import { PaymentModel } from '@/lib/models/Payment';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(): Promise<NextResponse> {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Please sign in to export payments.' }, { status: 401 });
  }

  await connectToDatabase();
  const payments = await PaymentModel.find({
    userId: new mongoose.Types.ObjectId(user.id),
  })
    .sort({ createdAt: -1 })
    .lean();

  const headers = [
    'invoice_id',
    'date',
    'settled_at',
    'network',
    'plan',
    'duration',
    'status',
    'additional_status',
    'amount_btc',
    'expected_btc',
    'amount_inr',
    'exchange_rate_inr_per_btc',
    'period_start',
    'period_end',
    'paid_late',
    'paid_over',
    'paid_partial',
  ];

  const rows = payments.map((p) => [
    p.invoiceId,
    p.createdAt.toISOString(),
    p.settledAt ? p.settledAt.toISOString() : '',
    p.network,
    p.plan,
    p.duration,
    p.status,
    p.additionalStatus ?? '',
    p.amountBtc ?? '',
    p.expectedBtc ?? '',
    p.amountInr,
    p.exchangeRateInrPerBtc ?? '',
    p.periodStart ? p.periodStart.toISOString() : '',
    p.periodEnd ? p.periodEnd.toISOString() : '',
    p.paidLate ? 'true' : 'false',
    p.paidOver ? 'true' : 'false',
    p.paidPartial ? 'true' : 'false',
  ]);

  const csv = buildCsvDocument(headers, rows);

  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="seo-doctor-payments.csv"',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    },
  });
}
