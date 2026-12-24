import * as cheerio from 'cheerio';
import mongoose, { type Types } from 'mongoose';
import {
  ExternalLinkCache,
  isUnverifiableFetchError,
  isUnverifiableHttpStatus,
} from '@/lib/crawler/externalLinkCache';
import type { HostLimiter } from '@/lib/crawler/hostLimiter';
import { computeCrawlProgressPercent } from '@/lib/crawler/progress';
import { parseRetryAfterMs, type CrawledPageRecord } from '@/lib/crawler/siteCrawler';
import {
  isLikelyHtmlUrl,
  isSameCrawlHost,
  normalizeCrawlUrl,
  prepareFetchUrl,
} from '@/lib/crawler/urlNormalizer';
import { UrlTrapDetector } from '@/lib/crawler/urlTrap';
import { looksJsRendered } from '@/lib/fetcher/fetchPage';
import { fetchWithPlaywright, type PlaywrightFetchResult } from '@/lib/fetcher/playwrightFetch';
import type { RobotsInfo } from '@/lib/fetcher/robots';
import type { SitemapInfo } from '@/lib/fetcher/sitemap';
import {
  CrawlPageModel,
  type CrawlDiscoverySource,
  type CrawlPageStatus,
} from '@/lib/models/CrawlPage';
import { CrawlQueueItemModel } from '@/lib/models/CrawlQueueItem';
import type { CrawlLimitReason, CrawlProgressDoc } from '@/lib/models/Scan';
import { safeFetch, type SafeFetchOptions, type SafeFetchResult } from '@/lib/security/safeFetch';
import { sanitizeUntrustedText } from '@/lib/security/untrustedContent';
import { extractPageContextForLlm } from '@/lib/services/pageSnippet';
import type { PageFetchTiming } from '@/lib/telemetry/scanTimings';
import { evaluateCrawledPage } from '@/worker/evaluatePage';

const MAX_INBOUND_LINKS_PER_PAGE = 50;
const MAX_ROBOTS_CRAWL_DELAY_MS = 5000;
const RETRYABLE_STATUSES = new Set([429, 503]);

export interface QueuedCrawlItem {
  url: string;
  normalizedUrl: string;
  depth: number | null;
  discoveredFrom: CrawlDiscoverySource[];
  inboundLinks: string[];
  inSitemap: boolean;
  attempts: number;
}

export interface CrawlQueueSeedInput {
  url: string;
  normalizedUrl: string;
  depth: number | null;
  source: CrawlDiscoverySource;
  inSitemap: boolean;
}

export interface CrawlQueueCounts {
  total: number;
  pending: number;
  processing: number;
  done: number;
  sitemapFound: number;
  sitemapChecked: number;
}

export interface CrawlQueueStore {
  enqueueMany(scanId: string, attemptId: string, items: CrawlQueueSeedInput[]): Promise<number>;
  recordInboundLinks(
    scanId: string,
    attemptId: string,
    fromUrl: string,
    targetNormalizedUrls: string[]
  ): Promise<void>;
  resetStaleProcessing(scanId: string, attemptId: string, staleBefore: Date): Promise<number>;
  claimBatch(scanId: string, attemptId: string, batchSize: number): Promise<QueuedCrawlItem[]>;
  markDone(scanId: string, attemptId: string, normalizedUrls: string[]): Promise<void>;
  getCounts(scanId: string, attemptId: string): Promise<CrawlQueueCounts>;
  getInboundLinksMap(scanId: string, attemptId: string): Promise<Map<string, string[]>>;
  getDiscoverySourcesMap(
    scanId: string,
    attemptId: string
  ): Promise<Map<string, CrawlDiscoverySource[]>>;
  clearAttempt(scanId: string, attemptId: string): Promise<void>;
}

export interface BatchedPageStore {
  upsertPages(scanId: string, attemptId: string, pages: CrawledPageRecord[]): Promise<void>;
  loadStatusIndex(
    scanId: string,
    attemptId: string
  ): Promise<Map<string, { status: CrawlPageStatus; httpStatus: number | null; error: string | null }>>;
}

/**
 * Converts hex ObjectId strings to real `mongoose.Types.ObjectId` instances.
 * CRITICAL: `Model.aggregate([{ $match: { scanId } }])` does NOT auto-cast strings!
 */
function toQueryId(scanId: string): Types.ObjectId | string {
  return mongoose.isValidObjectId(scanId)
    ? new mongoose.Types.ObjectId(scanId)
    : (scanId as unknown as Types.ObjectId);
}

