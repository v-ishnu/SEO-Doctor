import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionUser } from '@/lib/auth';
import { normalizeCrawlUrl, prepareFetchUrl } from '@/lib/crawler/urlNormalizer';
import { connectToDatabase } from '@/lib/db/mongoose';
import { getEnv, isRateLimitDisabled } from '@/lib/env';
import { ScanModel, type ScanMode } from '@/lib/models/Scan';
import { getPlanLimits } from '@/lib/plans';
import { getQueueForMode } from '@/lib/queue/scanQueue';
import { ClientIpResolutionError, getHashedClientKey } from '@/lib/security/clientIp';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { generateOwnerToken, hashOwnerToken } from '@/lib/security/ownerToken';
import { checkRateLimit } from '@/lib/security/rateLimiter';
import { buildQuotaClientKey } from '@/lib/security/scanAccess';
import {
  resolveAndValidateHost,
  UrlValidationError,
  validateAndNormalizeUrl,
} from '@/lib/security/urlValidator';
import { mongoUsageQuotaStore, reserveMonthlyQuota } from '@/lib/services/usageQuota';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const createScanSchema = z.object({
  url: z.string().trim().max(2048, 'URL is too long.').optional(),
  urls: z.array(z.string().trim().max(2048)).optional(),
  mode: z.enum(['single', 'list', 'site']).default('site'),
  crawlStrategy: z.enum(['sitemap', 'links']).default('sitemap'),
  pageLimit: z.union([z.null(), z.coerce.number().int().min(0)]).optional(),
});

