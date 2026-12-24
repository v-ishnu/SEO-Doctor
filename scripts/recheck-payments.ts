/**
 * CLI-only script to re-check all pending/processing BTCPay invoices.
 *
 * Usage:
 *   npx tsx scripts/recheck-payments.ts
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import { connectToDatabase } from '../src/lib/db/mongoose';
import { PaymentModel } from '../src/lib/models/Payment';
import { createBtcpayClient } from '../src/lib/services/btcpay';
import { reconcileBtcpayInvoice } from '../src/lib/services/paymentReconcile';

async function main(): Promise<void> {
  await connectToDatabase();
  const client = createBtcpayClient();
  const pending = await PaymentModel.find({
    activated: false,
    status: { $in: ['pending', 'processing', 'underpaid'] },
  })
    .select({ invoiceId: 1 })
    .lean();

  console.log(`Re-checking ${pending.length} pending/processing invoice(s)...`);
  for (const row of pending) {
    try {
      const res = await reconcileBtcpayInvoice({
        invoiceId: row.invoiceId,
        btcpayClient: client,
      });
      console.log(`  ${row.invoiceId}: ${res.status} (activated=${res.activatedNow}) — ${res.message}`);
    } catch (err) {
      console.error(`  ${row.invoiceId}: ERROR —`, err instanceof Error ? err.message : err);
    }
  }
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
