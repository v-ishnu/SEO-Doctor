import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { serializeVitals } from '@/lib/api/scanTypes';
import { getSessionUser } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db/mongoose';
import { getEnv, isRateLimitDisabled } from '@/lib/env';
import { CrawlPageModel } from '@/lib/models/CrawlPage';
import { ScanModel } from '@/lib/models/Scan';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { checkRateLimit } from '@/lib/security/rateLimiter';
import { checkSignedInPremiumAccess } from '@/lib/security/scanAccess';
import { fetchCruxFieldVitals } from '@/lib/services/crux';
import { fetchPageSpeedLabVitals } from '@/lib/services/pagespeed';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string; pageId: string }> }
): Promise<NextResponse> {
  const { id, pageId } = await context.params;
  if (!mongoose.isValidObjectId(id) || !mongoose.isValidObjectId(pageId)) {
    return NextResponse.json({ error: 'Invalid scan or page ID.' }, { status: 400 });
  }

  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json(
      { error: 'Please sign in with Google to load Core Web Vitals.' },
      { status: 401 }
    );
  }

  const originCheck = isSameOriginRequest(request);
  if (!originCheck.allowed) {
    return NextResponse.json({ error: originCheck.reason }, { status: 403 });
  }

  const env = getEnv();
  const clientKey = `user:${user.id}`;

  await connectToDatabase();
  const scan = await ScanModel.findById(id)
    .select({ userId: 1, ownerTokenHash: 1, shareEnabled: 1, shareTokenHash: 1 })
    .lean();
  if (!scan) {
    return NextResponse.json({ error: 'Scan not found.' }, { status: 404 });
  }

  const access = checkSignedInPremiumAccess({ scan, user, request });
  if (!access.allowed) {
    return NextResponse.json({ error: access.error }, { status: access.status });
  }

  if (!isRateLimitDisabled()) {
    const rate = await checkRateLimit({
      bucket: 'page-vitals',
      clientKey,
      limit: env.RATE_LIMIT_MAX_VITALS,
      windowSeconds: env.RATE_LIMIT_VITALS_WINDOW_SECONDS,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Vitals request rate limit exceeded. Please try again later.' },
        { status: 429, headers: { 'Retry-After': String(rate.retryAfterSeconds) } }
      );
    }
  }

  const pageDoc = await CrawlPageModel.findOne({
    _id: new mongoose.Types.ObjectId(pageId),
    scanId: new mongoose.Types.ObjectId(id),
  });
  if (!pageDoc) {
    return NextResponse.json({ error: 'Crawled page not found.' }, { status: 404 });
  }

  const targetUrl = pageDoc.finalUrl ?? pageDoc.url;
  const [field, lab] = await Promise.all([
    fetchCruxFieldVitals(targetUrl),
    fetchPageSpeedLabVitals(targetUrl, { strategy: 'mobile' }),
  ]);

  pageDoc.coreWebVitals = { field, lab };
  await pageDoc.save();

  return NextResponse.json({
    coreWebVitals: serializeVitals(pageDoc.coreWebVitals),
  });
}