export function createMongoCrawlQueueStore(): CrawlQueueStore {
  return {
    async enqueueMany(scanId, attemptId, items) {
      if (items.length === 0) return 0;
      const oid = toQueryId(scanId);
      const ops = items.map((item) => ({
        updateOne: {
          filter: { scanId: oid, attemptId, normalizedUrl: item.normalizedUrl },
          update: {
            $setOnInsert: {
              url: item.url,
              depth: item.depth,
              state: 'pending' as const,
              lockedAt: null,
              attempts: 0,
              inboundLinks: [],
            },
            $addToSet: { discoveredFrom: item.source },
            ...(item.inSitemap ? { $set: { inSitemap: true } } : { $setOnInsert: { inSitemap: false } }),
          },
          upsert: true,
        },
      }));
      // Ensure $set and $setOnInsert don't collide on `inSitemap`.
      const safeOps = ops.map((op, i) => {
        const item = items[i]!;
        if (item.inSitemap) {
          return {
            updateOne: {
              filter: op.updateOne.filter,
              update: {
                $setOnInsert: {
                  url: item.url,
                  depth: item.depth,
                  state: 'pending' as const,
                  lockedAt: null,
                  attempts: 0,
                  inboundLinks: [],
                },
                $addToSet: { discoveredFrom: item.source },
                $set: { inSitemap: true },
              },
              upsert: true,
            },
          };
        }
        return {
          updateOne: {
            filter: op.updateOne.filter,
            update: {
              $setOnInsert: {
                url: item.url,
                depth: item.depth,
                state: 'pending' as const,
                lockedAt: null,
                attempts: 0,
                inboundLinks: [],
                inSitemap: false,
              },
              $addToSet: { discoveredFrom: item.source },
            },
            upsert: true,
          },
        };
      });
      const res = await CrawlQueueItemModel.bulkWrite(safeOps, { ordered: false });
      return res.upsertedCount ?? 0;
    },

    async recordInboundLinks(scanId, attemptId, fromUrl, targetNormalizedUrls) {
      if (targetNormalizedUrls.length === 0) return;
      const oid = toQueryId(scanId);
      const uniqueTargets = [...new Set(targetNormalizedUrls)];
      await CrawlQueueItemModel.updateMany(
        {
          scanId: oid,
          attemptId,
          normalizedUrl: { $in: uniqueTargets },
          $expr: { $lt: [{ $size: '$inboundLinks' }, MAX_INBOUND_LINKS_PER_PAGE] },
        },
        {
          $addToSet: { inboundLinks: fromUrl },
        }
      );
    },

    async resetStaleProcessing(scanId, attemptId, staleBefore) {
      const oid = toQueryId(scanId);
      const res = await CrawlQueueItemModel.updateMany(
        {
          scanId: oid,
          attemptId,
          state: 'processing',
          $or: [{ lockedAt: null }, { lockedAt: { $lte: staleBefore } }],
        },
        { $set: { state: 'pending', lockedAt: null } }
      );
      return res.modifiedCount ?? 0;
    },

    async claimBatch(scanId, attemptId, batchSize) {
      const oid = toQueryId(scanId);
      const claimed: QueuedCrawlItem[] = [];
      const now = new Date();
      for (let i = 0; i < batchSize; i += 1) {
        const doc = await CrawlQueueItemModel.findOneAndUpdate(
          { scanId: oid, attemptId, state: 'pending' },
          {
            $set: { state: 'processing', lockedAt: now },
            $inc: { attempts: 1 },
          },
          { sort: { depth: 1, _id: 1 }, new: true }
        ).lean();
        if (!doc) break;
        claimed.push({
          url: doc.url,
          normalizedUrl: doc.normalizedUrl,
          depth: doc.depth,
          discoveredFrom: doc.discoveredFrom ?? [],
          inboundLinks: doc.inboundLinks ?? [],
          inSitemap: Boolean(doc.inSitemap),
          attempts: doc.attempts ?? 1,
        });
      }
      return claimed;
    },

    async markDone(scanId, attemptId, normalizedUrls) {
      if (normalizedUrls.length === 0) return;
      const oid = toQueryId(scanId);
      await CrawlQueueItemModel.updateMany(
        { scanId: oid, attemptId, normalizedUrl: { $in: normalizedUrls } },
        { $set: { state: 'done', lockedAt: null } }
      );
    },

    async getCounts(scanId, attemptId) {
      const oid = toQueryId(scanId);
      const rows = await CrawlQueueItemModel.aggregate<{
        _id: { state: string; inSitemap: boolean };
        count: number;
      }>([
        { $match: { scanId: oid, attemptId } },
        {
          $group: {
            _id: { state: '$state', inSitemap: '$inSitemap' },
            count: { $sum: 1 },
          },
        },
      ]);

      let pending = 0;
      let processing = 0;
      let done = 0;
      let sitemapFound = 0;
      let sitemapChecked = 0;
      for (const row of rows) {
        if (row._id.state === 'pending') pending += row.count;
        else if (row._id.state === 'processing') processing += row.count;
        else if (row._id.state === 'done') done += row.count;

        if (row._id.inSitemap) {
          sitemapFound += row.count;
          if (row._id.state === 'done') sitemapChecked += row.count;
        }
      }

      return {
        total: pending + processing + done,
        pending,
        processing,
        done,
        sitemapFound,
        sitemapChecked,
      };
    },

    async getInboundLinksMap(scanId, attemptId) {
      const oid = toQueryId(scanId);
      const map = new Map<string, string[]>();
      const cursor = CrawlQueueItemModel.find(
        { scanId: oid, attemptId, 'inboundLinks.0': { $exists: true } },
        { normalizedUrl: 1, inboundLinks: 1 }
      )
        .lean()
        .cursor();
      for await (const doc of cursor) {
        map.set(doc.normalizedUrl, doc.inboundLinks ?? []);
      }
      return map;
    },

    async getDiscoverySourcesMap(scanId, attemptId) {
      const oid = toQueryId(scanId);
      const map = new Map<string, CrawlDiscoverySource[]>();
      const cursor = CrawlQueueItemModel.find(
        { scanId: oid, attemptId },
        { normalizedUrl: 1, discoveredFrom: 1 }
      )
        .lean()
        .cursor();
      for await (const doc of cursor) {
        map.set(doc.normalizedUrl, doc.discoveredFrom ?? []);
      }
      return map;
    },

    async clearAttempt(scanId, attemptId) {
      const oid = toQueryId(scanId);
      await CrawlQueueItemModel.deleteMany({ scanId: oid, attemptId });
    },
  };
}

