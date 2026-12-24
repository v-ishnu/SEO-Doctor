import * as cheerio from 'cheerio';
import {
  isUnverifiableFetchError,
  isUnverifiableHttpStatus,
} from '@/lib/crawler/externalLinkCache';
import type { HostLimiter } from '@/lib/crawler/hostLimiter';
import {
  isLikelyHtmlUrl,
  isSameCrawlHost,
  normalizeCrawlUrl,
  prepareFetchUrl,
} from '@/lib/crawler/urlNormalizer';
import { looksJsRendered } from '@/lib/fetcher/fetchPage';
import { fetchWithPlaywright, type PlaywrightFetchResult } from '@/lib/fetcher/playwrightFetch';
import type { RobotsInfo } from '@/lib/fetcher/robots';
import type { DiscoveredSitemapUrl } from '@/lib/fetcher/sitemap';
import type { CrawlDiscoverySource, CrawlPageStatus } from '@/lib/models/CrawlPage';
import type {
  CategoryScoreDoc,
  CheckResultDoc,
  CrawlLimitReason,
  RedirectHopDoc,
} from '@/lib/models/Scan';
import { safeFetch, type SafeFetchOptions, type SafeFetchResult } from '@/lib/security/safeFetch';
import { sanitizeUntrustedText } from '@/lib/security/untrustedContent';
import type { PageFetchTiming } from '@/lib/telemetry/scanTimings';

const MAX_INBOUND_LINKS_PER_PAGE = 50;
const MAX_ROBOTS_CRAWL_DELAY_MS = 5000;
const MAX_RETRY_AFTER_MS = 15000;
const RETRYABLE_STATUSES = new Set([429, 503]);

export interface CrawlLimits {
  /** null means unlimited pages. */
  maxPages: number | null;
  /** null means unlimited depth. */
  maxDepth: number | null;
  /** null means unlimited total crawl duration (per-request timeouts still apply). */
  maxDurationMs: number | null;
  concurrency: number;
  hostDelayMs: number;
  maxRetries: number;
  /** null means unlimited Playwright JS-rendered pages. */
  maxPlaywrightPages: number | null;
  playwrightEnabled: boolean;
  fetchTimeoutMs: number;
  fetchMaxBytes: number;
  maxRedirects: number;
  playwrightTimeoutMs: number;
  userAgent: string;
}

export interface CrawledPageRecord {
  /** Exact URL as discovered (used when fetching). */
  url: string;
  /** Normalized URL used strictly as the deduplication key. */
  normalizedUrl: string;
  finalUrl: string | null;
  depth: number | null;
  discoveredFrom: CrawlDiscoverySource[];
  inboundLinks: string[];
  status: CrawlPageStatus;
  httpStatus: number | null;
  redirectChain: RedirectHopDoc[];
  inSitemap: boolean;
  jsRenderSkipped: boolean;
  title: string | null;
  metaDescription: string | null;
  canonicalUrl: string | null;
  canonicalizedElsewhere: boolean;
  isNoindex: boolean;
  renderMode: 'static' | 'playwright' | null;
  responseTimeMs: number | null;
  htmlSizeBytes: number | null;
  pageScore?: number | null;
  categoryScores?: CategoryScoreDoc[];
  checks?: CheckResultDoc[];
  issueCounts?: {
    fail: number;
    warn: number;
    notChecked: number;
    total: number;
  };
  pageSnippet?: string | null;
  imagesMissingAlt?: string[];
  error: string | null;
}

export interface CapturedPageData {
  record: CrawledPageRecord;
  html: string | null;
  headers: Record<string, string>;
  robots: RobotsInfo | null;
}

export interface CrawlSeedCapture {
  url: string;
  finalUrl: string;
  status: number;
  headers: Record<string, string>;
  html: string;
  htmlSizeBytes: number;
  redirectChain: RedirectHopDoc[];
  responseTimeMs: number;
  renderMode: 'static' | 'playwright';
  jsRenderSkipped: boolean;
  playwrightNote: string | null;
}

