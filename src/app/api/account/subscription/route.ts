import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db/mongoose';
import { getUserSubscriptionSnapshot } from '@/lib/services/subscriptions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Returns the authenticated user's canonical, server-verified subscription snapshot.
 * Used by ProfileMenu and BillingClient for live state sync without logout/login.
 */
export async function GET(): Promise<NextResponse> {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  await connectToDatabase();
  const subscription = await getUserSubscriptionSnapshot(user.id);
  return NextResponse.json(
    { subscription },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