export function createMongoPageStore(): BatchedPageStore {
  return {
    async upsertPages(scanId, attemptId, pages) {
      if (pages.length === 0) return;
      const oid = toQueryId(scanId);
      const ops = pages.map((page) => ({
        updateOne: {
          filter: { scanId: oid, attemptId, normalizedUrl: page.normalizedUrl },
          update: {
            $set: {
              url: page.url,
              finalUrl: page.finalUrl,
              depth: page.depth,
              discoveredFrom: page.discoveredFrom,
              inboundLinks: page.inboundLinks,
              status: page.status,
              httpStatus: page.httpStatus,
              redirectChain: page.redirectChain,
              inSitemap: page.inSitemap,
              jsRenderSkipped: page.jsRenderSkipped ?? false,
              title: page.title,
              metaDescription: page.metaDescription,
              canonicalUrl: page.canonicalUrl,
              canonicalizedElsewhere: page.canonicalizedElsewhere,
              isNoindex: page.isNoindex,
              renderMode: page.renderMode,
              responseTimeMs: page.responseTimeMs,
              htmlSizeBytes: page.htmlSizeBytes,
              pageScore: page.pageScore ?? null,
              categoryScores: page.categoryScores ?? [],
              checks: page.checks ?? [],
              issueCounts: page.issueCounts ?? { fail: 0, warn: 0, notChecked: 0, total: 0 },
              pageSnippet: page.pageSnippet ?? null,
              imagesMissingAlt: page.imagesMissingAlt ?? [],
              error: page.error,
            },
          },
          upsert: true,
        },
      }));
      await CrawlPageModel.bulkWrite(ops, { ordered: false });
    },

    async loadStatusIndex(scanId, attemptId) {
      const oid = toQueryId(scanId);
      const map = new Map<
        string,
        { status: CrawlPageStatus; httpStatus: number | null; error: string | null }
      >();
      const cursor = CrawlPageModel.find(
        { scanId: oid, attemptId },
        { normalizedUrl: 1, status: 1, httpStatus: 1, error: 1 }
      )
        .lean()
        .cursor();
      for await (const doc of cursor) {
        map.set(doc.normalizedUrl, {
          status: doc.status,
          httpStatus: doc.httpStatus,
          error: doc.error,
        });
      }
      return map;
    },
  };
}

/**
 * Estimates remaining crawl time in seconds from measured throughput so far.
 */
export function computeEtaSeconds(params: {
  crawledInSession: number;
  remainingCount: number;
  elapsedMs: number;
}): number | null {
  const { crawledInSession, remainingCount, elapsedMs } = params;
  if (remainingCount <= 0) return 0;
  if (crawledInSession < 1 || elapsedMs < 50) return null;
  const avgMsPerPage = elapsedMs / crawledInSession;
  return Math.max(1, Math.round((avgMsPerPage * remainingCount) / 1000));
}

function hasNoindexDirective(
  $: cheerio.CheerioAPI | null,
  headers: Record<string, string>
): boolean {
  const xRobots = headers['x-robots-tag'];
  if (xRobots && /\bnoindex\b|\bnone\b/i.test(xRobots)) {
    return true;
  }
  if ($) {
    let blocked = false;
    $('head meta').each((_idx, el) => {
      const name = ($(el).attr('name') ?? '').trim().toLowerCase();
      if (name === 'robots' || name === 'googlebot' || name === 'bingbot') {
        const content = ($(el).attr('content') ?? '').trim();
        if (content && /\bnoindex\b|\bnone\b/i.test(content)) {
          blocked = true;
          return false;
        }
      }
      return undefined;
    });
    return blocked;
  }
  return false;
}

