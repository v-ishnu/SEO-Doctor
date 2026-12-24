import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db/mongoose';
import { ScanModel } from '@/lib/models/Scan';
import { getQueueForMode } from '@/lib/queue/scanQueue';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { checkOwnerManageAccess } from '@/lib/security/scanAccess';
import { mongoUsageQuotaStore } from '@/lib/services/usageQuota';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const { id } = await context.params;
  if (!mongoose.isValidObjectId(id)) {
    return NextResponse.json({ error: 'Invalid scan ID.' }, { status: 400 });
  }

  const user = await getSessionUser();
  if (user) {
    const originCheck = isSameOriginRequest(request);
    if (!originCheck.allowed) {
      return NextResponse.json({ error: originCheck.reason }, { status: 403 });
    }
  }

  await connectToDatabase();
  const scan = await ScanModel.findById(id);
  if (!scan) {
    return NextResponse.json({ error: 'Scan not found.' }, { status: 404 });
  }

  const access = checkOwnerManageAccess({ scan, user, request });
  if (!access.allowed) {
    return NextResponse.json({ error: access.error }, { status: access.status });
  }

  if (scan.status === 'completed' || scan.status === 'failed' || scan.status === 'cancelled') {
    return NextResponse.json({ status: scan.status, cancelRequested: scan.cancelRequested });
  }

  scan.cancelRequested = true;
  let refundedNow = false;
  if (scan.status === 'queued') {
    scan.status = 'cancelled';
    scan.error = 'Scan was cancelled before starting.';
    if (scan.crawlProgress) {
      scan.crawlProgress.currentStep = 'Cancelled';
      scan.crawlProgress.completedAt = new Date();
      if (!scan.crawlProgress.limitsHit.includes('cancelled')) {
        scan.crawlProgress.limitsHit.push('cancelled');
      }
    }
    if (scan.quotaCharged && scan.userId && scan.quotaPeriod) {
      scan.quotaCharged = false;
      refundedNow = true;
    }
    if (scan.jobId) {
      try {
        const queue = getQueueForMode(scan.mode);
        await queue.remove(scan.jobId);
      } catch {
        // Worker will also see cancelRequested=true if already picked up.
      }
    }
  }
  await scan.save();

  if (refundedNow && scan.userId && scan.quotaPeriod) {
    try {
      await mongoUsageQuotaStore.refund({
        userId: scan.userId.toString(),
        period: scan.quotaPeriod,
        metric: 'siteScansUsed',
      });
    } catch {
      // Ignore transient refund errors
    }
  }

  return NextResponse.json({
    id: scan._id.toString(),
    status: scan.status,
    cancelRequested: scan.cancelRequested,
  });
}
