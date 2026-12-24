import { describe, expect, it } from 'vitest';
import { runAllSiteChecks } from '@/lib/checks/site';
import { createInMemoryHostLimiter } from '@/lib/crawler/hostLimiter';
import { computeScaledCrawlLimits } from '@/lib/crawler/scaling';
import type { CrawledPageRecord } from '@/lib/crawler/siteCrawler';
import { UrlTrapDetector } from '@/lib/crawler/urlTrap';
import { getEnv } from '@/lib/env';
import { collectSitemapUrls } from '@/lib/fetcher/sitemap';
import type { CrawlDiscoverySource, CrawlPageStatus } from '@/lib/models/CrawlPage';
import { calculateSiteHealthScore } from '@/lib/scoring/siteHealthScore';
import type { SafeFetchResult } from '@/lib/security/safeFetch';
import {
  computeEtaSeconds,
  runBatchedCrawl,
  type BatchedPageStore,
  type CrawlQueueSeedInput,
  type CrawlQueueStore,
  type QueuedCrawlItem,
} from '@/worker/crawlBatchRunner';

interface MemoryQueueEntry extends QueuedCrawlItem {
  state: 'pending' | 'processing' | 'done';
  lockedAt: Date | null;
}

function createInMemoryCrawlQueueStore(): {
  store: CrawlQueueStore;
  entries: Map<string, MemoryQueueEntry>;
} {
  const entries = new Map<string, MemoryQueueEntry>();
  const keyOf = (scanId: string, attemptId: string, norm: string) =>
    `${scanId}|${attemptId}|${norm}`;

  const store: CrawlQueueStore = {
    async enqueueMany(scanId, attemptId, items) {
      let inserted = 0;
      for (const item of items) {
        const k = keyOf(scanId, attemptId, item.normalizedUrl);
        const existing = entries.get(k);
        if (!existing) {
          entries.set(k, {
            url: item.url,
            normalizedUrl: item.normalizedUrl,
            depth: item.depth,
            discoveredFrom: [item.source],
            inboundLinks: [],
            inSitemap: item.inSitemap,
            attempts: 0,
            state: 'pending',
            lockedAt: null,
          });
          inserted += 1;
        } else {
          if (!existing.discoveredFrom.includes(item.source)) {
            existing.discoveredFrom.push(item.source);
          }
          if (item.inSitemap) existing.inSitemap = true;
        }
      }
      return inserted;
    },

    async recordInboundLinks(scanId, attemptId, fromUrl, targetNormalizedUrls) {
      for (const norm of targetNormalizedUrls) {
        const entry = entries.get(keyOf(scanId, attemptId, norm));
        if (entry && entry.inboundLinks.length < 50 && !entry.inboundLinks.includes(fromUrl)) {
          entry.inboundLinks.push(fromUrl);
        }
      }
    },

    async resetStaleProcessing(scanId, attemptId, staleBefore) {
      let reset = 0;
      const prefix = `${scanId}|${attemptId}|`;
      for (const [k, entry] of entries.entries()) {
        if (!k.startsWith(prefix)) continue;
        if (entry.state === 'processing' && (!entry.lockedAt || entry.lockedAt <= staleBefore)) {
          entry.state = 'pending';
          entry.lockedAt = null;
          reset += 1;
        }
      }
      return reset;
    },

    async claimBatch(scanId, attemptId, batchSize) {
      const prefix = `${scanId}|${attemptId}|`;
      const pending = [...entries.entries()]
        .filter(([k, e]) => k.startsWith(prefix) && e.state === 'pending')
        .sort((a, b) => (a[1].depth ?? 9999) - (b[1].depth ?? 9999))
        .slice(0, batchSize);
      const now = new Date();
      return pending.map(([, e]) => {
        e.state = 'processing';
        e.lockedAt = now;
        e.attempts += 1;
        return {
          url: e.url,
          normalizedUrl: e.normalizedUrl,
          depth: e.depth,
          discoveredFrom: [...e.discoveredFrom],
          inboundLinks: [...e.inboundLinks],
          inSitemap: e.inSitemap,
          attempts: e.attempts,
        };
      });
    },

    async markDone(scanId, attemptId, normalizedUrls) {
      for (const norm of normalizedUrls) {
        const entry = entries.get(keyOf(scanId, attemptId, norm));
        if (entry) {
          entry.state = 'done';
          entry.lockedAt = null;
        }
      }
    },

    async getCounts(scanId, attemptId) {
      const prefix = `${scanId}|${attemptId}|`;
      let pending = 0;
      let processing = 0;
      let done = 0;
      let sitemapFound = 0;
      let sitemapChecked = 0;
      for (const [k, e] of entries.entries()) {
        if (!k.startsWith(prefix)) continue;
        if (e.state === 'pending') pending += 1;
        else if (e.state === 'processing') processing += 1;
        else if (e.state === 'done') done += 1;
        if (e.inSitemap) {
          sitemapFound += 1;
          if (e.state === 'done') sitemapChecked += 1;
        }
      }
      return { total: pending + processing + done, pending, processing, done, sitemapFound, sitemapChecked };
    },

    async getInboundLinksMap(scanId, attemptId) {
      const prefix = `${scanId}|${attemptId}|`;
      const map = new Map<string, string[]>();
      for (const [k, e] of entries.entries()) {
        if (!k.startsWith(prefix) || e.inboundLinks.length === 0) continue;
        map.set(e.normalizedUrl, [...e.inboundLinks]);
      }
      return map;
    },

    async getDiscoverySourcesMap(scanId, attemptId) {
      const prefix = `${scanId}|${attemptId}|`;
      const map = new Map<string, CrawlDiscoverySource[]>();
      for (const [k, e] of entries.entries()) {
        if (!k.startsWith(prefix)) continue;
        map.set(e.normalizedUrl, [...e.discoveredFrom]);
      }
      return map;
    },

    async clearAttempt(scanId, attemptId) {
      const prefix = `${scanId}|${attemptId}|`;
      for (const k of [...entries.keys()]) {
        if (k.startsWith(prefix)) entries.delete(k);
      }
    },
  };

  return { store, entries };
}

