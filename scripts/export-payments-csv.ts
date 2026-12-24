/**
 * CLI-only accounting export of ALL payment records across all users.
 *
 * Usage:
 *   npx tsx scripts/export-payments-csv.ts [outputPath]
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import { connectToDatabase } from '../src/lib/db/mongoose';
import { buildCsvDocument } from '../src/lib/export/csv';
import { PaymentModel } from '../src/lib/models/Payment';

async function main(): Promise<void> {
  const outPath = process.argv[2]?.trim() || 'payments-accounting.csv';
  await connectToDatabase();
  const payments = await PaymentModel.find({}).sort({ createdAt: -1 }).lean();

  const headers = [
    'invoice_id',
    'user_id',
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
    'review_reason',
  ];

  const rows = payments.map((p) => [
    p.invoiceId,
    p.userId.toString(),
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
    p.reviewReason ?? '',
  ]);

  fs.writeFileSync(outPath, buildCsvDocument(headers, rows), 'utf8');
  console.log(`Exported ${payments.length} payment record(s) to ${outPath}`);
  await mongoose.disconnect();
}

const isDirect =
  Boolean(process.argv[1]) &&
  pathToFileURL(path.resolve(process.argv[1]!)).href === import.meta.url;

if (isDirect) {
  main().catch(async (err) => {
    console.error(err instanceof Error ? err.message : err);
    try {
      await mongoose.disconnect();
    } catch {
      // ignore
    }
    process.exit(1);
  });
}