export interface CrawlProgressSnapshot {
  currentStep: string | null;
  currentUrl: string | null;
  pagesDiscovered: number;
  pagesCrawled: number;
  pagesFailed: number;
  pagesQueued: number;
  sitemapUrlsFound: number;
  sitemapUrlsChecked: number;
  limitsHit: CrawlLimitReason[];
  startedAt: Date;
  completedAt: Date | null;
}

export interface SiteCrawlResult {
  allowedHostname: string;
  seedPage: CrawlSeedCapture | null;
  pages: CrawledPageRecord[];
  sitemapUrlsFound: number;
  sitemapUrlsChecked: number;
  limitsHit: CrawlLimitReason[];
  progress: CrawlProgressSnapshot;
  playwrightPagesUsed: number;
  cancelled: boolean;
}

export interface SiteCrawlerOptions {
  seedUrl: string;
  /** Optional list of additional user-specified URLs (used in `list` mode). */
  seedUrls?: string[];
  /** When false, only seedUrls (and optional sitemapUrls) are crawled without link following. */
  followLinks?: boolean;
  /** When true (list mode), allows multiple hosts while validating robots.txt per origin. */
  allowMultipleHosts?: boolean;
  robots: RobotsInfo | null;
  robotsResolver?: (url: string) => Promise<RobotsInfo | null>;
  sitemapUrls: DiscoveredSitemapUrl[];
  initialLimitsHit?: CrawlLimitReason[];
  hostLimiter: HostLimiter;
  limits: CrawlLimits;
  isCancelRequested?: () => Promise<boolean> | boolean;
  fetchFn?: (url: string, options?: SafeFetchOptions) => Promise<SafeFetchResult>;
  playwrightFetchFn?: (
    url: string,
    options: { timeoutMs?: number; userAgent?: string }
  ) => Promise<PlaywrightFetchResult>;
  onProgress?: (progress: CrawlProgressSnapshot) => Promise<void> | void;
  onPageCrawled?: (page: CrawledPageRecord) => Promise<void> | void;
  onPageCaptured?: (data: CapturedPageData) => Promise<void> | void;
  onPageTiming?: (timing: PageFetchTiming) => void;
  sleepFn?: (ms: number) => Promise<void>;
}