function createInMemoryPageStore(): {
  store: BatchedPageStore;
  pages: Map<string, CrawledPageRecord>;
  maxBatchWritten: () => number;
} {
  const pages = new Map<string, CrawledPageRecord>();
  let maxBatch = 0;

  return {
    pages,
    maxBatchWritten: () => maxBatch,
    store: {
      async upsertPages(_scanId, _attemptId, batch) {
        if (batch.length > maxBatch) maxBatch = batch.length;
        for (const p of batch) {
          pages.set(p.normalizedUrl, p);
        }
      },
      async loadStatusIndex() {
        const map = new Map<
          string,
          { status: CrawlPageStatus; httpStatus: number | null; error: string | null }
        >();
        for (const [k, p] of pages.entries()) {
          map.set(k, { status: p.status, httpStatus: p.httpStatus, error: p.error });
        }
        return map;
      },
    },
  };
}

function htmlRes(url: string, bodyText: string, status = 200, contentType = 'text/html; charset=utf-8'): SafeFetchResult {
  return {
    url,
    status,
    headers: { 'content-type': contentType },
    body: Buffer.from(bodyText, 'utf8'),
    text: bodyText,
    redirectChain: [],
    responseTimeMs: 2,
    pinnedIp: '93.184.216.34',
  };
}

function makeSimpleHtml(title: string, extraBody = ''): string {
  return `<!doctype html><html><head><title>${title}</title><meta name="description" content="Description for ${title}"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><h1>${title}</h1><p>Content</p>${extraBody}</body></html>`;
}

