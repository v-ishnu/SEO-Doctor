import crypto from 'node:crypto';
import * as cheerio from 'cheerio';
import { runAllChecks } from '@/lib/checks';
import { runAllSiteChecks } from '@/lib/checks/site';
import { createRedisHostLimiter } from '@/lib/crawler/hostLimiter';
import { resolveEffectiveCrawlLimits } from '@/lib/crawler/scaling';
import type { CrawledPageRecord } from '@/lib/crawler/siteCrawler';
import {
  isLikelyHtmlUrl,
  isSameCrawlHost,
  normalizeCrawlUrl,
  prepareFetchUrl,
} from '@/lib/crawler/urlNormalizer';
import { connectToDatabase } from '@/lib/db/mongoose';
import { getEnv } from '@/lib/env';
import { fetchPage } from '@/lib/fetcher/fetchPage';
import { fetchRobotsTxt, type RobotsInfo } from '@/lib/fetcher/robots';
import {
  collectSitemapUrls,
  fetchSitemapInfo,
  type SitemapInfo,
} from '@/lib/fetcher/sitemap';
import { CrawlPageModel } from '@/lib/models/CrawlPage';
import {
  ScanModel,
  type CrawlLimitReason,
  type CrawlProgressDoc,
  type LabVitalsDoc,
  type ScanMode,
} from '@/lib/models/Scan';
import { ScanExecutionModel } from '@/lib/models/ScanExecution';
import { calculateScores } from '@/lib/scoring/calculateScore';
import { calculateSiteHealthScore } from '@/lib/scoring/siteHealthScore';
import { SafeFetchError } from '@/lib/security/safeFetch';
import { UrlValidationError } from '@/lib/security/urlValidator';
import { fetchCruxFieldVitals } from '@/lib/services/crux';
import { extractPageContextForLlm } from '@/lib/services/pageSnippet';
import { fetchPageSpeedLabVitals } from '@/lib/services/pagespeed';
import {
  mongoUsageQuotaStore,
  shouldRefundScanQuota,
} from '@/lib/services/usageQuota';
import { ScanTimer } from '@/lib/telemetry/scanTimings';
import {
  createMongoCrawlQueueStore,
  createMongoPageStore,
  runBatchedCrawl,
  type CrawlQueueSeedInput,
} from '@/worker/crawlBatchRunner';
import {
  executeIdempotentSiteAttempt,
  mongoAttemptStore,
} from '@/worker/crawlPersistence';

function toPublicErrorMessage(error: unknown): string {
  if (error instanceof SafeFetchError || error instanceof UrlValidationError) {
    return error.message;
  }
  return 'The audit could not be completed due to an unexpected error. Please try again.';
}

async function refundScanQuotaOnce(scanId: string): Promise<void> {
  // Atomically clear `quotaCharged` first so retried failures can never double-refund.
  const refunded = await ScanModel.findOneAndUpdate(
    { _id: scanId, quotaCharged: true, userId: { $ne: null }, quotaPeriod: { $ne: null } },
    { $set: { quotaCharged: false } },
    { new: false }
  ).lean();
  if (!refunded?.userId || !refunded.quotaPeriod) return;
  try {
    await mongoUsageQuotaStore.refund({
      userId: refunded.userId.toString(),
      period: refunded.quotaPeriod,
      metric: 'siteScansUsed',
    });
    if (refunded.lastExecutionId) {
      await ScanExecutionModel.updateOne(
        { executionId: refunded.lastExecutionId },
        { $set: { status: 'refunded', quotaCharged: false, completedAt: new Date() } }
      );
    }
  } catch (err) {
    console.error(`[worker] Failed to refund scan quota for scanId=${scanId}:`, err);
  }
}

