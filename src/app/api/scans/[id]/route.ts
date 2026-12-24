import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { serializeScan } from '@/lib/api/scanTypes';
import { getSessionUser } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db/mongoose';
import { getEnv, isRateLimitDisabled } from '@/lib/env';
import { ScanModel } from '@/lib/models/Scan';
import { ClientIpResolutionError, getHashedClientKey } from '@/lib/security/clientIp';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { checkRateLimit } from '@/lib/security/rateLimiter';
import { buildQuotaClientKey, canViewScan } from '@/lib/security/scanAccess';
import { deleteOwnedScan } from '@/lib/services/scanDeletion';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const { id } = await context.params;
  if (!mongoose.isValidObjectId(id)) {
    return NextResponse.json({ error: 'Invalid scan ID.' }, { status: 400 });
  }

  const user = await getSessionUser();

  try {
    const env = getEnv();
    const hashedIpKey = getHashedClientKey(request);
    const clientKey = buildQuotaClientKey(user, hashedIpKey);

    if (!isRateLimitDisabled()) {
      const rate = await checkRateLimit({
        bucket: 'read-scan',
        clientKey,
        limit: env.RATE_LIMIT_MAX_STATUS_READS,
        windowSeconds: env.RATE_LIMIT_STATUS_WINDOW_SECONDS,
      });

      if (!rate.allowed) {
        return NextResponse.json(
          { error: 'Too many status requests. Please slow down.' },
          {
            status: 429,
            headers: {
              'Retry-After': String(rate.retryAfterSeconds),
            },
          }
        );
      }
    }
  } catch (error) {
    if (error instanceof ClientIpResolutionError) {
      console.error('[GET /api/scans/:id] Client IP verification failed:', error.message);
      return NextResponse.json(
        { error: 'Client IP verification is unavailable. Start the app via the custom server.' },
        { status: 500 }
      );
    }
    console.error('[GET /api/scans/:id] Rate limiter error:', error);
    return NextResponse.json(
      { error: 'Service temporarily unavailable.' },
      { status: 503 }
    );
  }

  try {
    await connectToDatabase();
    const scan = await ScanModel.findById(id).lean();
    if (!scan) {
      return NextResponse.json({ error: 'Scan not found.' }, { status: 404 });
    }

    const viewAccess = canViewScan({ scan, user, request });
    if (!viewAccess.allowed) {
      return NextResponse.json(
        {
          error: user
            ? 'You do not have access to this report. Ask the owner for a valid share link.'
            : 'This report is private. Sign in as the owner or open a valid share link.',
        },
        { status: 403, headers: { 'Referrer-Policy': 'no-referrer' } }
      );
    }

    return NextResponse.json(serializeScan(scan, { isOwner: viewAccess.isOwner }), {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
      },
    });
  } catch (error) {
    console.error('[GET /api/scans/:id] Error loading scan:', error);
    return NextResponse.json({ error: 'Failed to load scan report.' }, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const originCheck = isSameOriginRequest(request);
  if (!originCheck.allowed) {
    return NextResponse.json({ error: originCheck.reason }, { status: 403 });
  }

  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Please sign in to delete a scan.' }, { status: 401 });
  }

  const { id } = await context.params;
  if (!mongoose.isValidObjectId(id)) {
    return NextResponse.json({ error: 'Invalid scan ID.' }, { status: 400 });
  }

  try {
    await connectToDatabase();
    const result = await deleteOwnedScan({ scanId: id, userId: user.id });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json(
      {
        deleted: true,
        deletedId: result.deletedId,
        quotaRestored: false,
        message: 'Scan deleted. Consumed monthly scan quota is preserved.',
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('[DELETE /api/scans/:id] Error deleting scan:', error);
    return NextResponse.json({ error: 'Failed to delete scan.' }, { status: 500 });
  }
}
