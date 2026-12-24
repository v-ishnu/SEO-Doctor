import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db/mongoose';
import { resolveUserQuotaContext } from '@/lib/services/quotaAllocations';
import { getUserUsageSummary } from '@/lib/services/usageQuota';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(): Promise<NextResponse> {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Please sign in to view account usage.' }, { status: 401 });
  }

  await connectToDatabase();
  const quotaContext = await resolveUserQuotaContext(user.id);
  const summary = await getUserUsageSummary({
    userId: user.id,
    plan: quotaContext.plan,
    quotaContext,
  });

  return NextResponse.json(summary, {
    headers: {
      'Cache-Control': 'no-store',
    },
  });
}