function extractPageSignals(
  $: cheerio.CheerioAPI,
  finalUrl: string,
  headers: Record<string, string>
): {
  title: string | null;
  metaDescription: string | null;
  canonicalUrl: string | null;
  canonicalizedElsewhere: boolean;
  isNoindex: boolean;
} {
  const rawTitle = sanitizeUntrustedText($('head title').first().text(), { maxLength: 300 });
  const title = rawTitle.length > 0 ? rawTitle : null;

  const descMeta = $('head meta').filter((_idx, el) => {
    return ($(el).attr('name') ?? '').trim().toLowerCase() === 'description';
  });
  const rawDesc = sanitizeUntrustedText(descMeta.first().attr('content') ?? '', { maxLength: 500 });
  const metaDescription = rawDesc.length > 0 ? rawDesc : null;

  const canonicalEl = $('head link').filter((_idx, el) => {
    const rel = ($(el).attr('rel') ?? '').toLowerCase().split(/\s+/);
    return rel.includes('canonical');
  });
  const rawCanonical = (canonicalEl.first().attr('href') ?? '').trim();
  let canonicalUrl: string | null = null;
  let canonicalizedElsewhere = false;

  if (rawCanonical) {
    const resolvedCanonical = normalizeCrawlUrl(rawCanonical, finalUrl);
    const normalizedFinal = normalizeCrawlUrl(finalUrl);
    if (resolvedCanonical) {
      canonicalUrl = resolvedCanonical;
      if (normalizedFinal && resolvedCanonical !== normalizedFinal) {
        canonicalizedElsewhere = true;
      }
    }
  }

  return {
    title,
    metaDescription,
    canonicalUrl,
    canonicalizedElsewhere,
    isNoindex: hasNoindexDirective($, headers),
  };
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface BatchedCrawlLimits {
  /** null means unlimited pages. */
  maxPages: number | null;
  /** null means unlimited crawl depth. */
  maxDepth: number | null;
  /** null means unlimited total crawl duration (per-request timeouts still apply). */
  maxDurationMs: number | null;
  /** Number of items claimed and evaluated per batch (keeps memory flat). */
  batchSize: number;
  concurrency: number;
  hostDelayMs: number;
  maxRetries: number;
  /** null means unlimited Playwright JS-rendered pages. */
  maxPlaywrightPages: number | null;
  playwrightEnabled: boolean;
  /** null means unlimited unique external links (each still probed once and cached). */
  maxExternalLinks: number | null;
  fetchTimeoutMs: number;
  fetchMaxBytes: number;
  maxRedirects: number;
  playwrightTimeoutMs: number;
  userAgent: string;
  llmMaxInputChars: number;
  staleLockMs?: number;
}

export interface BatchedCrawlRunnerOptions {
  scanId: string;
  attemptId: string;
  allowedHostname: string;
  followLinks: boolean;
  allowMultipleHosts: boolean;
  startedAt: Date;
  initialLimitsHit?: CrawlLimitReason[];
  sitemapMeta?: {
    filesFetched: number;
    found: boolean;
    errors: string[];
  };
  queueStore: CrawlQueueStore;
  pageStore: BatchedPageStore;
  hostLimiter: HostLimiter;
  robotsResolver: (url: string) => Promise<RobotsInfo | null>;
  sitemapResolver: (url: string, robots: RobotsInfo | null) => Promise<SitemapInfo | null>;
  limits: BatchedCrawlLimits;
  isCancelRequested?: () => Promise<boolean> | boolean;
  fetchFn?: (url: string, options?: SafeFetchOptions) => Promise<SafeFetchResult>;
  playwrightFetchFn?: (
    url: string,
    options: { timeoutMs?: number; userAgent?: string }
  ) => Promise<PlaywrightFetchResult>;
  onProgress?: (progress: CrawlProgressDoc, force?: boolean) => Promise<void> | void;
  onPageTiming?: (timing: PageFetchTiming) => void;
  /** Optional hook invoked after each batch completes (useful for testing restart resume). */
  onBatchComplete?: (batchIndex: number, progress: CrawlProgressDoc) => Promise<void> | void;
  /** Optional max batches to process in this invocation (for testing restart resume). */
  maxBatches?: number;
  sleepFn?: (ms: number) => Promise<void>;
  externalLinkCache?: ExternalLinkCache;
  trapDetector?: UrlTrapDetector;
}

export interface BatchedCrawlRunnerResult {
  allowedHostname: string;
  progress: CrawlProgressDoc;
  limitsHit: CrawlLimitReason[];
  externalLinksChecked: number;
  externalLinksUnchecked: number;
  urlTrapsStopped: number;
  urlTrapSamples: string[];
  batchesProcessed: number;
  cancelled: boolean;
  stoppedEarly: boolean;
}

/**
 * Processes crawl work in flat-memory batches from a persistent `CrawlQueueStore`.
 *
 * Each batch:
 * 1. Claims up to `batchSize` pending URLs atomically.
 * 2. Fetches & renders each URL (respecting robots.txt, Redis per-host delay/concurrency,
 *    per-request timeouts & size caps, SSRF protection, and Cancel).
 * 3. Extracts internal links (filtering URL traps via `UrlTrapDetector`) and records
 *    inbound edges directly in the persistent queue store.
 * 4. Runs all 15 page-level SEO checks + scoring immediately inside the batch, upserts
 *    the evaluated rows into `crawl_pages`, marks the batch `'done'`, and frees all HTML.
 *
 * If a worker restarts mid-scan, calling `runBatchedCrawl` with the same `attemptId`
 * resets stale `'processing'` locks and resumes seamlessly where it stopped.
 */
export async function runBatchedCrawl(
  options: BatchedCrawlRunnerOptions
): Promise<BatchedCrawlRunnerResult> {
  const {
    scanId,
    attemptId,
    followLinks,
    allowMultipleHosts,
    queueStore,
    pageStore,
    hostLimiter,
    limits,
  } = options;
  const fetchFn = options.fetchFn ?? safeFetch;
  const playwrightFetchFn = options.playwrightFetchFn ?? fetchWithPlaywright;
  const sleepFn = options.sleepFn ?? defaultSleep;
  const trapDetector = options.trapDetector ?? new UrlTrapDetector();
  const externalLinkCache =
    options.externalLinkCache ??
    new ExternalLinkCache({
      maxUniqueLinks: limits.maxExternalLinks,
      timeoutMs: Math.min(limits.fetchTimeoutMs, 6000),
      maxRedirects: limits.maxRedirects,
      userAgent: limits.userAgent,
    });

  const staleBefore = new Date(Date.now() - (limits.staleLockMs ?? 120_000));
  await queueStore.resetStaleProcessing(scanId, attemptId, staleBefore);

  // Light status cache (~100 bytes/URL) reused for same-host broken-link checks.
  const statusIndex = await pageStore.loadStatusIndex(scanId, attemptId);

  const limitsHit = new Set<CrawlLimitReason>(options.initialLimitsHit ?? []);
  const sessionStartedMs = Date.now();
  const deadlineMs =
    limits.maxDurationMs !== null ? options.startedAt.getTime() + limits.maxDurationMs : null;

  let allowedHostname = options.allowedHostname;
  let playwrightPagesUsed = 0;
  let crawledInSession = 0;
  let pagesFailed = 0;
  for (const existing of statusIndex.values()) {
    if (existing.status === 'failed') pagesFailed += 1;
  }
  let maxProgressPercent = 0;
  let lastIntraBatchProgressAt = 0;
  let inFlightDone = 0;
  let inFlightSitemapDone = 0;
  let batchesProcessed = 0;
  let cancelled = false;
  let stoppedEarly = false;
  let currentStep: string | null = 'Crawling pages';
  let currentUrl: string | null = null;
  const sitemapMeta = options.sitemapMeta;

  const checkCancelled = async (): Promise<boolean> => {
    if (cancelled) return true;
    if (!options.isCancelRequested) return false;
    try {
      const requested = await options.isCancelRequested();
      if (requested) {
        cancelled = true;
        limitsHit.add('cancelled');
        return true;
      }
    } catch {
      // Transient cancel check errors should not abort crawling.
    }
    return false;
  };

  const getEffectiveDelayMs = (robotsForHost: RobotsInfo | null): number =>
    Math.max(
      limits.hostDelayMs,
      robotsForHost?.crawlDelayMs
        ? Math.min(robotsForHost.crawlDelayMs, MAX_ROBOTS_CRAWL_DELAY_MS)
        : 0
    );

  const fetchWithBackoff = async (
    url: string,
    robotsForHost: RobotsInfo | null
  ): Promise<{
    res: SafeFetchResult;
    limiterWaitMs: number;
    fetchMs: number;
    retries: number;
    backoffWaitMs: number;
  }> => {
    let lastResult: SafeFetchResult | null = null;
    let limiterWaitMs = 0;
    let fetchMs = 0;
    let retries = 0;
    let backoffWaitMs = 0;
    const host = new URL(url).hostname.toLowerCase();
    const effectiveDelayMs = getEffectiveDelayMs(robotsForHost);

    for (let attempt = 0; attempt <= limits.maxRetries; attempt += 1) {
      if (await checkCancelled()) {
        throw new Error('Crawl cancelled by owner.');
      }

      const remainingMs = deadlineMs !== null ? deadlineMs - Date.now() : null;
      if (remainingMs !== null && remainingMs <= 0) {
        limitsHit.add('max_duration');
        throw new Error('Crawl time limit reached before completing request.');
      }

      const waitStart = Date.now();
      const lease = await hostLimiter.acquire(host, {
        maxConcurrency: limits.concurrency,
        minDelayMs: effectiveDelayMs,
        deadlineMs: deadlineMs ?? Date.now() + 60 * 60 * 1000,
      });
      limiterWaitMs += Date.now() - waitStart;

      if (!lease) {
        if (deadlineMs !== null && Date.now() >= deadlineMs) {
          limitsHit.add('max_duration');
          throw new Error('Crawl time limit reached while waiting for host slot.');
        }
        // In unlimited mode, retry acquiring the lease after a brief pause.
        await sleepFn(200);
        attempt -= 1;
        continue;
      }

      let res: SafeFetchResult;
      const fetchStart = Date.now();
      try {
        res = await fetchFn(url, {
          timeoutMs:
            remainingMs !== null ? Math.min(limits.fetchTimeoutMs, remainingMs) : limits.fetchTimeoutMs,
          maxBytes: limits.fetchMaxBytes,
          maxRedirects: limits.maxRedirects,
          userAgent: limits.userAgent,
        });
      } finally {
        fetchMs += Date.now() - fetchStart;
        await lease.release();
      }

      lastResult = res;

      if (!RETRYABLE_STATUSES.has(res.status) || attempt >= limits.maxRetries) {
        return { res, limiterWaitMs, fetchMs, retries, backoffWaitMs };
      }

      if (await checkCancelled()) {
        return { res, limiterWaitMs, fetchMs, retries, backoffWaitMs };
      }

      retries += 1;
      const retryMs = parseRetryAfterMs(res.headers['retry-after'], attempt);
      await hostLimiter.reportBackoff(host, retryMs);
      const waitBudget = deadlineMs !== null ? deadlineMs - Date.now() : retryMs;
      if (deadlineMs !== null && waitBudget <= 0) {
        limitsHit.add('max_duration');
        return { res, limiterWaitMs, fetchMs, retries, backoffWaitMs };
      }
      const backoffStart = Date.now();
      await sleepFn(Math.min(retryMs, waitBudget));
      backoffWaitMs += Date.now() - backoffStart;
    }

    if (!lastResult) {
      throw new Error('Request did not produce a response.');
    }
    return { res: lastResult, limiterWaitMs, fetchMs, retries, backoffWaitMs };
  };

  const makeProgress = (
    counts: CrawlQueueCounts,
    completedAt: Date | null = null
  ): CrawlProgressDoc => {
    const pagesDiscovered = counts.total;
    const effectiveDone = Math.min(pagesDiscovered, counts.done + inFlightDone);
    const effectiveProcessing = Math.max(0, counts.processing - inFlightDone);
    const effectiveSitemapChecked = Math.min(
      counts.sitemapFound,
      counts.sitemapChecked + inFlightSitemapDone
    );
    const remaining = counts.pending + effectiveProcessing;
    const elapsedMs = Date.now() - sessionStartedMs;
    const trapCount = trapDetector.getCount();
    const pagesCrawled = effectiveDone;
    const discoveryComplete = !followLinks || (completedAt !== null && remaining === 0);
    const isFinished = completedAt !== null && !cancelled && !stoppedEarly;
    const calc = computeCrawlProgressPercent({
      pagesDiscovered,
      pagesCrawled,
      discoveryComplete,
      isActive: completedAt === null,
      isCompleted: isFinished,
      previousMaxPercent: maxProgressPercent,
    });
    if (calc.percent !== null && calc.percent > maxProgressPercent) {
      maxProgressPercent = Math.min(99, calc.percent);
    }
    const etaSeconds =
      completedAt !== null
        ? 0
        : computeEtaSeconds({
            crawledInSession,
            remainingCount: remaining,
            elapsedMs,
          });
    return {
      currentStep,
      currentUrl,
      pagesDiscovered,
      pagesCrawled,
      pagesFailed,
      pagesQueued: counts.pending,
      pagesProcessing: effectiveProcessing,
      discoveryComplete,
      progressPercent: calc.percent,
      sitemapUrlsFound: counts.sitemapFound,
      sitemapUrlsChecked: effectiveSitemapChecked,
      sitemapFilesFetched: sitemapMeta?.filesFetched ?? 0,
      sitemapFound: sitemapMeta?.found ?? counts.sitemapFound > 0,
      sitemapErrors: sitemapMeta?.errors ?? [],
      etaSeconds,
      urlTrapsStopped: trapCount,
      urlTrapSamples: trapDetector.getSampleReasons(),
      limitsHit: [...limitsHit],
      startedAt: options.startedAt,
      completedAt,
    };
  };

  const emitLiveProgress = async (force = false): Promise<void> => {
    if (!options.onProgress) return;
    const now = Date.now();
    if (!force && now - lastIntraBatchProgressAt < 750) return;
    lastIntraBatchProgressAt = now;
    try {
      const counts = await queueStore.getCounts(scanId, attemptId);
      await options.onProgress(makeProgress(counts), force);
    } catch {
      // Transient progress query errors must never abort the crawl.
    }
  };

  const buildCrawledMapProxy = (): Map<string, CrawledPageRecord> => {
    // Lightweight adapter so `evaluateCrawledPage` can reuse statusIndex without
    // holding full CrawledPageRecord objects or HTML in memory.
    const proxy = new Map<string, CrawledPageRecord>();
    const origGet = proxy.get.bind(proxy);
    proxy.get = (key: string): CrawledPageRecord | undefined => {
      const cached = origGet(key);
      if (cached) return cached;
      const light = statusIndex.get(key);
      if (!light) return undefined;
      return {
        url: key,
        normalizedUrl: key,
        finalUrl: null,
        depth: null,
        discoveredFrom: [],
        inboundLinks: [],
        status: light.status,
        httpStatus: light.httpStatus,
        redirectChain: [],
        inSitemap: false,
        jsRenderSkipped: false,
        title: null,
        metaDescription: null,
        canonicalUrl: null,
        canonicalizedElsewhere: false,
        isNoindex: false,
        renderMode: null,
        responseTimeMs: null,
        htmlSizeBytes: null,
        error: light.error,
      };
    };
    return proxy;
  };

  const crawledMapAdapter = buildCrawledMapProxy();

  const processOne = async (item: QueuedCrawlItem): Promise<CrawledPageRecord> => {
    const entryStartedAt = Date.now();
    const isSeed = item.discoveredFrom.includes('seed') && item.depth === 0;
    currentStep = isSeed ? 'Crawling start page' : 'Crawling pages';
    currentUrl = item.url;

    const robotsForHost = await options.robotsResolver(item.url);
    const sitemapForHost = await options.sitemapResolver(item.url, robotsForHost);

    if (robotsForHost && !robotsForHost.isAllowed(item.url)) {
      limitsHit.add('robots_disallowed');
      const record: CrawledPageRecord = {
        url: item.url,
        normalizedUrl: item.normalizedUrl,
        finalUrl: null,
        depth: item.depth,
        discoveredFrom: item.discoveredFrom,
        inboundLinks: item.inboundLinks,
        status: 'robots_blocked',
        httpStatus: null,
        redirectChain: [],
        inSitemap: item.inSitemap,
        jsRenderSkipped: false,
        title: null,
        metaDescription: null,
        canonicalUrl: null,
        canonicalizedElsewhere: false,
        isNoindex: false,
        renderMode: null,
        responseTimeMs: null,
        htmlSizeBytes: null,
        error: 'Disallowed by robots.txt',
      };
      statusIndex.set(record.normalizedUrl, {
        status: record.status,
        httpStatus: record.httpStatus,
        error: record.error,
      });
      const evaluated = await evaluateCrawledPage({
        record,
        html: null,
        headers: {},
        robots: robotsForHost,
        sitemap: sitemapForHost,
        allowedHostname,
        crawledMap: crawledMapAdapter,
        externalLinkCache,
      });
      options.onPageTiming?.({
        url: item.url,
        renderMode: null,
        status: 'robots_blocked',
        httpStatus: null,
        limiterWaitMs: 0,
        fetchMs: 0,
        retries: 0,
        backoffWaitMs: 0,
        totalMs: Date.now() - entryStartedAt,
      });
      return {
        ...record,
        checks: evaluated.checks,
        categoryScores: evaluated.categoryScores,
        pageScore: evaluated.pageScore,
        issueCounts: evaluated.issueCounts,
        pageSnippet: null,
        imagesMissingAlt: [],
      };
    }

    let limiterWaitMs = 0;
    let fetchMs = 0;
    let retries = 0;
    let backoffWaitMs = 0;
    let renderModeUsed: 'static' | 'playwright' | null = null;

    try {
      const fetchOutcome = await fetchWithBackoff(item.url, robotsForHost);
      const res = fetchOutcome.res;
      limiterWaitMs = fetchOutcome.limiterWaitMs;
      fetchMs = fetchOutcome.fetchMs;
      retries = fetchOutcome.retries;
      backoffWaitMs = fetchOutcome.backoffWaitMs;

      if (isSeed && !allowMultipleHosts) {
        allowedHostname = new URL(res.url).hostname.toLowerCase();
      }

      const contentType = (res.headers['content-type'] ?? '').toLowerCase();
      const isHtml =
        contentType.includes('text/html') ||
        contentType.includes('application/xhtml+xml') ||
        /<html/i.test(res.text);

      let html: string | null = res.text;
      let finalUrl = res.url;
      let httpStatus = res.status;
      let headers = res.headers;
      let htmlSizeBytes = res.body.byteLength;
      let responseTimeMs = res.responseTimeMs;
      let renderMode: 'static' | 'playwright' = 'static';
      let jsRenderSkipped = false;
      let playwrightNote: string | null = null;

      if (isHtml && res.status >= 200 && res.status < 300 && looksJsRendered(res.text)) {
        const budgetExhausted =
          limits.maxPlaywrightPages !== null && playwrightPagesUsed >= limits.maxPlaywrightPages;
        if (!limits.playwrightEnabled || budgetExhausted) {
          jsRenderSkipped = true;
          if (limits.playwrightEnabled) {
            limitsHit.add('max_playwright_pages');
            playwrightNote =
              'Playwright page budget reached; JS content checks were marked not checked.';
          } else {
            playwrightNote =
              'Playwright rendering is disabled; JS content checks were marked not checked.';
          }
        } else if (!(await checkCancelled())) {
          playwrightPagesUsed += 1;
          currentStep = 'Rendering JS page (Playwright)';
          currentUrl = res.url;
          const pwStart = Date.now();
          try {
            const rendered = await playwrightFetchFn(res.url, {
              timeoutMs: limits.playwrightTimeoutMs,
              userAgent: limits.userAgent,
            });
            html = rendered.html;
            finalUrl = rendered.url;
            httpStatus = rendered.status || res.status;
            headers = { ...res.headers, ...rendered.headers };
            htmlSizeBytes = Buffer.byteLength(rendered.html, 'utf8');
            responseTimeMs = rendered.responseTimeMs;
            renderMode = 'playwright';
          } catch (error) {
            jsRenderSkipped = true;
            const reason = error instanceof Error ? error.message : 'Playwright failed';
            playwrightNote = `JS rendering failed; content checks were marked not checked (${reason}).`;
          } finally {
            fetchMs += Date.now() - pwStart;
          }
        } else {
          jsRenderSkipped = true;
        }
      }
      renderModeUsed = renderMode;

      const redirected = res.redirectChain.length > 0;
      let pageStatus: CrawlPageStatus = 'ok';
      if (isUnverifiableHttpStatus(httpStatus)) {
        pageStatus = 'unverifiable';
        limitsHit.add('unverifiable_pages');
      } else if (httpStatus >= 400) {
        pageStatus = 'failed';
        pagesFailed += 1;
        limitsHit.add('page_errors');
      } else if (redirected) {
        pageStatus = 'redirect';
      }

      let signals = {
        title: null as string | null,
        metaDescription: null as string | null,
        canonicalUrl: null as string | null,
        canonicalizedElsewhere: false,
        isNoindex: hasNoindexDirective(null, headers),
      };

      const inboundTargets: string[] = [];
      const toEnqueue: CrawlQueueSeedInput[] = [];
      const seenOutTargets = new Set<string>();

      if (isHtml && httpStatus >= 200 && httpStatus < 400 && !jsRenderSkipped && html) {
        const $ = cheerio.load(html);
        signals = extractPageSignals($, finalUrl, headers);

        const nextDepth = item.depth !== null ? item.depth + 1 : 1;
        $('a[href]').each((_idx, el) => {
          const rawHref = $(el).attr('href');
          if (!rawHref) return;
          const discoveredFetchUrl = prepareFetchUrl(rawHref, finalUrl);
          if (!discoveredFetchUrl) return;
          if (!allowMultipleHosts && !isSameCrawlHost(discoveredFetchUrl, allowedHostname)) {
            return;
          }
          if (!isLikelyHtmlUrl(discoveredFetchUrl)) return;

          const targetKey = normalizeCrawlUrl(discoveredFetchUrl);
          if (!targetKey || seenOutTargets.has(targetKey)) return;
          seenOutTargets.add(targetKey);
          inboundTargets.push(targetKey);

          if (!followLinks) return;

          if (limits.maxDepth !== null && nextDepth > limits.maxDepth) {
            limitsHit.add('max_depth');
            return;
          }

          const trap = trapDetector.check(discoveredFetchUrl, 'internal_link');
          if (trap.trapped) {
            limitsHit.add('url_trap');
            return;
          }

          toEnqueue.push({
            url: discoveredFetchUrl,
            normalizedUrl: targetKey,
            depth: nextDepth,
            source: 'internal_link',
            inSitemap: false,
          });
        });
      }

      if (inboundTargets.length > 0) {
        await queueStore.recordInboundLinks(scanId, attemptId, finalUrl, inboundTargets);
      }
      if (toEnqueue.length > 0) {
        await queueStore.enqueueMany(scanId, attemptId, toEnqueue);
        await emitLiveProgress(false);
      }

      const record: CrawledPageRecord = {
        url: item.url,
        normalizedUrl: item.normalizedUrl,
        finalUrl,
        depth: item.depth,
        discoveredFrom: item.discoveredFrom,
        inboundLinks: item.inboundLinks,
        status: pageStatus,
        httpStatus,
        redirectChain: res.redirectChain,
        inSitemap: item.inSitemap,
        jsRenderSkipped,
        title: signals.title,
        metaDescription: signals.metaDescription,
        canonicalUrl: signals.canonicalUrl,
        canonicalizedElsewhere: signals.canonicalizedElsewhere,
        isNoindex: signals.isNoindex,
        renderMode,
        responseTimeMs,
        htmlSizeBytes,
        error:
          pageStatus === 'unverifiable'
            ? `Could not verify (HTTP ${httpStatus})`
            : httpStatus >= 400
              ? `HTTP ${httpStatus}`
              : playwrightNote,
      };

      statusIndex.set(record.normalizedUrl, {
        status: record.status,
        httpStatus: record.httpStatus,
        error: record.error,
      });

      const targetHost = allowMultipleHosts
        ? new URL(finalUrl).hostname.toLowerCase()
        : allowedHostname;

      const evaluated = await evaluateCrawledPage({
        record,
        html: isHtml && httpStatus >= 200 && httpStatus < 400 ? html : null,
        headers,
        robots: robotsForHost,
        sitemap: sitemapForHost,
        allowedHostname: targetHost,
        crawledMap: crawledMapAdapter,
        externalLinkCache,
      });

      const llmContext =
        html && isHtml && httpStatus >= 200 && httpStatus < 400 && !jsRenderSkipped
          ? extractPageContextForLlm(html, finalUrl, limits.llmMaxInputChars)
          : { pageSnippet: null, imagesMissingAlt: [] };

      // Free HTML reference immediately so memory stays flat across 1,000+ pages.
      html = null;

      options.onPageTiming?.({
        url: item.url,
        renderMode: renderModeUsed,
        status: pageStatus,
        httpStatus,
        limiterWaitMs,
        fetchMs,
        retries,
        backoffWaitMs,
        totalMs: Date.now() - entryStartedAt,
      });

      return {
        ...record,
        checks: evaluated.checks,
        categoryScores: evaluated.categoryScores,
        pageScore: evaluated.pageScore,
        issueCounts: evaluated.issueCounts,
        pageSnippet: llmContext.pageSnippet,
        imagesMissingAlt: llmContext.imagesMissingAlt,
      };
    } catch (error) {
      if (cancelled) {
        throw error;
      }

      const unverifiable = isUnverifiableFetchError(error);
      if (unverifiable) {
        limitsHit.add('unverifiable_pages');
      } else {
        pagesFailed += 1;
        limitsHit.add('page_errors');
      }

      const message = error instanceof Error ? error.message : 'Failed to crawl page';
      const record: CrawledPageRecord = {
        url: item.url,
        normalizedUrl: item.normalizedUrl,
        finalUrl: null,
        depth: item.depth,
        discoveredFrom: item.discoveredFrom,
        inboundLinks: item.inboundLinks,
        status: unverifiable ? 'unverifiable' : 'failed',
        httpStatus: null,
        redirectChain: [],
        inSitemap: item.inSitemap,
        jsRenderSkipped: false,
        title: null,
        metaDescription: null,
        canonicalUrl: null,
        canonicalizedElsewhere: false,
        isNoindex: false,
        renderMode: null,
        responseTimeMs: null,
        htmlSizeBytes: null,
        error: unverifiable ? `Could not verify (${message})` : message,
      };

      statusIndex.set(record.normalizedUrl, {
        status: record.status,
        httpStatus: record.httpStatus,
        error: record.error,
      });

      const evaluated = await evaluateCrawledPage({
        record,
        html: null,
        headers: {},
        robots: robotsForHost,
        sitemap: sitemapForHost,
        allowedHostname,
        crawledMap: crawledMapAdapter,
        externalLinkCache,
      });

      options.onPageTiming?.({
        url: item.url,
        renderMode: renderModeUsed,
        status: record.status,
        httpStatus: null,
        limiterWaitMs,
        fetchMs,
        retries,
        backoffWaitMs,
        totalMs: Date.now() - entryStartedAt,
      });

      return {
        ...record,
        checks: evaluated.checks,
        categoryScores: evaluated.categoryScores,
        pageScore: evaluated.pageScore,
        issueCounts: evaluated.issueCounts,
        pageSnippet: null,
        imagesMissingAlt: [],
      };
    }
  };

  while (true) {
    if (await checkCancelled()) {
      break;
    }

    if (deadlineMs !== null && Date.now() >= deadlineMs) {
      const counts = await queueStore.getCounts(scanId, attemptId);
      if (counts.pending > 0) limitsHit.add('max_duration');
      break;
    }

    if (options.maxBatches !== undefined && batchesProcessed >= options.maxBatches) {
      stoppedEarly = true;
      break;
    }

    let claimCount = limits.batchSize;
    if (limits.maxPages !== null) {
      const counts = await queueStore.getCounts(scanId, attemptId);
      const remainingBudget = limits.maxPages - counts.done;
      if (remainingBudget <= 0) {
        if (counts.pending > 0) limitsHit.add('max_pages');
        break;
      }
      claimCount = Math.min(claimCount, remainingBudget);
    }

    const batch = await queueStore.claimBatch(scanId, attemptId, claimCount);
    if (batch.length === 0) {
      break;
    }

    // Immediately report accurate claimed counts & starting URL before slow fetches begin.
    const firstItem = batch[0];
    if (firstItem) {
      currentStep =
        firstItem.discoveredFrom.includes('seed') && firstItem.depth === 0
          ? 'Crawling start page'
          : 'Crawling pages';
      currentUrl = firstItem.url;
    }
    await emitLiveProgress(batchesProcessed === 0);

    const batchRecords: CrawledPageRecord[] = [];
    const doneKeys: string[] = [];
    let cursor = 0;

    const worker = async (): Promise<void> => {
      while (cursor < batch.length) {
        if (await checkCancelled()) return;
        if (deadlineMs !== null && Date.now() >= deadlineMs) {
          limitsHit.add('max_duration');
          return;
        }
        const idx = cursor;
        cursor += 1;
        const item = batch[idx];
        if (!item) return;

        try {
          const evaluated = await processOne(item);
          batchRecords.push(evaluated);
          doneKeys.push(item.normalizedUrl);
          crawledInSession += 1;
          inFlightDone += 1;
          if (item.inSitemap) inFlightSitemapDone += 1;
          await emitLiveProgress(false);
        } catch (err) {
          if (cancelled) return;
          // Ensure every discovered page reaches a terminal state instead of vanishing.
          const errMsg = err instanceof Error ? err.message : 'Unexpected crawl processing error';
          pagesFailed += 1;
          limitsHit.add('page_errors');
          const fallbackRecord: CrawledPageRecord = {
            url: item.url,
            normalizedUrl: item.normalizedUrl,
            finalUrl: null,
            depth: item.depth,
            discoveredFrom: item.discoveredFrom,
            inboundLinks: item.inboundLinks,
            status: 'failed',
            httpStatus: null,
            redirectChain: [],
            inSitemap: item.inSitemap,
            jsRenderSkipped: false,
            title: null,
            metaDescription: null,
            canonicalUrl: null,
            canonicalizedElsewhere: false,
            isNoindex: false,
            renderMode: null,
            responseTimeMs: null,
            htmlSizeBytes: null,
            error: errMsg,
          };
          statusIndex.set(fallbackRecord.normalizedUrl, {
            status: 'failed',
            httpStatus: null,
            error: errMsg,
          });
          batchRecords.push(fallbackRecord);
          doneKeys.push(item.normalizedUrl);
          crawledInSession += 1;
          inFlightDone += 1;
          if (item.inSitemap) inFlightSitemapDone += 1;
          await emitLiveProgress(false);
        }
      }
    };

    const workerCount = Math.max(1, Math.min(limits.concurrency, batch.length));
    await Promise.all(Array.from({ length: workerCount }, () => worker()));

    if (batchRecords.length > 0) {
      await pageStore.upsertPages(scanId, attemptId, batchRecords);
    }
    if (doneKeys.length > 0) {
      await queueStore.markDone(scanId, attemptId, doneKeys);
    }
    inFlightDone = 0;
    inFlightSitemapDone = 0;

    batchesProcessed += 1;
    const counts = await queueStore.getCounts(scanId, attemptId);
    const progress = makeProgress(counts);
    await options.onProgress?.(progress, true);
    await options.onBatchComplete?.(batchesProcessed, progress);

    if (cancelled) {
      break;
    }
  }

  const finalCounts = await queueStore.getCounts(scanId, attemptId);
  if (!cancelled && !stoppedEarly && finalCounts.pending > 0) {
    if (deadlineMs !== null && Date.now() >= deadlineMs) limitsHit.add('max_duration');
    else if (limits.maxPages !== null && finalCounts.done >= limits.maxPages) limitsHit.add('max_pages');
  }

  currentStep = cancelled
    ? 'Cancelled (partial results saved)'
    : stoppedEarly
      ? 'Paused between batches'
      : 'Crawl finished';
  currentUrl = null;
  const finalProgress = makeProgress(finalCounts, stoppedEarly ? null : new Date());
  await options.onProgress?.(finalProgress, true);

  const extStats = externalLinkCache.getStats();
  if (extStats.unchecked > 0) {
    limitsHit.add('max_external_links');
  }

  return {
    allowedHostname,
    progress: finalProgress,
    limitsHit: [...limitsHit],
    externalLinksChecked: extStats.checked,
    externalLinksUnchecked: extStats.unchecked,
    urlTrapsStopped: trapDetector.getCount(),
    urlTrapSamples: trapDetector.getSampleReasons(),
    batchesProcessed,
    cancelled,
    stoppedEarly,
  };
}
