import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { serializeCrawlPageDetail } from '@/lib/api/scanTypes';
import { getSessionUser } from '@/lib/auth';
import { runAllSiteChecks } from '@/lib/checks/site';
import {
  ExternalLinkCache,
  isUnverifiableFetchError,
  isUnverifiableHttpStatus,
} from '@/lib/crawler/externalLinkCache';
import { createRedisHostLimiter } from '@/lib/crawler/hostLimiter';
import type { CrawledPageRecord } from '@/lib/crawler/siteCrawler';
import { normalizeCrawlUrl } from '@/lib/crawler/urlNormalizer';
import { connectToDatabase } from '@/lib/db/mongoose';
import { getEnv, isRateLimitDisabled } from '@/lib/env';
import { fetchPage } from '@/lib/fetcher/fetchPage';
import { fetchRobotsTxt } from '@/lib/fetcher/robots';
import { fetchSitemapInfo } from '@/lib/fetcher/sitemap';
import { CrawlPageModel, type CrawlPageDocument } from '@/lib/models/CrawlPage';
import { ScanModel } from '@/lib/models/Scan';
import { calculateSiteHealthScore } from '@/lib/scoring/siteHealthScore';
import { extractPageContextForLlm } from '@/lib/services/pageSnippet';
import { ClientIpResolutionError, getHashedClientKey } from '@/lib/security/clientIp';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { checkRateLimit } from '@/lib/security/rateLimiter';
import { buildQuotaClientKey, checkOwnerManageAccess } from '@/lib/security/scanAccess';
import { evaluateCrawledPage } from '@/worker/evaluatePage';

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

  const env = getEnv();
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
      return NextResponse.json(
        { error: 'Client IP verification is unavailable. Start the app via the custom server.' },
        { status: 500 }
      );
    }
    return NextResponse.json({ error: 'Server configuration error.' }, { status: 500 });
  }
  const clientKey = buildQuotaClientKey(user, hashedIpKey);

  await connectToDatabase();
  const scan = await ScanModel.findById(id);
  if (!scan) {
    return NextResponse.json({ error: 'Scan not found.' }, { status: 404 });
  }

  const access = checkOwnerManageAccess({ scan, user, request });
  if (!access.allowed) {
    return NextResponse.json({ error: access.error }, { status: access.status });
  }

  if (!isRateLimitDisabled()) {
    const rate = await checkRateLimit({
      bucket: 'rescan-page',
      clientKey,
      limit: env.RATE_LIMIT_MAX_RESCANS,
      windowSeconds: env.RATE_LIMIT_RESCAN_WINDOW_SECONDS,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Page rescan rate limit exceeded. Please try again later.' },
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

  const host = new URL(pageDoc.url).hostname.toLowerCase();
  const hostLimiter = createRedisHostLimiter();
  const robots = await fetchRobotsTxt(pageDoc.url);

  if (robots.allowedForTarget === false) {
    pageDoc.status = 'robots_blocked';
    pageDoc.httpStatus = null;
    pageDoc.error = 'Disallowed by robots.txt';
    pageDoc.lastRescannedAt = new Date();
  } else {
    const lease = await hostLimiter.acquire(host, {
      maxConcurrency: env.CRAWL_CONCURRENCY,
      minDelayMs: env.CRAWL_HOST_DELAY_MS,
      deadlineMs: Date.now() + 30_000,
    });

    if (!lease) {
      return NextResponse.json(
        { error: 'Host is currently busy. Please retry shortly.' },
        { status: 503 }
      );
    }

    let html: string | null = null;
    let headers: Record<string, string> = {};
    try {
      const fetched = await fetchPage(pageDoc.url, { robotsAllowed: robots.allowedForTarget });
      html = fetched.html;
      headers = fetched.headers;
      pageDoc.finalUrl = fetched.finalUrl;
      pageDoc.httpStatus = fetched.status;
      pageDoc.redirectChain = fetched.redirectChain;
      pageDoc.renderMode = fetched.renderMode;
      pageDoc.responseTimeMs = fetched.responseTimeMs;
      pageDoc.htmlSizeBytes = fetched.htmlSizeBytes;
      pageDoc.jsRenderSkipped = false;

      if (isUnverifiableHttpStatus(fetched.status)) {
        pageDoc.status = 'unverifiable';
        pageDoc.error = `Could not verify (HTTP ${fetched.status})`;
      } else if (fetched.status >= 400) {
        pageDoc.status = 'failed';
        pageDoc.error = `HTTP ${fetched.status}`;
      } else if (fetched.redirectChain.length > 0) {
        pageDoc.status = 'redirect';
        pageDoc.error = fetched.playwrightNote;
      } else {
        pageDoc.status = 'ok';
        pageDoc.error = fetched.playwrightNote;
      }
    } catch (error) {
      const unv = isUnverifiableFetchError(error);
      pageDoc.status = unv ? 'unverifiable' : 'failed';
      pageDoc.httpStatus = null;
      pageDoc.error = error instanceof Error ? error.message : 'Rescan failed';
    } finally {
      await lease.release();
    }

    const sitemap = await fetchSitemapInfo(pageDoc.finalUrl ?? pageDoc.url, robots.sitemapUrls);

    const siblingDocs = await CrawlPageModel.find({
      scanId: scan._id,
      attemptId: pageDoc.attemptId,
    }).lean<CrawlPageDocument[]>();
    const crawledMap = new Map<string, CrawledPageRecord>();
    for (const s of siblingDocs) {
      crawledMap.set(s.normalizedUrl, {
        url: s.url,
        normalizedUrl: s.normalizedUrl,
        finalUrl: s.finalUrl,
        depth: s.depth,
        discoveredFrom: s.discoveredFrom,
        inboundLinks: s.inboundLinks,
        status: s.status,
        httpStatus: s.httpStatus,
        redirectChain: s.redirectChain,
        inSitemap: s.inSitemap,
        jsRenderSkipped: s.jsRenderSkipped,
        title: s.title,
        metaDescription: s.metaDescription,
        canonicalUrl: s.canonicalUrl,
        canonicalizedElsewhere: s.canonicalizedElsewhere,
        isNoindex: s.isNoindex,
        renderMode: s.renderMode,
        responseTimeMs: s.responseTimeMs,
        htmlSizeBytes: s.htmlSizeBytes,
        pageScore: s.pageScore,
        error: s.error,
      });
    }

    const externalCache = new ExternalLinkCache({
      maxUniqueLinks: 25,
      timeoutMs: Math.min(env.FETCH_TIMEOUT_MS, 6000),
      maxRedirects: env.MAX_REDIRECTS,
      userAgent: env.SCAN_USER_AGENT,
    });

    const record: CrawledPageRecord = {
      url: pageDoc.url,
      normalizedUrl: pageDoc.normalizedUrl,
      finalUrl: pageDoc.finalUrl,
      depth: pageDoc.depth,
      discoveredFrom: pageDoc.discoveredFrom,
      inboundLinks: pageDoc.inboundLinks,
      status: pageDoc.status,
      httpStatus: pageDoc.httpStatus,
      redirectChain: pageDoc.redirectChain,
      inSitemap: pageDoc.inSitemap,
      jsRenderSkipped: pageDoc.jsRenderSkipped,
      title: pageDoc.title,
      metaDescription: pageDoc.metaDescription,
      canonicalUrl: pageDoc.canonicalUrl,
      canonicalizedElsewhere: pageDoc.canonicalizedElsewhere,
      isNoindex: pageDoc.isNoindex,
      renderMode: pageDoc.renderMode,
      responseTimeMs: pageDoc.responseTimeMs,
      htmlSizeBytes: pageDoc.htmlSizeBytes,
      error: pageDoc.error,
    };

    const evaluated = await evaluateCrawledPage({
      record,
      html,
      headers,
      robots,
      sitemap,
      allowedHostname: host,
      crawledMap,
      externalLinkCache: externalCache,
    });

    pageDoc.checks = evaluated.checks;
    pageDoc.categoryScores = evaluated.categoryScores;
    pageDoc.pageScore = evaluated.pageScore;
    pageDoc.issueCounts = evaluated.issueCounts;
    pageDoc.lastRescannedAt = new Date();

    // Update cached title/desc/canonical/noindex from newly run checks
    if (html) {
      const cheerio = await import('cheerio');
      const $ = cheerio.load(html);
      const t = $('head title').first().text().trim();
      pageDoc.title = t || null;
      const d = $('head meta[name="description"]').first().attr('content')?.trim();
      pageDoc.metaDescription = d || null;
      const c = $('head link[rel="canonical"]').first().attr('href')?.trim();
      if (c && pageDoc.finalUrl) {
        const normC = normalizeCrawlUrl(c, pageDoc.finalUrl);
        const normF = normalizeCrawlUrl(pageDoc.finalUrl);
        pageDoc.canonicalUrl = normC;
        pageDoc.canonicalizedElsewhere = Boolean(normC && normF && normC !== normF);
      }
      pageDoc.isNoindex = evaluated.checks.some((ck) => ck.id === 'noindex' && ck.status === 'fail');
      const llmContext = extractPageContextForLlm(
        html,
        pageDoc.finalUrl ?? pageDoc.url,
        env.LLM_MAX_INPUT_CHARS
      );
      pageDoc.pageSnippet = llmContext.pageSnippet;
      pageDoc.imagesMissingAlt = llmContext.imagesMissingAlt;
    }
  }

  await pageDoc.save();

  // Recompute parent scan summary and site health score from all active-attempt pages.
  const allDocs = await CrawlPageModel.find({
    scanId: scan._id,
    attemptId: pageDoc.attemptId,
  }).lean<CrawlPageDocument[]>();

  const { siteChecks, crawlSummary } = runAllSiteChecks({
    pages: allDocs.map((s) => ({
      url: s.url,
      normalizedUrl: s.normalizedUrl,
      finalUrl: s.finalUrl,
      depth: s.depth,
      discoveredFrom: s.discoveredFrom,
      inboundLinks: s.inboundLinks,
      status: s.status,
      httpStatus: s.httpStatus,
      redirectChain: s.redirectChain,
      inSitemap: s.inSitemap,
      jsRenderSkipped: s.jsRenderSkipped,
      title: s.title,
      metaDescription: s.metaDescription,
      canonicalUrl: s.canonicalUrl,
      canonicalizedElsewhere: s.canonicalizedElsewhere,
      isNoindex: s.isNoindex,
      renderMode: s.renderMode,
      responseTimeMs: s.responseTimeMs,
      htmlSizeBytes: s.htmlSizeBytes,
      error: s.error,
    })),
    pagesDiscovered: scan.crawlSummary?.pagesDiscovered ?? allDocs.length,
    sitemapUrlsFound: scan.crawlSummary?.sitemapUrlsFound ?? 0,
    sitemapUrlsChecked: scan.crawlSummary?.sitemapUrlsChecked ?? 0,
    externalLinksChecked: scan.crawlSummary?.externalLinksChecked ?? 0,
    externalLinksUnchecked: scan.crawlSummary?.externalLinksUnchecked ?? 0,
    limitsHit: scan.crawlProgress?.limitsHit ?? [],
  });

  const { siteHealthScore, breakdown } = calculateSiteHealthScore({
    pageScores: allDocs.map((d) => d.pageScore ?? null),
    siteChecks,
    isPartial: crawlSummary.isPartial,
  });

  scan.siteChecks = siteChecks;
  scan.crawlSummary = crawlSummary;
  scan.siteHealthScore = siteHealthScore;
  scan.siteHealthBreakdown = breakdown;
  await scan.save();

  return NextResponse.json({
    page: serializeCrawlPageDetail(pageDoc.toObject()),
    siteHealthScore,
  });
}
