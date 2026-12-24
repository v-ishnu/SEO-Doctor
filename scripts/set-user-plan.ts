/**
 * CLI-only utility to manually assign a user's plan (`free` | `pro` | `agency`)
 * for testing. There is intentionally NO API endpoint or UI to change plans.
 *
 * Usage:
 *   npx tsx scripts/set-user-plan.ts user@example.com pro
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import { connectToDatabase } from '../src/lib/db/mongoose';
import { UserModel } from '../src/lib/models/User';
import { USER_PLANS, type UserPlan } from '../src/lib/plans';

export function assertCliInvocation(argv1: string | undefined, moduleUrl: string): void {
  if (!argv1) {
    throw new Error('set-user-plan can only be executed from the command line.');
  }
  const entryUrl = pathToFileURL(path.resolve(argv1)).href;
  if (entryUrl !== moduleUrl) {
    throw new Error('set-user-plan can only be executed directly from the command line.');
  }
}

async function runCli(): Promise<void> {
  assertCliInvocation(process.argv[1], import.meta.url);

  const email = process.argv[2]?.trim().toLowerCase();
  const plan = process.argv[3]?.trim().toLowerCase() as UserPlan | undefined;

  if (!email || !plan || !USER_PLANS.includes(plan)) {
    console.error('Usage: npx tsx scripts/set-user-plan.ts <email> <free|pro|agency>');
    process.exit(1);
  }

  await connectToDatabase();
  const updated = await UserModel.findOneAndUpdate(
    { email },
    { $set: { plan } },
    { new: true }
  ).lean();

  if (!updated) {
    console.error(`No user found with email: ${email}`);
    await mongoose.disconnect();
    process.exit(1);
  }

  console.log(`Updated plan for ${email} -> ${updated.plan}`);
  await mongoose.disconnect();
}

const isDirectExecution =
  Boolean(process.argv[1]) &&
  pathToFileURL(path.resolve(process.argv[1]!)).href === import.meta.url;

if (isDirectExecution) {
  runCli().catch(async (err) => {
    console.error(err instanceof Error ? err.message : err);
    try {
      await mongoose.disconnect();
    } catch {
      // ignore
    }
    process.exit(1);
  });
}