describe('unlimited site scans, persistent batch queue, resume, traps, and scoring', () => {
  it('treats unset or 0 CRAWL_MAX_PAGES_LIMIT as unlimited with no hidden secondary caps', () => {
    const parsedUnset = getEnv({ NODE_ENV: 'test' });
    expect(parsedUnset.CRAWL_MAX_PAGES_LIMIT).toBe(0);
    const limitsUnset = computeScaledCrawlLimits(null, parsedUnset);
    expect(limitsUnset.pageLimit).toBeNull();
    expect(limitsUnset.maxDurationMs).toBeNull();
    expect(limitsUnset.maxDepth).toBeNull();
    expect(limitsUnset.maxSitemapFiles).toBeNull();
    expect(limitsUnset.maxSitemapDepth).toBeNull();
    expect(limitsUnset.maxSitemapUrls).toBeNull();
    expect(limitsUnset.maxPlaywrightPages).toBeNull();
    expect(limitsUnset.maxExternalLinks).toBeNull();

    const parsedZero = getEnv({ NODE_ENV: 'test', CRAWL_MAX_PAGES_LIMIT: '0' });
    expect(computeScaledCrawlLimits(0, parsedZero).pageLimit).toBeNull();
  });

  it('checks all 101 URLs in a 101-URL sitemap with zero max_pages limit hit', async () => {
    const origin = 'https://onezeroone.example.com';
    const locs = Array.from({ length: 101 }, (_, i) => `<url><loc>${origin}/item-${i + 1}</loc></url>`).join('');
    const xml = `<?xml version="1.0" encoding="UTF-8"?><urlset>${locs}</urlset>`;

    const q = createInMemoryCrawlQueueStore();
    const p = createInMemoryPageStore();
    const sitemapRes = await collectSitemapUrls({
      targetUrl: `${origin}/`,
      allowedHostname: 'onezeroone.example.com',
      robotsSitemapUrls: [`${origin}/sitemap.xml`],
      robots: null,
      batchSize: 50,
      fetchFn: async (url) => htmlRes(url, xml, 200, 'application/xml'),
      onUrlBatch: async (batch) => {
        await q.store.enqueueMany(
          'scan-101',
          'attempt-101',
          batch.map((b) => ({
            url: b.url,
            normalizedUrl: b.normalizedUrl,
            depth: null,
            source: 'sitemap',
            inSitemap: true,
          }))
        );
      },
    });

    expect(sitemapRes.totalUrlsFound).toBe(101);
    expect(sitemapRes.limitsHit).toEqual([]);

    const crawlResult = await runBatchedCrawl({
      scanId: 'scan-101',
      attemptId: 'attempt-101',
      allowedHostname: 'onezeroone.example.com',
      followLinks: false,
      allowMultipleHosts: false,
      startedAt: new Date(),
      queueStore: q.store,
      pageStore: p.store,
      hostLimiter: createInMemoryHostLimiter(),
      robotsResolver: async () => null,
      sitemapResolver: async () => sitemapRes.sitemapInfo,
      limits: {
        maxPages: null,
        maxDepth: null,
        maxDurationMs: null,
        batchSize: 20,
        concurrency: 4,
        hostDelayMs: 0,
        maxRetries: 0,
        maxPlaywrightPages: null,
        playwrightEnabled: false,
        maxExternalLinks: null,
        fetchTimeoutMs: 5000,
        fetchMaxBytes: 1024 * 1024,
        maxRedirects: 2,
        playwrightTimeoutMs: 5000,
        userAgent: 'SEODoctorBot/1.0',
        llmMaxInputChars: 1000,
      },
      fetchFn: async (url) => htmlRes(url, makeSimpleHtml(`Item ${url.split('/').pop()}`)),
    });

    expect(crawlResult.progress.pagesCrawled).toBe(101);
    expect(crawlResult.progress.sitemapUrlsFound).toBe(101);
    expect(crawlResult.progress.sitemapUrlsChecked).toBe(101);
    expect(crawlResult.limitsHit).not.toContain('max_pages');
    expect(p.pages.size).toBe(101);
    const scored = [...p.pages.values()].filter((pg) => pg.pageScore !== null).length;
    expect(scored).toBe(101);
  });

  it('streams & processes a 1,000-URL fixture sitemap index in batches with every healthy page scored', async () => {
    const origin = 'https://thousand.example.com';
    const childCount = 10;
    const urlsPerChild = 100; // 10 × 100 = 1,000 unique URLs

    const indexXml = `<?xml version="1.0" encoding="UTF-8"?><sitemapindex>${Array.from(
      { length: childCount },
      (_, i) => `<sitemap><loc>${origin}/sitemap-${i}.xml</loc></sitemap>`
    ).join('')}</sitemapindex>`;

    const childXmls = new Map<string, string>();
    for (let i = 0; i < childCount; i += 1) {
      const locs = Array.from({ length: urlsPerChild }, (_, j) => {
        const id = i * urlsPerChild + j + 1;
        return `<url><loc>${origin}/blog/post-${id}</loc></url>`;
      }).join('');
      childXmls.set(`${origin}/sitemap-${i}.xml`, `<?xml version="1.0" encoding="UTF-8"?><urlset>${locs}</urlset>`);
    }

    const q = createInMemoryCrawlQueueStore();
    const p = createInMemoryPageStore();
    const scanId = 'scan-1000';
    const attemptId = 'attempt-1';
    const flushedBatches: number[] = [];

    const sitemapRes = await collectSitemapUrls({
      targetUrl: `${origin}/`,
      allowedHostname: 'thousand.example.com',
      robotsSitemapUrls: [`${origin}/sitemap_index.xml`],
      robots: null,
      maxFiles: null,
      maxDepth: null,
      maxUrls: null,
      batchSize: 100,
      fetchFn: async (url) => {
        if (url === `${origin}/sitemap_index.xml`) {
          return htmlRes(url, indexXml, 200, 'application/xml');
        }
        const child = childXmls.get(url);
        if (child) return htmlRes(url, child, 200, 'application/xml');
        return htmlRes(url, '', 404, 'application/xml');
      },
      onUrlBatch: async (batch) => {
        flushedBatches.push(batch.length);
        const seedItems: CrawlQueueSeedInput[] = batch.map((b) => ({
          url: b.url,
          normalizedUrl: b.normalizedUrl,
          depth: null,
          source: 'sitemap',
          inSitemap: true,
        }));
        await q.store.enqueueMany(scanId, attemptId, seedItems);
      },
    });

    // Streaming kept returned `urls` empty and collected all 1,000 unique URLs across all 10 child sitemaps!
    expect(sitemapRes.urls).toHaveLength(0);
    expect(sitemapRes.totalUrlsFound).toBe(1000);
    expect(sitemapRes.filesFetched).toBe(11);
    expect(sitemapRes.limitsHit).toEqual([]);
    expect(flushedBatches.reduce((sum, n) => sum + n, 0)).toBe(1000);

    const crawlResult = await runBatchedCrawl({
      scanId,
      attemptId,
      allowedHostname: 'thousand.example.com',
      followLinks: false,
      allowMultipleHosts: false,
      startedAt: new Date(),
      queueStore: q.store,
      pageStore: p.store,
      hostLimiter: createInMemoryHostLimiter(),
      robotsResolver: async () => null,
      sitemapResolver: async () => sitemapRes.sitemapInfo,
      limits: {
        maxPages: null,
        maxDepth: null,
        maxDurationMs: null,
        batchSize: 50,
        concurrency: 5,
        hostDelayMs: 0,
        maxRetries: 0,
        maxPlaywrightPages: null,
        playwrightEnabled: false,
        maxExternalLinks: null,
        fetchTimeoutMs: 5000,
        fetchMaxBytes: 1024 * 1024,
        maxRedirects: 2,
        playwrightTimeoutMs: 5000,
        userAgent: 'SEODoctorBot/1.0',
        llmMaxInputChars: 1000,
      },
      fetchFn: async (url) => {
        const slug = url.split('/').pop() ?? 'page';
        return htmlRes(url, makeSimpleHtml(`Article ${slug}`));
      },
    });

    expect(crawlResult.progress.pagesCrawled).toBe(1000);
    expect(crawlResult.progress.sitemapUrlsFound).toBe(1000);
    expect(crawlResult.progress.sitemapUrlsChecked).toBe(1000);
    expect(crawlResult.batchesProcessed).toBe(20); // 1000 / 50
    expect(crawlResult.urlTrapsStopped).toBe(0);
    expect(p.maxBatchWritten()).toBe(50);
    expect(p.pages.size).toBe(1000);

    const allPages = [...p.pages.values()];
    const scoredCount = allPages.filter((pg) => pg.pageScore !== null && (pg.checks?.length ?? 0) === 15).length;
    expect(scoredCount).toBe(1000);

    const { siteChecks, crawlSummary } = runAllSiteChecks({
      pages: allPages,
      pagesDiscovered: 1000,
      sitemapUrlsFound: 1000,
      sitemapUrlsChecked: 1000,
      limitsHit: crawlResult.limitsHit,
    });
    const health = calculateSiteHealthScore({
      pageScores: allPages.map((pg) => pg.pageScore ?? null),
      siteChecks,
      isPartial: crawlSummary.isPartial,
    });
    expect(health.breakdown.pagesScored).toBe(1000);
    expect(health.siteHealthScore).not.toBeNull();
  }, 30_000);

  it('resumes seamlessly after a worker restart without re-crawling completed batches', async () => {
    const q = createInMemoryCrawlQueueStore();
    const p = createInMemoryPageStore();
    const scanId = 'scan-resume';
    const attemptId = 'attempt-resume';
    const origin = 'https://resume.example.com';

    await q.store.enqueueMany(
      scanId,
      attemptId,
      Array.from({ length: 6 }, (_, i) => ({
        url: `${origin}/p${i + 1}`,
        normalizedUrl: `${origin}/p${i + 1}`,
        depth: 0,
        source: 'sitemap' as const,
        inSitemap: true,
      }))
    );

    const fetchedUrls: string[] = [];
    const baseOptions = {
      scanId,
      attemptId,
      allowedHostname: 'resume.example.com',
      followLinks: false,
      allowMultipleHosts: false,
      startedAt: new Date(),
      queueStore: q.store,
      pageStore: p.store,
      hostLimiter: createInMemoryHostLimiter(),
      robotsResolver: async () => null,
      sitemapResolver: async () => null,
      limits: {
        maxPages: null,
        maxDepth: null,
        maxDurationMs: null,
        batchSize: 2,
        concurrency: 1,
        hostDelayMs: 0,
        maxRetries: 0,
        maxPlaywrightPages: null,
        playwrightEnabled: false,
        maxExternalLinks: null,
        fetchTimeoutMs: 5000,
        fetchMaxBytes: 1024 * 1024,
        maxRedirects: 2,
        playwrightTimeoutMs: 5000,
        userAgent: 'SEODoctorBot/1.0',
        llmMaxInputChars: 1000,
        staleLockMs: 0,
      },
      fetchFn: async (url: string) => {
        fetchedUrls.push(url);
        return htmlRes(url, makeSimpleHtml(`Page ${url.split('/').pop()}`));
      },
    };

    // Simulate worker #1 dying after processing batch 1 (2 of 6 pages).
    const firstRun = await runBatchedCrawl({ ...baseOptions, maxBatches: 1 });
    expect(firstRun.stoppedEarly).toBe(true);
    expect(firstRun.progress.pagesCrawled).toBe(2);
    expect(firstRun.progress.pagesQueued).toBe(4);

    // Simulate one item stuck in 'processing' when worker #1 crashed.
    const stuckEntry = q.entries.get(`${scanId}|${attemptId}|${origin}/p3`);
    expect(stuckEntry).toBeDefined();
    stuckEntry!.state = 'processing';
    stuckEntry!.lockedAt = new Date(Date.now() - 300_000);

    // Worker #2 restarts and resumes the SAME attemptId.
    const secondRun = await runBatchedCrawl(baseOptions);
    expect(secondRun.stoppedEarly).toBe(false);
    expect(secondRun.progress.pagesCrawled).toBe(6);
    expect(p.pages.size).toBe(6);
    // Batch 1 (p1, p2) was NOT fetched twice!
    expect(fetchedUrls).toHaveLength(6);
    expect(new Set(fetchedUrls).size).toBe(6);
  });

  it('stops endless query, calendar, and repeating-path URL traps without flagging normal URLs', () => {
    const detector = new UrlTrapDetector({
      maxCalendarUrlsPerTemplate: 3,
      maxQueryUrlsPerTemplate: 4,
    });

    // Normal blog URLs never trigger traps
    for (let i = 0; i < 200; i += 1) {
      expect(detector.check(`https://example.com/blog/post-${i}`, 'internal_link').trapped).toBe(false);
    }

    // Repeating path segment trap
    expect(detector.check('https://example.com/a/b/a/b/a/b', 'internal_link').trapped).toBe(true);

    // Calendar date query loop trap
    for (let m = 1; m <= 3; m += 1) {
      expect(detector.check(`https://example.com/events?month=${m}`, 'internal_link').trapped).toBe(false);
    }
    expect(detector.check('https://example.com/events?month=4', 'internal_link').trapped).toBe(true);

    // Endless query loop trap
    for (let p = 1; p <= 4; p += 1) {
      expect(detector.check(`https://example.com/search?sort=asc&page=${p}`, 'internal_link').trapped).toBe(false);
    }
    expect(detector.check('https://example.com/search?sort=asc&page=5', 'internal_link').trapped).toBe(true);

    expect(detector.getCount()).toBe(3);
    expect(detector.getSampleReasons().length).toBeGreaterThanOrEqual(3);
  });

  it('scores all 50 healthy pages (regression for "50 healthy, 0 pages scored") and computes ETA', async () => {
    const q = createInMemoryCrawlQueueStore();
    const p = createInMemoryPageStore();
    const origin = 'https://fifty.example.com';

    await q.store.enqueueMany(
      'scan-50',
      'attempt-50',
      Array.from({ length: 50 }, (_, i) => ({
        url: `${origin}/page-${i + 1}`,
        normalizedUrl: `${origin}/page-${i + 1}`,
        depth: 0,
        source: 'sitemap' as const,
        inSitemap: true,
      }))
    );

    const crawlResult = await runBatchedCrawl({
      scanId: 'scan-50',
      attemptId: 'attempt-50',
      allowedHostname: 'fifty.example.com',
      followLinks: false,
      allowMultipleHosts: false,
      startedAt: new Date(),
      queueStore: q.store,
      pageStore: p.store,
      hostLimiter: createInMemoryHostLimiter(),
      robotsResolver: async () => null,
      sitemapResolver: async () => null,
      limits: {
        maxPages: null,
        maxDepth: null,
        maxDurationMs: null,
        batchSize: 10,
        concurrency: 2,
        hostDelayMs: 0,
        maxRetries: 0,
        maxPlaywrightPages: null,
        playwrightEnabled: false,
        maxExternalLinks: null,
        fetchTimeoutMs: 5000,
        fetchMaxBytes: 1024 * 1024,
        maxRedirects: 2,
        playwrightTimeoutMs: 5000,
        userAgent: 'SEODoctorBot/1.0',
        llmMaxInputChars: 1000,
      },
      fetchFn: async (url) => htmlRes(url, makeSimpleHtml(`Title ${url.split('/').pop()}`)),
    });

    const pages = [...p.pages.values()];
    const { siteChecks, crawlSummary } = runAllSiteChecks({
      pages,
      pagesDiscovered: 50,
      sitemapUrlsFound: 50,
      sitemapUrlsChecked: 50,
      limitsHit: crawlResult.limitsHit,
    });
    const health = calculateSiteHealthScore({
      pageScores: pages.map((pg) => pg.pageScore ?? null),
      siteChecks,
      isPartial: crawlSummary.isPartial,
    });

    expect(crawlSummary.healthyPages).toBe(50);
    expect(health.breakdown.pagesScored).toBe(50);
    expect(health.siteHealthScore).not.toBeNull();
    expect(computeEtaSeconds({ crawledInSession: 0, remainingCount: 10, elapsedMs: 1000 })).toBeNull();
    expect(computeEtaSeconds({ crawledInSession: 10, remainingCount: 90, elapsedMs: 10_000 })).toBe(90);
    expect(computeEtaSeconds({ crawledInSession: 10, remainingCount: 0, elapsedMs: 10_000 })).toBe(0);
  });

  it('falls back to following internal links when no sitemap exists', async () => {
    const q = createInMemoryCrawlQueueStore();
    const p = createInMemoryPageStore();
    const origin = 'https://nositemap.example.com';

    await q.store.enqueueMany('scan-ns', 'attempt-ns', [
      {
        url: `${origin}/`,
        normalizedUrl: `${origin}/`,
        depth: 0,
        source: 'seed',
        inSitemap: false,
      },
    ]);

    const pagesHtml: Record<string, string> = {
      [`${origin}/`]: makeSimpleHtml('Home', '<a href="/about">About</a><a href="/blog">Blog</a>'),
      [`${origin}/about`]: makeSimpleHtml('About', '<a href="/team">Team</a>'),
      [`${origin}/blog`]: makeSimpleHtml('Blog'),
      [`${origin}/team`]: makeSimpleHtml('Team'),
    };

    const result = await runBatchedCrawl({
      scanId: 'scan-ns',
      attemptId: 'attempt-ns',
      allowedHostname: 'nositemap.example.com',
      followLinks: true,
      allowMultipleHosts: false,
      startedAt: new Date(),
      queueStore: q.store,
      pageStore: p.store,
      hostLimiter: createInMemoryHostLimiter(),
      robotsResolver: async () => null,
      sitemapResolver: async () => null,
      limits: {
        maxPages: null,
        maxDepth: null,
        maxDurationMs: null,
        batchSize: 2,
        concurrency: 2,
        hostDelayMs: 0,
        maxRetries: 0,
        maxPlaywrightPages: null,
        playwrightEnabled: false,
        maxExternalLinks: null,
        fetchTimeoutMs: 5000,
        fetchMaxBytes: 1024 * 1024,
        maxRedirects: 2,
        playwrightTimeoutMs: 5000,
        userAgent: 'SEODoctorBot/1.0',
        llmMaxInputChars: 1000,
      },
      fetchFn: async (url) => htmlRes(url, pagesHtml[url] ?? makeSimpleHtml('404'), pagesHtml[url] ? 200 : 404),
    });

    expect(result.progress.pagesCrawled).toBe(4);
    expect([...p.pages.keys()].sort()).toEqual([
      `${origin}/`,
      `${origin}/about`,
      `${origin}/blog`,
      `${origin}/team`,
    ]);
    for (const pg of p.pages.values()) {
      expect(pg.pageScore).not.toBeNull();
    }
  });
});