async function processSingleScanJob(
  scanId: string,
  normalizedUrl: string,
  jobEnqueuedAtMs?: number
): Promise<void> {
  const timer = new ScanTimer({
    scanId,
    mode: 'single',
    url: normalizedUrl,
    jobEnqueuedAtMs,
  });

  await connectToDatabase();
  const env = getEnv();

  const scan = await ScanModel.findById(scanId);
  if (!scan) {
    throw new Error(`Scan record not found: ${scanId}`);
  }
  if (scan.cancelRequested || scan.status === 'cancelled') {
    scan.status = 'cancelled';
    await timer.timeDbWrite('save', () => scan.save());
    return;
  }

  scan.status = 'running';
  scan.error = null;
  await timer.timeDbWrite('save', () => scan.save());

  try {
    const robotsStart = Date.now();
    const robots = await fetchRobotsTxt(normalizedUrl);
    timer.robotsMs = Date.now() - robotsStart;
    const robotsAllowed = robots.allowedForTarget;

    if (robotsAllowed === false) {
      const checks = await runAllChecks({
        initialUrl: normalizedUrl,
        finalUrl: null,
        httpStatus: null,
        headers: {},
        redirectChain: [],
        html: null,
        $: null,
        robots,
        sitemap: null,
        onCheckTiming: (id, ms) => {
          if (id === 'broken-links') timer.linkChecksMs = ms;
          if (id === 'sitemap') timer.sitemapChecksMs = ms;
        },
      });
      const { overallScore, categoryScores } = calculateScores(checks);
      const cruxStart = Date.now();
      const fieldVitals = await fetchCruxFieldVitals(normalizedUrl);
      timer.cruxMs = Date.now() - cruxStart;
      const labVitals: LabVitalsDoc = {
        source: 'pagespeed',
        status: 'unavailable',
        lcpMs: null,
        cls: null,
        tbtMs: null,
        performanceScore: null,
        strategy: 'mobile',
        note: 'Skipped synthetic lab run because robots.txt disallows crawling this URL.',
        fetchedAt: new Date(),
      };

      scan.status = 'completed';
      scan.overallScore = overallScore;
      scan.categoryScores = categoryScores;
      scan.checks = checks;
      scan.coreWebVitals = { field: fieldVitals, lab: labVitals };
      scan.meta = {
        responseTimeMs: null,
        htmlSizeBytes: null,
        robotsAllowed: false,
        fetchedAt: new Date(),
      };
      await timer.timeDbWrite('save', () => scan.save());
      timer.logSummary('completed');
      return;
    }

    const pageStart = Date.now();
    const page = await fetchPage(normalizedUrl, { robotsAllowed });
    timer.recordPage({
      url: page.finalUrl,
      renderMode: page.renderMode,
      status: page.status >= 400 ? 'failed' : 'ok',
      httpStatus: page.status,
      limiterWaitMs: 0,
      fetchMs: Date.now() - pageStart,
      retries: 0,
      backoffWaitMs: 0,
      totalMs: Date.now() - pageStart,
    });

    const sitemapStart = Date.now();
    const sitemap = await fetchSitemapInfo(page.finalUrl, robots.sitemapUrls);
    timer.sitemapMs = Date.now() - sitemapStart;
    timer.sitemapFilesFetched = sitemap.checked ? 1 : 0;
    timer.sitemapUrlsFound = sitemap.urlCount ?? 0;

    const $ = cheerio.load(page.html);

    const [checks, fieldVitals, labVitals] = await Promise.all([
      runAllChecks({
        initialUrl: normalizedUrl,
        finalUrl: page.finalUrl,
        httpStatus: page.status,
        headers: page.headers,
        redirectChain: page.redirectChain,
        html: page.html,
        $,
        robots,
        sitemap,
        onCheckTiming: (id, ms) => {
          if (id === 'broken-links') timer.linkChecksMs = ms;
          if (id === 'sitemap') timer.sitemapChecksMs = ms;
        },
      }),
      (async () => {
        const t0 = Date.now();
        const res = await fetchCruxFieldVitals(page.finalUrl);
        timer.cruxMs = Date.now() - t0;
        return res;
      })(),
      (async () => {
        const t0 = Date.now();
        const res = await fetchPageSpeedLabVitals(page.finalUrl, { strategy: 'mobile' });
        timer.pagespeedMs = Date.now() - t0;
        return res;
      })(),
    ]);

    const { overallScore, categoryScores } = calculateScores(checks);
    const llmContext = extractPageContextForLlm(page.html, page.finalUrl, env.LLM_MAX_INPUT_CHARS);

    scan.status = 'completed';
    scan.finalUrl = page.finalUrl;
    scan.httpStatus = page.status;
    scan.renderMode = page.renderMode;
    scan.redirectChain = page.redirectChain;
    scan.overallScore = overallScore;
    scan.categoryScores = categoryScores;
    scan.checks = checks;
    scan.coreWebVitals = { field: fieldVitals, lab: labVitals };
    scan.pageSnippet = llmContext.pageSnippet;
    scan.imagesMissingAlt = llmContext.imagesMissingAlt;
    scan.meta = {
      responseTimeMs: page.responseTimeMs,
      htmlSizeBytes: page.htmlSizeBytes,
      robotsAllowed,
      fetchedAt: new Date(),
    };
    scan.error = page.playwrightNote;
    scan.completedAt = new Date();
    await timer.timeDbWrite('save', () => scan.save());
    if (scan.lastExecutionId) {
      await ScanExecutionModel.updateOne(
        { executionId: scan.lastExecutionId },
        { $set: { status: 'completed', score: overallScore, completedAt: scan.completedAt } }
      );
    }
    timer.logSummary('completed');
  } catch (error) {
    scan.status = 'failed';
    scan.error = toPublicErrorMessage(error);
    scan.completedAt = new Date();
    await timer.timeDbWrite('save', () => scan.save());
    if (scan.lastExecutionId) {
      await ScanExecutionModel.updateOne(
        { executionId: scan.lastExecutionId },
        { $set: { status: 'failed', error: scan.error, completedAt: scan.completedAt } }
      );
    }
    timer.logSummary('failed');

    if (error instanceof SafeFetchError || error instanceof UrlValidationError) {
      return;
    }
    throw error;
  }
}