export async function POST(request: Request): Promise<NextResponse> {
  let env;
  try {
    env = getEnv();
  } catch {
    return NextResponse.json({ error: 'Server configuration error.' }, { status: 500 });
  }

  const user = await getSessionUser();
  if (user) {
    const originCheck = isSameOriginRequest(request);
    if (!originCheck.allowed) {
      return NextResponse.json({ error: originCheck.reason }, { status: 403 });
    }
  }

  let hashedIpKey: string;
  try {
    hashedIpKey = getHashedClientKey(request);
  } catch (error) {
    if (error instanceof ClientIpResolutionError) {
      console.error('[POST /api/scans] Client IP verification failed:', error.message);
      return NextResponse.json(
        { error: 'Client IP verification is unavailable. Start the app via the custom server.' },
        { status: 500 }
      );
    }
    return NextResponse.json({ error: 'Server configuration error.' }, { status: 500 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsedBody = createScanSchema.safeParse(body);
  if (!parsedBody.success) {
    return NextResponse.json(
      { error: parsedBody.error.issues[0]?.message ?? 'Invalid request payload.' },
      { status: 400 }
    );
  }

  const mode: ScanMode = parsedBody.data.mode;
  const crawlStrategy = parsedBody.data.crawlStrategy;
  const isMultiPage = mode === 'site' || mode === 'list';

  // Guests can run single-page scans only.
  if (isMultiPage && !user) {
    return NextResponse.json(
      {
        error: 'Please sign in with Google to run multi-page or sitemap scans. Guests can run single-page scans only.',
      },
      { status: 401 }
    );
  }

  const clientKey = buildQuotaClientKey(user, hashedIpKey);
  const planLimits = user ? getPlanLimits(user.plan, env) : null;

  // Enforce burst rate limits (keyed by userId for signed-in users, HMAC IP for guests).
  if (!isRateLimitDisabled()) {
    try {
      const rate = await checkRateLimit({
        bucket: isMultiPage ? 'create-site-scan' : 'create-scan',
        clientKey,
        limit: isMultiPage ? env.RATE_LIMIT_MAX_SITE_SCANS : env.RATE_LIMIT_MAX_SCANS,
        windowSeconds: isMultiPage
          ? env.RATE_LIMIT_SITE_WINDOW_SECONDS
          : env.RATE_LIMIT_WINDOW_SECONDS,
      });

      if (!rate.allowed) {
        return NextResponse.json(
          {
            error: isMultiPage
              ? 'Site/multi-URL scan rate limit exceeded. Please wait before starting another crawl.'
              : 'Rate limit exceeded. Please wait before submitting another scan.',
          },
          {
            status: 429,
            headers: {
              'Retry-After': String(rate.retryAfterSeconds),
              'X-RateLimit-Limit': String(rate.limit),
              'X-RateLimit-Remaining': String(rate.remaining),
            },
          }
        );
      }
    } catch (error) {
      console.error('[POST /api/scans] Rate limiter error:', error);
      return NextResponse.json(
        { error: 'Scan queue service is temporarily unavailable.' },
        { status: 503 }
      );
    }
  }

  let primaryInputUrl = '';
  let normalizedUrl = '';
  let inputUrls: string[] = [];
  let pageLimit: number | null = null;

  if (mode === 'list') {
    const rawList = parsedBody.data.urls ?? [];
    if (rawList.length === 0) {
      return NextResponse.json(
        { error: 'Please enter at least one http:// or https:// URL.' },
        { status: 400 }
      );
    }
    const maxAllowed = planLimits!.maxPagesPerScan;
    if (rawList.length > maxAllowed) {
      return NextResponse.json(
        {
          error: `Too many URLs (${rawList.length}). Your ${planLimits!.label} plan allows up to ${maxAllowed.toLocaleString()} pages per scan.`,
        },
        { status: 400 }
      );
    }

    const deduped = new Map<string, string>();
    const checkedHosts = new Set<string>();
    for (const rawEntry of rawList) {
      const fetchUrl = prepareFetchUrl(rawEntry);
      if (!fetchUrl) {
        return NextResponse.json(
          { error: `Invalid or blocked URL in list: "${rawEntry}"` },
          { status: 400 }
        );
      }
      const key = normalizeCrawlUrl(fetchUrl);
      if (!key || deduped.has(key)) continue;

      try {
        const parsed = new URL(fetchUrl);
        if (!checkedHosts.has(parsed.hostname.toLowerCase())) {
          await resolveAndValidateHost(parsed.hostname);
          checkedHosts.add(parsed.hostname.toLowerCase());
        }
      } catch (error) {
        if (error instanceof UrlValidationError) {
          return NextResponse.json({ error: error.message, code: error.code }, { status: 400 });
        }
        return NextResponse.json({ error: `Unable to validate URL: ${rawEntry}` }, { status: 400 });
      }
      deduped.set(key, fetchUrl);
    }

    inputUrls = [...deduped.values()];
    if (inputUrls.length === 0) {
      return NextResponse.json({ error: 'No valid URLs found in the submitted list.' }, { status: 400 });
    }
    primaryInputUrl = inputUrls[0]!;
    normalizedUrl = primaryInputUrl;
    pageLimit = Math.min(inputUrls.length, maxAllowed);
  } else {
    const rawUrl = parsedBody.data.url?.trim() ?? '';
    if (!rawUrl) {
      return NextResponse.json({ error: 'Please enter a website URL.' }, { status: 400 });
    }

    if (mode === 'site') {
      const maxAllowed = planLimits!.maxPagesPerScan;
      const requested = parsedBody.data.pageLimit;
      if (requested !== undefined && requested !== null && requested > 0) {
        pageLimit = Math.min(requested, maxAllowed);
      } else {
        pageLimit = maxAllowed;
      }
    }

    try {
      const urlObj = validateAndNormalizeUrl(rawUrl);
      await resolveAndValidateHost(urlObj.hostname);
      normalizedUrl = urlObj.toString();
      primaryInputUrl = rawUrl;
    } catch (error) {
      if (error instanceof UrlValidationError) {
        return NextResponse.json({ error: error.message, code: error.code }, { status: 400 });
      }
      return NextResponse.json({ error: 'Unable to validate URL.' }, { status: 400 });
    }
  }

  await connectToDatabase();

  // Atomically reserve monthly scan quota for both `site` and `list` scans (Requirement #4).
  let quotaPeriod: string | null = null;
  let quotaCharged = false;
  let remainingSiteScans: number | null = null;
  if (isMultiPage && user && planLimits) {
    const reservation = await reserveMonthlyQuota({
      userId: user.id,
      plan: user.plan,
      metric: 'siteScansUsed',
      limitsOverride: planLimits,
    });
    if (!reservation.allowed) {
      const windowLabel = reservation.window === 'week' ? 'Weekly' : 'Monthly';
      const resetLabel =
        reservation.window === 'week'
          ? `Monday, ${reservation.resetAt.slice(0, 10)} 00:00 UTC`
          : `${reservation.resetAt.slice(0, 10)} (UTC)`;
      return NextResponse.json(
        {
          error: `${windowLabel} site scan limit reached (${reservation.limit}/${reservation.limit} used on ${planLimits.label} plan). Resets ${resetLabel}.`,
          code: 'PLAN_QUOTA_EXCEEDED',
          window: reservation.window,
          period: reservation.period,
          remaining: 0,
          limit: reservation.limit,
          resetAt: reservation.resetAt,
        },
        { status: 429 }
      );
    }
    quotaPeriod = reservation.period;
    quotaCharged = true;
    remainingSiteScans = reservation.remaining;
  }

  // Only guest single-page scans need a client-side ownerToken.
  const ownerToken = user ? null : generateOwnerToken();
  const ownerTokenHash = ownerToken ? hashOwnerToken(ownerToken) : null;

  try {
    const scan = await ScanModel.create({
      userId: user ? new mongoose.Types.ObjectId(user.id) : null,
      planAtScan: user ? user.plan : 'guest',
      shareEnabled: false,
      shareTokenHash: null,
      quotaPeriod,
      quotaCharged,
      inputUrl: primaryInputUrl,
      inputUrls,
      normalizedUrl,
      mode,
      crawlStrategy: mode === 'site' ? crawlStrategy : 'links',
      pageLimit,
      status: 'queued',
      cancelRequested: false,
      phase: isMultiPage ? 2 : 1,
      ownerTokenHash,
      clientKey,
      crawlProgress: isMultiPage
        ? {
            currentStep: 'Queued (waiting for site-crawl worker)',
            currentUrl: null,
            pagesDiscovered: mode === 'list' ? inputUrls.length : 1,
            pagesCrawled: 0,
            pagesFailed: 0,
            pagesQueued: mode === 'list' ? inputUrls.length : 1,
            sitemapUrlsFound: 0,
            sitemapUrlsChecked: 0,
            etaSeconds: null,
            urlTrapsStopped: 0,
            urlTrapSamples: [],
            limitsHit: [],
            startedAt: null,
            completedAt: null,
          }
        : null,
    });

    const queue = getQueueForMode(mode);
    const job = await queue.add(
      mode === 'site' ? 'scan-site' : mode === 'list' ? 'scan-list' : 'scan-single-page',
      {
        scanId: scan._id.toString(),
        url: normalizedUrl,
        mode,
      }
    );

    scan.jobId = job.id ? String(job.id) : null;
    await scan.save();

    return NextResponse.json(
      {
        id: scan._id.toString(),
        mode: scan.mode,
        crawlStrategy: scan.crawlStrategy ?? 'sitemap',
        pageLimit: scan.pageLimit,
        planAtScan: scan.planAtScan,
        status: scan.status,
        normalizedUrl: scan.normalizedUrl,
        ownerToken,
        remainingSiteScans,
        createdAt: scan.createdAt.toISOString(),
      },
      { status: 202 }
    );
  } catch (error) {
    if (quotaCharged && user && quotaPeriod) {
      try {
        await mongoUsageQuotaStore.refund({
          userId: user.id,
          period: quotaPeriod,
          metric: 'siteScansUsed',
        });
      } catch {
        // Ignore refund error during failure cleanup.
      }
    }
    console.error('[POST /api/scans] Failed to enqueue scan:', error);
    return NextResponse.json(
      { error: 'Could not queue the scan right now. Please try again shortly.' },
      { status: 500 }
    );
  }
}
