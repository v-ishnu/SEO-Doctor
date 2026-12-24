import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionUser } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db/mongoose';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { bulkDeleteOwnedScans } from '@/lib/services/scanDeletion';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const BulkDeleteSchema = z.object({
  scanIds: z.array(z.string().trim().min(1)).min(1).max(50),
});

export async function POST(req: NextRequest): Promise<NextResponse> {
  const originCheck = isSameOriginRequest(req);
  if (!originCheck.allowed) {
    return NextResponse.json({ error: originCheck.reason }, { status: 403 });
  }

  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Please sign in to delete scans.' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = BulkDeleteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Please select between 1 and 50 scans to delete.' },
      { status: 400 }
    );
  }

  try {
    await connectToDatabase();
    const result = await bulkDeleteOwnedScans({
      scanIds: parsed.data.scanIds,
      userId: user.id,
    });

    return NextResponse.json(
      {
        ...result,
        quotaRestored: false,
        message: `Deleted ${result.deletedCount} scan(s). Consumed monthly scan quota is preserved.`,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('[POST /api/scans/bulk-delete] Error:', error);
    return NextResponse.json({ error: 'Failed to delete selected scans.' }, { status: 500 });
  }
}