export async function processMultiPageScanJob(
  scanId: string,
  startUrl: string,
  mode: 'site' | 'list',
  jobEnqueuedAtMs?: number
): Promise<void> {
  const timer = new ScanTimer({
    scanId,
    mode: 'site',
    url: startUrl,
    jobEnqueuedAtMs,
  });

  await connectToDatabase();
  const env = getEnv();
  const scanDoc = await ScanModel.findById(scanId).lean();
  if (!scanDoc) {
    throw new Error(`Scan record not found: ${scanId}`);
  }
  if (scanDoc.cancelRequested || scanDoc.status === 'cancelled') {
    return;
  }

  const queueStore = createMongoCrawlQueueStore();
  const pageStore = createMongoPageStore();

  // Resume seamlessly if a previous worker restarted/stalled mid-crawl.
  const canResume =
    scanDoc.status === 'running' &&
    typeof scanDoc.activeAttemptId === 'string' &&
    scanDoc.activeAttemptId.length > 0;
  const existingQueueCounts = canResume
    ? await queueStore.getCounts(scanId, scanDoc.activeAttemptId!)
    : null;
  const isResuming =
    canResume && existingQueueCounts !== null && existingQueueCounts.total > 0;

  const attemptId = isResuming ? scanDoc.activeAttemptId! : crypto.randomUUID();
  const startedAt =
    isResuming && scanDoc.crawlProgress?.startedAt
      ? new Date(scanDoc.crawlProgress.startedAt)
      : new Date();

  const crawlStrategy = scanDoc.crawlStrategy ?? 'sitemap';
  const requestedLimit =
    mode === 'list'
      ? Math.max(1, scanDoc.inputUrls?.length ?? 1)
      : scanDoc.pageLimit;
  const scaled = resolveEffectiveCrawlLimits(requestedLimit, env);

  console.log(
    `[worker:${mode}] Effective crawl limits for scanId=${scanId} ${JSON.stringify({
      strategy: mode === 'list' ? 'list' : crawlStrategy,
      pageLimit: scaled.pageLimit ?? 'unlimited',
      maxDurationMs: scaled.maxDurationMs ?? 'unlimited',
      maxDepth: scaled.maxDepth ?? 'unlimited',
      maxSitemapFiles: scaled.maxSitemapFiles ?? 'unlimited',
      maxSitemapDepth: scaled.maxSitemapDepth ?? 'unlimited',
      maxSitemapUrls: scaled.maxSitemapUrls ?? 'unlimited',
      maxPlaywrightPages: scaled.maxPlaywrightPages ?? 'unlimited',
      maxExternalLinks: scaled.maxExternalLinks ?? 'unlimited',
      batchSize: env.CRAWL_BATCH_SIZE,
      concurrency: env.CRAWL_CONCURRENCY,
      hostDelayMs: env.CRAWL_HOST_DELAY_MS,
      fetchTimeoutMs: env.FETCH_TIMEOUT_MS,
      fetchMaxBytes: env.FETCH_MAX_BYTES,
      playwrightEnabled: env.PLAYWRIGHT_ENABLED,
      playwrightTimeoutMs: env.PLAYWRIGHT_TIMEOUT_MS,
      urlTrapProtection: true,
    })}`
  );

  if (!isResuming) {
    const claimed = await timer.timeDbWrite('claim', () =>
      mongoAttemptStore.claimAttempt(scanId, attemptId)
    );
    if (!claimed) {
      throw new Error(`Scan record not found: ${scanId}`);
    }
  } else {
    console.log(
      `[worker:${mode}] Resuming scanId=${scanId} attemptId=${attemptId} (${existingQueueCounts.done}/${existingQueueCounts.total} done, ${existingQueueCounts.pending} pending)`
    );
  }

  let lastProgressWrite = 0;
  let lastStepWritten: string | null = null;
  let lastCancelCheck = 0;
  let cancelCached = false;
  let maxCrawledWritten = isResuming ? (scanDoc.crawlProgress?.pagesCrawled ?? 0) : 0;
  let maxDiscoveredWritten = isResuming ? (scanDoc.crawlProgress?.pagesDiscovered ?? 0) : 0;
  let maxPercentWritten = isResuming ? (scanDoc.crawlProgress?.progressPercent ?? 0) : 0;
  let progressChain: Promise<void> = Promise.resolve();

  const isCancelRequested = async (): Promise<boolean> => {
    if (cancelCached) return true;
    const now = Date.now();
    if (now - lastCancelCheck < 800) return false;
    lastCancelCheck = now;
    const latest = await ScanModel.findById(scanId).select({ cancelRequested: 1 }).lean();
    if (latest?.cancelRequested) {
      cancelCached = true;
      return true;
    }
    return false;
  };

  const writeProgress = async (progress: CrawlProgressDoc, force = false) => {
    const now = Date.now();
    const stepChanged = progress.currentStep !== lastStepWritten;
    if (!force && !stepChanged && progress.completedAt === null && now - lastProgressWrite < 750) {
      return;
    }

    // Drop stale non-terminal snapshots from concurrent workers so counters never jump backwards.
    if (progress.completedAt === null && !force) {
      if (progress.pagesCrawled < maxCrawledWritten) return;
      if (progress.pagesDiscovered < maxDiscoveredWritten) return;
    }

    const monotonicProgress: CrawlProgressDoc = {
      ...progress,
      pagesDiscovered: Math.max(progress.pagesDiscovered, maxDiscoveredWritten, progress.pagesCrawled),
      pagesCrawled: Math.max(progress.pagesCrawled, maxCrawledWritten),
      progressPercent:
        progress.progressPercent === null || progress.progressPercent === undefined
          ? null
          : progress.completedAt !== null
            ? progress.progressPercent
            : Math.min(99, Math.max(progress.progressPercent, maxPercentWritten)),
    };
    if (monotonicProgress.pagesCrawled > monotonicProgress.pagesDiscovered) {
      monotonicProgress.pagesDiscovered = monotonicProgress.pagesCrawled;
    }

    maxCrawledWritten = monotonicProgress.pagesCrawled;
    maxDiscoveredWritten = monotonicProgress.pagesDiscovered;
    if (typeof monotonicProgress.progressPercent === 'number' && monotonicProgress.completedAt === null) {
      maxPercentWritten = Math.min(99, monotonicProgress.progressPercent);
    }

    lastProgressWrite = now;
    lastStepWritten = monotonicProgress.currentStep;

    progressChain = progressChain
      .then(() =>
        timer.timeDbWrite('progress', () =>
          mongoAttemptStore.commitIfActive(scanId, attemptId, {
            crawlProgress: monotonicProgress,
          })
        )
      )
      .then(() => undefined)
      .catch((err) => {
        console.error(`[worker] Progress write failed for scanId=${scanId}:`, err);
      });
    await progressChain;
  };

  const robotsCache = new Map<string, RobotsInfo>();
  const sitemapInfoCache = new Map<string, SitemapInfo>();

  const getRobotsForUrl = async (targetUrl: string): Promise<RobotsInfo | null> => {
    let origin: string;
    try {
      origin = new URL(targetUrl).origin;
    } catch {
      return null;
    }
    const existing = robotsCache.get(origin);
    if (existing) return existing;
    const fetched = await fetchRobotsTxt(targetUrl);
    robotsCache.set(origin, fetched);
    return fetched;
  };

  const getSitemapForOrigin = async (
    targetUrl: string,
    robots: RobotsInfo | null
  ): Promise<SitemapInfo | null> => {
    let origin: string;
    try {
      origin = new URL(targetUrl).origin;
    } catch {
      return null;
    }
    const existing = sitemapInfoCache.get(origin);
    if (existing) return existing;
    const info = await fetchSitemapInfo(targetUrl, robots?.sitemapUrls ?? []);
    sitemapInfoCache.set(origin, info);
    return info;
  };

  try {
    const hostname = new URL(startUrl).hostname.toLowerCase();
    let initialLimitsHit: CrawlLimitReason[] = isResuming
      ? [...(scanDoc.crawlProgress?.limitsHit ?? [])]
      : [];
    let sitemapFilesFetched = isResuming
      ? (scanDoc.crawlProgress?.sitemapFilesFetched ?? 0)
      : 0;
    let sitemapFound = isResuming
      ? Boolean(scanDoc.crawlProgress?.sitemapFound || (existingQueueCounts?.sitemapFound ?? 0) > 0)
      : false;
    let sitemapErrors: string[] = isResuming
      ? [...(scanDoc.crawlProgress?.sitemapErrors ?? [])]
      : [];
    let followLinks = mode === 'site' && crawlStrategy === 'links';
    let seedRobots: RobotsInfo | null = null;

    if (!isResuming) {
      await writeProgress(
        {
          currentStep: 'Checking robots.txt',
          currentUrl: `${new URL(startUrl).origin}/robots.txt`,
          pagesDiscovered: mode === 'list' ? scanDoc.inputUrls.length : 1,
          pagesCrawled: 0,
          pagesFailed: 0,
          pagesQueued: mode === 'list' ? scanDoc.inputUrls.length : 1,
          sitemapUrlsFound: 0,
          sitemapUrlsChecked: 0,
          etaSeconds: null,
          urlTrapsStopped: 0,
          urlTrapSamples: [],
          limitsHit: [],
          startedAt,
          completedAt: null,
        },
        true
      );

      const robotsStart = Date.now();
      seedRobots = await getRobotsForUrl(startUrl);
      timer.robotsMs = Date.now() - robotsStart;

      if (mode === 'site') {
        if (seedRobots?.allowedForTarget === false) {
          const checks = await runAllChecks({
            initialUrl: startUrl,
            finalUrl: null,
            httpStatus: null,
            headers: {},
            redirectChain: [],
            html: null,
            $: null,
            robots: seedRobots,
            sitemap: null,
          });
          const { overallScore, categoryScores } = calculateScores(checks);
          const { siteChecks, crawlSummary } = runAllSiteChecks({
            pages: [],
            pagesDiscovered: 1,
            sitemapUrlsFound: 0,
            sitemapUrlsChecked: 0,
            limitsHit: ['robots_disallowed'],
          });
          const { siteHealthScore, breakdown } = calculateSiteHealthScore({
            pageScores: [],
            siteChecks,
            isPartial: true,
          });

          await executeIdempotentSiteAttempt({
            scanId,
            attemptId,
            store: mongoAttemptStore,
            pages: [],
            finalUpdate: {
              status: 'completed',
              overallScore,
              siteHealthScore,
              siteHealthBreakdown: breakdown,
              categoryScores,
              checks,
              siteChecks,
              crawlSummary,
              crawlProgress: {
                currentStep: 'Completed (blocked by robots.txt)',
                currentUrl: null,
                pagesDiscovered: 1,
                pagesCrawled: 0,
                pagesFailed: 0,
                pagesQueued: 0,
                sitemapUrlsFound: 0,
                sitemapUrlsChecked: 0,
                etaSeconds: 0,
                urlTrapsStopped: 0,
                urlTrapSamples: [],
                limitsHit: ['robots_disallowed'],
                startedAt,
                completedAt: new Date(),
              },
              meta: {
                responseTimeMs: null,
                htmlSizeBytes: null,
                robotsAllowed: false,
                fetchedAt: new Date(),
              },
            },
          });
          await refundScanQuotaOnce(scanId);
          timer.logSummary('completed');
          return;
        }

        await writeProgress(
          {
            currentStep: 'Collecting sitemap URLs',
            currentUrl: seedRobots?.sitemapUrls[0] ?? `${new URL(startUrl).origin}/sitemap.xml`,
            pagesDiscovered: 1,
            pagesCrawled: 0,
            pagesFailed: 0,
            pagesQueued: 1,
            sitemapUrlsFound: 0,
            sitemapUrlsChecked: 0,
            etaSeconds: null,
            urlTrapsStopped: 0,
            urlTrapSamples: [],
            limitsHit: [],
            startedAt,
            completedAt: null,
          },
          true
        );

        // Stream discovered sitemap URLs directly into MongoDB so memory stays flat.
        const sitemapStart = Date.now();
        let streamedSitemapCount = 0;
        const sitemapCollection = await collectSitemapUrls({
          targetUrl: startUrl,
          allowedHostname: hostname,
          robotsSitemapUrls: seedRobots?.sitemapUrls ?? [],
          robots: seedRobots,
          maxFiles: scaled.maxSitemapFiles,
          maxDepth: scaled.maxSitemapDepth,
          maxUrls: scaled.maxSitemapUrls,
          timeoutMs: env.FETCH_TIMEOUT_MS,
          maxBytes: env.AUX_FETCH_MAX_BYTES,
          userAgent: env.SCAN_USER_AGENT,
          batchSize: 100,
          onUrlBatch: async (batch) => {
            const toInsert: CrawlQueueSeedInput[] = [];
            for (const entry of batch) {
              if (!isSameCrawlHost(entry.url, hostname)) continue;
              if (!isLikelyHtmlUrl(entry.url)) continue;
              toInsert.push({
                url: entry.url,
                normalizedUrl: entry.normalizedUrl,
                depth: null,
                source: 'sitemap',
                inSitemap: true,
              });
            }
            if (toInsert.length > 0) {
              const inserted = await queueStore.enqueueMany(scanId, attemptId, toInsert);
              streamedSitemapCount += inserted;
              await writeProgress({
                currentStep: 'Collecting sitemap URLs',
                currentUrl: batch[batch.length - 1]?.sitemapUrl ?? null,
                pagesDiscovered: streamedSitemapCount,
                pagesCrawled: 0,
                pagesFailed: 0,
                pagesQueued: streamedSitemapCount,
                pagesProcessing: 0,
                discoveryComplete: false,
                progressPercent: null,
                sitemapUrlsFound: streamedSitemapCount,
                sitemapUrlsChecked: 0,
                sitemapFilesFetched: 0,
                sitemapFound: streamedSitemapCount > 0,
                sitemapErrors: [],
                etaSeconds: null,
                urlTrapsStopped: 0,
                urlTrapSamples: [],
                limitsHit: [],
                startedAt,
                completedAt: null,
              });
            }
          },
        });
        timer.sitemapMs = Date.now() - sitemapStart;
        timer.sitemapFilesFetched = sitemapCollection.filesFetched;
        timer.sitemapUrlsFound = sitemapCollection.totalUrlsFound;
        sitemapFilesFetched = sitemapCollection.filesFetched;
        sitemapFound = sitemapCollection.sitemapInfo.found;
        sitemapErrors = sitemapCollection.errors;
        initialLimitsHit = sitemapCollection.limitsHit;
        sitemapInfoCache.set(new URL(startUrl).origin, sitemapCollection.sitemapInfo);

        // Seed the start URL (marks it discovered from 'seed' at depth 0 even if already in sitemap).
        const seedFetchUrl = prepareFetchUrl(startUrl);
        const seedNormalized = seedFetchUrl ? normalizeCrawlUrl(seedFetchUrl) : null;
        if (seedFetchUrl && seedNormalized) {
          await queueStore.enqueueMany(scanId, attemptId, [
            {
              url: seedFetchUrl,
              normalizedUrl: seedNormalized,
              depth: 0,
              source: 'seed',
              inSitemap: false,
            },
          ]);
        }

        // Read authoritative queue counts from MongoDB after seeding.
        const postSeedCounts = await queueStore.getCounts(scanId, attemptId);

        // In "All sitemap pages" mode: if sitemap has URLs, crawl every unique same-host
        // sitemap URL; if NO sitemap exists, follow internal links until none are left.
        if (crawlStrategy === 'sitemap') {
          followLinks = postSeedCounts.sitemapFound === 0;
        } else {
          followLinks = true;
        }

        await writeProgress(
          {
            currentStep: postSeedCounts.sitemapFound > 0 ? 'Preparing to crawl sitemap pages' : 'Preparing to crawl site links',
            currentUrl: seedFetchUrl ?? startUrl,
            pagesDiscovered: postSeedCounts.total,
            pagesCrawled: postSeedCounts.done,
            pagesFailed: 0,
            pagesQueued: postSeedCounts.pending,
            pagesProcessing: postSeedCounts.processing,
            discoveryComplete: !followLinks,
            progressPercent: null,
            sitemapUrlsFound: postSeedCounts.sitemapFound,
            sitemapUrlsChecked: postSeedCounts.sitemapChecked,
            sitemapFilesFetched,
            sitemapFound,
            sitemapErrors,
            etaSeconds: null,
            urlTrapsStopped: 0,
            urlTrapSamples: [],
            limitsHit: initialLimitsHit,
            startedAt,
            completedAt: null,
          },
          true
        );
      } else {
        // Chosen URLs (`list`) mode
        const listItems: CrawlQueueSeedInput[] = [];
        for (const raw of scanDoc.inputUrls ?? []) {
          const fetchUrl = prepareFetchUrl(raw);
          const dedupeKey = fetchUrl ? normalizeCrawlUrl(fetchUrl) : null;
          if (!fetchUrl || !dedupeKey) continue;
          listItems.push({
            url: fetchUrl,
            normalizedUrl: dedupeKey,
            depth: 0,
            source: 'user_list',
            inSitemap: false,
          });
        }
        await queueStore.enqueueMany(scanId, attemptId, listItems);
        followLinks = false;
      }
    } else if (mode === 'site') {
      seedRobots = await getRobotsForUrl(startUrl);
      const qCounts = existingQueueCounts!;
      followLinks = crawlStrategy === 'links' || qCounts.sitemapFound === 0;
    }

    const hostLimiter = createRedisHostLimiter();

    const crawlResult = await runBatchedCrawl({
      scanId,
      attemptId,
      allowedHostname: hostname,
      followLinks,
      allowMultipleHosts: mode === 'list',
      startedAt,
      initialLimitsHit,
      sitemapMeta: {
        filesFetched: sitemapFilesFetched,
        found: sitemapFound,
        errors: sitemapErrors,
      },
      queueStore,
      pageStore,
      hostLimiter,
      robotsResolver: getRobotsForUrl,
      sitemapResolver: getSitemapForOrigin,
      isCancelRequested,
      limits: {
        maxPages: scaled.pageLimit,
        maxDepth: scaled.maxDepth,
        maxDurationMs: scaled.maxDurationMs,
        batchSize: env.CRAWL_BATCH_SIZE,
        concurrency: env.CRAWL_CONCURRENCY,
        hostDelayMs: env.CRAWL_HOST_DELAY_MS,
        maxRetries: env.CRAWL_BACKOFF_MAX_RETRIES,
        maxPlaywrightPages: scaled.maxPlaywrightPages,
        playwrightEnabled: env.PLAYWRIGHT_ENABLED,
        maxExternalLinks: scaled.maxExternalLinks,
        fetchTimeoutMs: env.FETCH_TIMEOUT_MS,
        fetchMaxBytes: env.FETCH_MAX_BYTES,
        maxRedirects: env.MAX_REDIRECTS,
        playwrightTimeoutMs: env.PLAYWRIGHT_TIMEOUT_MS,
        userAgent: env.SCAN_USER_AGENT,
        llmMaxInputChars: env.LLM_MAX_INPUT_CHARS,
      },
      onPageTiming: (timing) => {
        timer.recordPage(timing);
      },
      onProgress: async (progress, force) => {
        await writeProgress(progress, force);
      },
    });

    await writeProgress(
      {
        ...crawlResult.progress,
        currentStep: 'Running site-wide checks & scoring',
        currentUrl: null,
        completedAt: null,
      },
      true
    );

    // Load lightweight projections (NO HTML, NO full checks arrays) so memory stays flat.
    const [inboundMap, discoveryMap] = await Promise.all([
      queueStore.getInboundLinksMap(scanId, attemptId),
      queueStore.getDiscoverySourcesMap(scanId, attemptId),
    ]);

    const projectedPages: CrawledPageRecord[] = [];
    const pageScores: Array<number | null> = [];
    const pageCursor = CrawlPageModel.find(
      { scanId, attemptId },
      {
        url: 1,
        normalizedUrl: 1,
        finalUrl: 1,
        depth: 1,
        discoveredFrom: 1,
        status: 1,
        httpStatus: 1,
        redirectChain: 1,
        inSitemap: 1,
        jsRenderSkipped: 1,
        title: 1,
        metaDescription: 1,
        canonicalUrl: 1,
        canonicalizedElsewhere: 1,
        isNoindex: 1,
        renderMode: 1,
        responseTimeMs: 1,
        htmlSizeBytes: 1,
        pageScore: 1,
        error: 1,
      }
    )
      .lean()
      .cursor();

    for await (const doc of pageCursor) {
      const mergedInbound = inboundMap.get(doc.normalizedUrl) ?? [];
      const mergedSources = discoveryMap.get(doc.normalizedUrl) ?? doc.discoveredFrom ?? [];
      pageScores.push(doc.pageScore ?? null);
      projectedPages.push({
        url: doc.url,
        normalizedUrl: doc.normalizedUrl,
        finalUrl: doc.finalUrl,
        depth: doc.depth,
        discoveredFrom: mergedSources,
        inboundLinks: mergedInbound,
        status: doc.status,
        httpStatus: doc.httpStatus,
        redirectChain: doc.redirectChain ?? [],
        inSitemap: Boolean(doc.inSitemap),
        jsRenderSkipped: Boolean(doc.jsRenderSkipped),
        title: doc.title,
        metaDescription: doc.metaDescription,
        canonicalUrl: doc.canonicalUrl,
        canonicalizedElsewhere: Boolean(doc.canonicalizedElsewhere),
        isNoindex: Boolean(doc.isNoindex),
        renderMode: doc.renderMode,
        responseTimeMs: doc.responseTimeMs,
        htmlSizeBytes: doc.htmlSizeBytes,
        pageScore: doc.pageScore ?? null,
        error: doc.error,
      });
    }

    // Persist final inboundLinks arrays onto crawl_pages in small batches.
    if (inboundMap.size > 0) {
      const inboundOps = [...inboundMap.entries()].map(([normalizedUrl, inboundLinks]) => ({
        updateOne: {
          filter: { scanId, attemptId, normalizedUrl },
          update: { $set: { inboundLinks } },
        },
      }));
      for (let i = 0; i < inboundOps.length; i += 200) {
        await CrawlPageModel.bulkWrite(inboundOps.slice(i, i + 200), { ordered: false });
      }
    }

    const combinedLimits = new Set<CrawlLimitReason>(crawlResult.limitsHit);
    if (crawlResult.externalLinksUnchecked > 0) {
      combinedLimits.add('max_external_links');
    }
    if (crawlResult.urlTrapsStopped > 0) {
      combinedLimits.add('url_trap');
    }

    const finalQueueCounts = await queueStore.getCounts(scanId, attemptId);
    const reconciledPagesDiscovered = Math.max(
      finalQueueCounts.total,
      crawlResult.progress.pagesDiscovered,
      projectedPages.length
    );
    const reconciledSitemapFound = Math.max(
      finalQueueCounts.sitemapFound,
      crawlResult.progress.sitemapUrlsFound
    );
    const reconciledSitemapChecked = Math.min(
      Math.max(finalQueueCounts.sitemapChecked, crawlResult.progress.sitemapUrlsChecked),
      reconciledSitemapFound
    );

    const siteChecksStart = Date.now();
    const { siteChecks, crawlSummary } = runAllSiteChecks({
      pages: projectedPages,
      pagesDiscovered: reconciledPagesDiscovered,
      sitemapUrlsFound: reconciledSitemapFound,
      sitemapUrlsChecked: reconciledSitemapChecked,
      sitemapFilesFetched,
      sitemapFound: sitemapFound || reconciledSitemapFound > 0,
      sitemapErrors,
      externalLinksChecked: crawlResult.externalLinksChecked,
      externalLinksUnchecked: crawlResult.externalLinksUnchecked,
      urlTrapsStopped: crawlResult.urlTrapsStopped,
      urlTrapSamples: crawlResult.urlTrapSamples,
      limitsHit: [...combinedLimits],
    });
    timer.sitemapChecksMs = Date.now() - siteChecksStart;

    const { siteHealthScore, breakdown } = calculateSiteHealthScore({
      pageScores,
      siteChecks,
      isPartial: crawlSummary.isPartial,
    });

    const seedKey = normalizeCrawlUrl(startUrl);
    const seedFullDoc =
      (seedKey
        ? await CrawlPageModel.findOne({ scanId, attemptId, normalizedUrl: seedKey }).lean()
        : null) ??
      (await CrawlPageModel.findOne({ scanId, attemptId, discoveredFrom: 'seed' }).lean()) ??
      (await CrawlPageModel.findOne({ scanId, attemptId }).lean());

    const finalStatus = crawlResult.cancelled ? 'cancelled' : 'completed';
    const completedAt = new Date();
    const committed = await timer.timeDbWrite('commit', () =>
      mongoAttemptStore.commitIfActive(scanId, attemptId, {
        status: finalStatus,
        completedAt,
        finalUrl: seedFullDoc?.finalUrl ?? null,
        httpStatus: seedFullDoc?.httpStatus ?? null,
        renderMode: seedFullDoc?.renderMode ?? null,
        redirectChain: seedFullDoc?.redirectChain ?? [],
        overallScore: seedFullDoc?.pageScore ?? null,
        siteHealthScore,
        siteHealthBreakdown: breakdown,
        categoryScores: seedFullDoc?.categoryScores ?? [],
        checks: seedFullDoc?.checks ?? [],
        siteChecks,
        crawlSummary,
        crawlProgress: {
          ...crawlResult.progress,
          pagesDiscovered: reconciledPagesDiscovered,
          pagesCrawled: projectedPages.length,
          pagesFailed: crawlSummary.failedPages,
          pagesQueued: finalStatus === 'completed' ? 0 : finalQueueCounts.pending,
          pagesProcessing: 0,
          discoveryComplete: finalStatus === 'completed',
          progressPercent: finalStatus === 'completed' ? 100 : crawlResult.progress.progressPercent,
          sitemapUrlsFound: reconciledSitemapFound,
          sitemapUrlsChecked: reconciledSitemapChecked,
          sitemapFilesFetched,
          sitemapFound: sitemapFound || reconciledSitemapFound > 0,
          sitemapErrors,
          limitsHit: [...combinedLimits],
          etaSeconds: 0,
          urlTrapsStopped: crawlResult.urlTrapsStopped,
          urlTrapSamples: crawlResult.urlTrapSamples,
          currentStep: crawlResult.cancelled ? 'Cancelled (partial results saved)' : 'Completed',
          currentUrl: null,
          completedAt: new Date(),
        },
        coreWebVitals: null,
        meta: {
          responseTimeMs: seedFullDoc?.responseTimeMs ?? null,
          htmlSizeBytes: seedFullDoc?.htmlSizeBytes ?? null,
          robotsAllowed: seedRobots?.allowedForTarget ?? null,
          fetchedAt: new Date(),
        },
        error: crawlResult.cancelled
          ? 'Scan was cancelled. Partial results from checked pages were saved.'
          : seedFullDoc?.error ?? null,
      })
    );

    if (committed) {
      const scanMeta = await ScanModel.findById(scanId).select({ lastExecutionId: 1 }).lean();
      if (scanMeta?.lastExecutionId) {
        await ScanExecutionModel.updateOne(
          { executionId: scanMeta.lastExecutionId },
          {
            $set: {
              status: finalStatus,
              score: siteHealthScore ?? seedFullDoc?.pageScore ?? null,
              completedAt,
            },
          }
        );
      }
      if (shouldRefundScanQuota({ status: finalStatus, pages: projectedPages })) {
        await refundScanQuotaOnce(scanId);
      }
      await Promise.all([
        timer.timeDbWrite('cleanup', () => mongoAttemptStore.deleteOtherAttempts(scanId, attemptId)),
        timer.timeDbWrite('cleanup', () => queueStore.clearAttempt(scanId, attemptId)),
      ]);
    }

    timer.logSummary(committed ? 'completed' : 'superseded');
  } catch (error) {
    await timer.timeDbWrite('commit', () =>
      mongoAttemptStore.commitIfActive(scanId, attemptId, {
        status: 'failed',
        error: toPublicErrorMessage(error),
      })
    );
    await refundScanQuotaOnce(scanId);
    timer.logSummary('failed');

    if (error instanceof SafeFetchError || error instanceof UrlValidationError) {
      return;
    }
    throw error;
  }
}

export async function processScanJob(
  scanId: string,
  url: string,
  mode: ScanMode = 'single',
  jobEnqueuedAtMs?: number
): Promise<void> {
  if (mode === 'site' || mode === 'list') {
    await processMultiPageScanJob(scanId, url, mode, jobEnqueuedAtMs);
    return;
  }
  await processSingleScanJob(scanId, url, jobEnqueuedAtMs);
}