interface QueueEntry {
  fetchUrl: string;
  normalizedUrl: string;
  depth: number | null;
  source: CrawlDiscoverySource;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function parseRetryAfterMs(headerValue: string | undefined, attempt: number): number {
  if (headerValue) {
    const trimmed = headerValue.trim();
    const seconds = Number(trimmed);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.min(MAX_RETRY_AFTER_MS, Math.round(seconds * 1000));
    }
    const parsedDate = Date.parse(trimmed);
    if (Number.isFinite(parsedDate)) {
      const diff = parsedDate - Date.now();
      if (diff > 0) {
        return Math.min(MAX_RETRY_AFTER_MS, Math.round(diff));
      }
    }
  }
  const base = 1000 * 2 ** attempt;
  const jitter = Math.floor(Math.random() * 250);
  return Math.min(MAX_RETRY_AFTER_MS, base + jitter);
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

/**
 * Polite, bounded site crawler supporting `site` and `list` modes.
 *
 * Key invariants:
 * - Normalized URLs are used ONLY as deduplication/comparison keys. Every
 *   outbound fetch uses the exact URL as discovered (minus #fragment).
 * - `maxDepth` is unlimited (`null`) by default; page limit & time limit govern crawl size.
 * - Per-host delay and concurrency are enforced globally via `hostLimiter`.
 * - HTTP 403, 429, 5xx, timeouts, and network errors are marked `unverifiable`
 *   (never failed/broken and never lowering scores).
 * - If a page requires JS rendering and the Playwright budget is exhausted,
 *   `jsRenderSkipped` is set to true so empty-shell content checks are skipped.
 * - Cooperative cancellation stops scheduling immediately and preserves partial results.
 */
export async function crawlSite(options: SiteCrawlerOptions): Promise<SiteCrawlResult> {
  const { limits, hostLimiter } = options;
  const followLinks = options.followLinks ?? true;
  const allowMultipleHosts = options.allowMultipleHosts ?? false;
  const fetchFn = options.fetchFn ?? safeFetch;
  const playwrightFetchFn = options.playwrightFetchFn ?? fetchWithPlaywright;
  const sleepFn = options.sleepFn ?? defaultSleep;

  const startedAt = new Date();
  const deadlineMs =
    limits.maxDurationMs !== null ? startedAt.getTime() + limits.maxDurationMs : null;

  const seedFetchUrl = prepareFetchUrl(options.seedUrl);
  const seedNormalized = seedFetchUrl ? normalizeCrawlUrl(seedFetchUrl) : null;
  if (!seedFetchUrl || !seedNormalized) {
    throw new Error('Invalid seed URL for site crawl.');
  }

  let allowedHostname = new URL(seedFetchUrl).hostname.toLowerCase();

  const resolveRobots = async (url: string): Promise<RobotsInfo | null> => {
    if (options.robotsResolver) {
      return options.robotsResolver(url);
    }
    return options.robots;
  };

  const getEffectiveDelayMs = (robotsForHost: RobotsInfo | null): number =>
    Math.max(
      limits.hostDelayMs,
      robotsForHost?.crawlDelayMs
        ? Math.min(robotsForHost.crawlDelayMs, MAX_ROBOTS_CRAWL_DELAY_MS)
        : 0
    );

  const limitsHit = new Set<CrawlLimitReason>(options.initialLimitsHit ?? []);
  const sitemapKeys = new Set<string>();
  const discoverySources = new Map<string, Set<CrawlDiscoverySource>>();
  const inboundLinks = new Map<string, Set<string>>();
  const enqueuedOrVisited = new Set<string>();
  const results = new Map<string, CrawledPageRecord>();
  const queue: QueueEntry[] = [];

  let seedPage: CrawlSeedCapture | null = null;
  let playwrightPagesUsed = 0;
  let pagesCrawled = 0;
  let pagesFailed = 0;
  let sitemapUrlsChecked = 0;
  let activeWorkers = 0;
  let cancelled = false;
  let currentStep: string | null = 'Crawling pages';
  let currentUrl: string | null = null;

  const waiters: Array<() => void> = [];
  const wakeWaiters = () => {
    while (waiters.length > 0) {
      const resolve = waiters.shift();
      resolve?.();
    }
  };
  const waitForWork = (): Promise<void> =>
    new Promise((resolve) => {
      waiters.push(resolve);
    });

  const checkCancelled = async (): Promise<boolean> => {
    if (cancelled) return true;
    if (!options.isCancelRequested) return false;
    try {
      const requested = await options.isCancelRequested();
      if (requested) {
        cancelled = true;
        limitsHit.add('cancelled');
        wakeWaiters();
        return true;
      }
    } catch {
      // Do not fail a crawl solely because a cancel probe errored transiently.
    }
    return false;
  };

  const addSource = (key: string, source: CrawlDiscoverySource) => {
    let set = discoverySources.get(key);
    if (!set) {
      set = new Set();
      discoverySources.set(key, set);
    }
    set.add(source);
  };

  const addInboundLink = (targetKey: string, fromUrl: string) => {
    let set = inboundLinks.get(targetKey);
    if (!set) {
      set = new Set();
      inboundLinks.set(targetKey, set);
    }
    if (set.size < MAX_INBOUND_LINKS_PER_PAGE) {
      set.add(fromUrl);
    }
  };

  const enqueue = (entry: QueueEntry): void => {
    addSource(entry.normalizedUrl, entry.source);
    if (enqueuedOrVisited.has(entry.normalizedUrl)) return;
    if (!allowMultipleHosts && !isSameCrawlHost(entry.fetchUrl, allowedHostname)) return;
    if (!isLikelyHtmlUrl(entry.fetchUrl)) return;

    enqueuedOrVisited.add(entry.normalizedUrl);
    queue.push(entry);
    wakeWaiters();
  };

  if (options.seedUrls && options.seedUrls.length > 0) {
    for (const raw of options.seedUrls) {
      const fetchUrl = prepareFetchUrl(raw);
      const dedupeKey = fetchUrl ? normalizeCrawlUrl(fetchUrl) : null;
      if (!fetchUrl || !dedupeKey) continue;
      enqueue({
        fetchUrl,
        normalizedUrl: dedupeKey,
        depth: 0,
        source: options.followLinks === false ? 'user_list' : 'seed',
      });
    }
  } else {
    enqueue({
      fetchUrl: seedFetchUrl,
      normalizedUrl: seedNormalized,
      depth: 0,
      source: 'seed',
    });
  }

  for (const sm of options.sitemapUrls) {
    if (!allowMultipleHosts && !isSameCrawlHost(sm.url, allowedHostname)) continue;
    sitemapKeys.add(sm.normalizedUrl);
    addSource(sm.normalizedUrl, 'sitemap');
    if (isLikelyHtmlUrl(sm.url)) {
      enqueue({
        fetchUrl: sm.url,
        normalizedUrl: sm.normalizedUrl,
        depth: null,
        source: 'sitemap',
      });
    }
  }

  const makeProgress = (completedAt: Date | null = null): CrawlProgressSnapshot => ({
    currentStep,
    currentUrl,
    pagesDiscovered: enqueuedOrVisited.size,
    pagesCrawled,
    pagesFailed,
    pagesQueued: queue.length,
    sitemapUrlsFound: sitemapKeys.size,
    sitemapUrlsChecked,
    limitsHit: [...limitsHit],
    startedAt,
    completedAt,
  });

  const emitProgress = async () => {
    if (options.onProgress) {
      await options.onProgress(makeProgress());
    }
  };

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

  const processEntry = async (entry: QueueEntry, isSeed: boolean): Promise<void> => {
    const entryStartedAt = Date.now();
    const inSitemap = sitemapKeys.has(entry.normalizedUrl);
    currentStep = isSeed && followLinks ? 'Crawling start page' : 'Crawling pages';
    currentUrl = entry.fetchUrl;

    const robotsForHost = await resolveRobots(entry.fetchUrl);
    if (robotsForHost && !robotsForHost.isAllowed(entry.fetchUrl)) {
      limitsHit.add('robots_disallowed');
      if (inSitemap) sitemapUrlsChecked += 1;
      pagesCrawled += 1;
      const record: CrawledPageRecord = {
        url: entry.fetchUrl,
        normalizedUrl: entry.normalizedUrl,
        finalUrl: null,
        depth: entry.depth,
        discoveredFrom: [...(discoverySources.get(entry.normalizedUrl) ?? [entry.source])],
        inboundLinks: [...(inboundLinks.get(entry.normalizedUrl) ?? [])],
        status: 'robots_blocked',
        httpStatus: null,
        redirectChain: [],
        inSitemap,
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
      results.set(entry.normalizedUrl, record);
      options.onPageTiming?.({
        url: entry.fetchUrl,
        renderMode: null,
        status: 'robots_blocked',
        httpStatus: null,
        limiterWaitMs: 0,
        fetchMs: 0,
        retries: 0,
        backoffWaitMs: 0,
        totalMs: Date.now() - entryStartedAt,
      });
      await options.onPageCaptured?.({ record, html: null, headers: {}, robots: robotsForHost });
      await options.onPageCrawled?.(record);
      return;
    }

    let limiterWaitMs = 0;
    let fetchMs = 0;
    let retries = 0;
    let backoffWaitMs = 0;
    let renderModeUsed: 'static' | 'playwright' | null = null;

    try {
      const fetchOutcome = await fetchWithBackoff(entry.fetchUrl, robotsForHost);
      const res = fetchOutcome.res;
      limiterWaitMs = fetchOutcome.limiterWaitMs;
      fetchMs = fetchOutcome.fetchMs;
      retries = fetchOutcome.retries;
      backoffWaitMs = fetchOutcome.backoffWaitMs;
      pagesCrawled += 1;
      if (inSitemap) sitemapUrlsChecked += 1;

      if (isSeed && !allowMultipleHosts) {
        allowedHostname = new URL(res.url).hostname.toLowerCase();
      }

      const contentType = (res.headers['content-type'] ?? '').toLowerCase();
      const isHtml =
        contentType.includes('text/html') ||
        contentType.includes('application/xhtml+xml') ||
        /<html/i.test(res.text);

      let html = res.text;
      let finalUrl = res.url;
      let httpStatus = res.status;
      let headers = res.headers;
      let htmlSizeBytes = res.body.byteLength;
      let responseTimeMs = res.responseTimeMs;
      let renderMode: 'static' | 'playwright' = 'static';
      let jsRenderSkipped = false;
      let playwrightNote: string | null = null;

      if (isHtml && res.status >= 200 && res.status < 300 && looksJsRendered(res.text)) {
        const pwBudgetExhausted =
          limits.maxPlaywrightPages !== null && playwrightPagesUsed >= limits.maxPlaywrightPages;
        if (!limits.playwrightEnabled || pwBudgetExhausted) {
          // Do NOT run HTML content checks against an empty JS-shell.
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

      if (isSeed) {
        seedPage = {
          url: entry.fetchUrl,
          finalUrl,
          status: httpStatus,
          headers,
          html,
          htmlSizeBytes,
          redirectChain: res.redirectChain,
          responseTimeMs,
          renderMode,
          jsRenderSkipped,
          playwrightNote,
        };
      }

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

      if (isHtml && httpStatus >= 200 && httpStatus < 400 && !jsRenderSkipped) {
        const $ = cheerio.load(html);
        signals = extractPageSignals($, finalUrl, headers);

        if (followLinks) {
          const nextDepth = entry.depth !== null ? entry.depth + 1 : 1;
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
            if (!targetKey) return;

            addInboundLink(targetKey, finalUrl);

            if (enqueuedOrVisited.has(targetKey)) {
              addSource(targetKey, 'internal_link');
              return;
            }

            if (limits.maxDepth !== null && nextDepth > limits.maxDepth) {
              limitsHit.add('max_depth');
              return;
            }

            enqueue({
              fetchUrl: discoveredFetchUrl,
              normalizedUrl: targetKey,
              depth: nextDepth,
              source: 'internal_link',
            });
          });
        }
      }

      const record: CrawledPageRecord = {
        url: entry.fetchUrl,
        normalizedUrl: entry.normalizedUrl,
        finalUrl,
        depth: entry.depth,
        discoveredFrom: [...(discoverySources.get(entry.normalizedUrl) ?? [entry.source])],
        inboundLinks: [...(inboundLinks.get(entry.normalizedUrl) ?? [])],
        status: pageStatus,
        httpStatus,
        redirectChain: res.redirectChain,
        inSitemap,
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

      results.set(entry.normalizedUrl, record);
      options.onPageTiming?.({
        url: entry.fetchUrl,
        renderMode: renderModeUsed,
        status: pageStatus,
        httpStatus,
        limiterWaitMs,
        fetchMs,
        retries,
        backoffWaitMs,
        totalMs: Date.now() - entryStartedAt,
      });
      await options.onPageCaptured?.({
        record,
        html: isHtml && httpStatus >= 200 && httpStatus < 400 ? html : null,
        headers,
        robots: robotsForHost,
      });
      await options.onPageCrawled?.(record);
    } catch (error) {
      if (cancelled) {
        return;
      }

      pagesCrawled += 1;
      if (inSitemap) sitemapUrlsChecked += 1;
      const unverifiable = isUnverifiableFetchError(error);
      if (unverifiable) {
        limitsHit.add('unverifiable_pages');
      } else {
        pagesFailed += 1;
        limitsHit.add('page_errors');
      }

      const message = error instanceof Error ? error.message : 'Failed to crawl page';
      const record: CrawledPageRecord = {
        url: entry.fetchUrl,
        normalizedUrl: entry.normalizedUrl,
        finalUrl: null,
        depth: entry.depth,
        discoveredFrom: [...(discoverySources.get(entry.normalizedUrl) ?? [entry.source])],
        inboundLinks: [...(inboundLinks.get(entry.normalizedUrl) ?? [])],
        status: unverifiable ? 'unverifiable' : 'failed',
        httpStatus: null,
        redirectChain: [],
        inSitemap,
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

      results.set(entry.normalizedUrl, record);
      options.onPageTiming?.({
        url: entry.fetchUrl,
        renderMode: renderModeUsed,
        status: record.status,
        httpStatus: null,
        limiterWaitMs,
        fetchMs,
        retries,
        backoffWaitMs,
        totalMs: Date.now() - entryStartedAt,
      });
      await options.onPageCaptured?.({ record, html: null, headers: {}, robots: robotsForHost });
      await options.onPageCrawled?.(record);
    }
  };

  // Crawl seed page first in site-crawl mode so initial redirects set the canonical host.
  if (followLinks) {
    const seedEntry = queue.shift();
    if (seedEntry && !(await checkCancelled())) {
      await processEntry(seedEntry, true);
      await emitProgress();
    }
  }

  let scheduledCount = pagesCrawled;
  const runWorker = async (): Promise<void> => {
    while (true) {
      if (await checkCancelled()) {
        wakeWaiters();
        return;
      }

      if (deadlineMs !== null && Date.now() >= deadlineMs) {
        if (queue.length > 0) limitsHit.add('max_duration');
        wakeWaiters();
        return;
      }

      if (limits.maxPages !== null && scheduledCount >= limits.maxPages) {
        if (queue.length > 0) limitsHit.add('max_pages');
        wakeWaiters();
        return;
      }

      const next = queue.shift();
      if (!next) {
        if (activeWorkers === 0) {
          wakeWaiters();
          return;
        }
        await waitForWork();
        continue;
      }

      scheduledCount += 1;
      activeWorkers += 1;
      try {
        await processEntry(next, !followLinks && scheduledCount === 1);
        await emitProgress();
      } finally {
        activeWorkers -= 1;
        wakeWaiters();
      }
    }
  };

  const workerCount = Math.max(1, limits.concurrency);
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));

  if (!cancelled && queue.length > 0) {
    if (deadlineMs !== null && Date.now() >= deadlineMs) limitsHit.add('max_duration');
    else if (limits.maxPages !== null && scheduledCount >= limits.maxPages) limitsHit.add('max_pages');
  }

  const pages = [...results.values()].map((page) => ({
    ...page,
    inboundLinks: [...(inboundLinks.get(page.normalizedUrl) ?? [])],
    discoveredFrom: [...(discoverySources.get(page.normalizedUrl) ?? page.discoveredFrom)],
  }));

  currentStep = cancelled ? 'Cancelled (partial results saved)' : 'Crawl finished';
  currentUrl = null;
  const finalProgress = makeProgress(new Date());
  if (options.onProgress) {
    await options.onProgress(finalProgress);
  }

  return {
    allowedHostname,
    seedPage,
    pages,
    sitemapUrlsFound: sitemapKeys.size,
    sitemapUrlsChecked,
    limitsHit: [...limitsHit],
    progress: finalProgress,
    playwrightPagesUsed,
    cancelled,
  };
}
