/**
 * CLI-only script to approve or reject `needs_review` / `underpaid` BTCPay
 * payments safely (idempotent — safe to run twice).
 *
 * Usage:
 *   npx tsx scripts/review-payment.ts <invoiceId> <approve|reject> [note]
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import { connectToDatabase } from '../src/lib/db/mongoose';
import { applyManualPaymentReview } from '../src/lib/services/paymentReconcile';

export function assertCliOnly(argv1: string | undefined, moduleUrl: string): void {
  if (!argv1 || pathToFileURL(path.resolve(argv1)).href !== moduleUrl) {
    throw new Error('review-payment can only be executed directly from the command line.');
  }
}

async function main(): Promise<void> {
  assertCliOnly(process.argv[1], import.meta.url);

  const invoiceId = process.argv[2]?.trim();
  const decision = process.argv[3]?.trim().toLowerCase();
  const note = process.argv.slice(4).join(' ').trim() || undefined;

  if (!invoiceId || (decision !== 'approve' && decision !== 'reject')) {
    console.error('Usage: npx tsx scripts/review-payment.ts <invoiceId> <approve|reject> [note]');
    process.exit(1);
  }

  await connectToDatabase();
  const result = await applyManualPaymentReview({
    invoiceId,
    decision,
    note,
  });

  console.log(result.message, `(changed=${result.changed}, status=${result.status})`);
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
