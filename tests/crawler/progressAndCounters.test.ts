import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runAllSiteChecks } from '@/lib/checks/site';
import { createInMemoryHostLimiter } from '@/lib/crawler/hostLimiter';
import { computeCrawlProgressPercent } from '@/lib/crawler/progress';
import type { CrawledPageRecord } from '@/lib/crawler/siteCrawler';
import { collectSitemapUrls } from '@/lib/fetcher/sitemap';
import type { RobotsInfo } from '@/lib/fetcher/robots';
import { CrawlPageModel } from '@/lib/models/CrawlPage';
import { CrawlQueueItemModel } from '@/lib/models/CrawlQueueItem';
import type { CrawlProgressDoc } from '@/lib/models/Scan';
import type { SafeFetchResult } from '@/lib/security/safeFetch';
import {
  createMongoCrawlQueueStore,
  createMongoPageStore,
  runBatchedCrawl,
} from '@/worker/crawlBatchRunner';

function makeResponse(url: string, status: number, body: string, contentType = 'text/html'): SafeFetchResult {
  const buf = Buffer.from(body, 'utf8');
  return {
    url,
    status,
    headers: { 'content-type': contentType },
    body: buf,
    text: body,
    redirectChain: [],
    responseTimeMs: 12,
    pinnedIp: '93.184.216.34',
  };
}

function makeRobots(sitemapUrls: string[] = []): RobotsInfo {
  return {
    checked: true,
    found: sitemapUrls.length > 0,
    url: 'https://fixture.example/robots.txt',
    status: sitemapUrls.length > 0 ? 200 : 404,
    allowedForTarget: true,
    sitemapUrls,
    crawlDelayMs: null,
    rawText: null,
    error: null,
    isAllowed: () => true,
  };
}

describe('computeCrawlProgressPercent', () => {
  it('returns indeterminate when total is unknown or discovery has not finished', () => {
    expect(
      computeCrawlProgressPercent({
        pagesDiscovered: 0,
        pagesCrawled: 0,
        discoveryComplete: false,
        isActive: true,
        isCompleted: false,
      })
    ).toEqual({ percent: null, indeterminate: true });

    expect(
      computeCrawlProgressPercent({
        pagesDiscovered: 10,
        pagesCrawled: 0,
        discoveryComplete: false,
        isActive: true,
        isCompleted: false,
      })
    ).toEqual({ percent: null, indeterminate: true });
  });

  it('computes accurate percentage and stays monotonic when new pages expand denominator', () => {
    const first = computeCrawlProgressPercent({
      pagesDiscovered: 10,
      pagesCrawled: 5,
      discoveryComplete: false,
      isActive: true,
      isCompleted: false,
    });
    expect(first).toEqual({ percent: 50, indeterminate: false });

    // Denominator grew from 10 -> 100 while checked rose from 5 -> 25: must NOT jump backwards.
    const expanded = computeCrawlProgressPercent({
      pagesDiscovered: 100,
      pagesCrawled: 25,
      discoveryComplete: false,
      isActive: true,
      isCompleted: false,
      previousMaxPercent: first.percent ?? 0,
    });
    expect(expanded).toEqual({ percent: 50, indeterminate: false });

    // Once checked advances past previous ratio, progress advances normally.
    const advanced = computeCrawlProgressPercent({
      pagesDiscovered: 100,
      pagesCrawled: 75,
      discoveryComplete: true,
      isActive: true,
      isCompleted: false,
      previousMaxPercent: expanded.percent ?? 0,
    });
    expect(advanced).toEqual({ percent: 75, indeterminate: false });
  });

  it('caps at 99% while active and returns 100% only when completed', () => {
    expect(
      computeCrawlProgressPercent({
        pagesDiscovered: 101,
        pagesCrawled: 101,
        discoveryComplete: true,
        isActive: true,
        isCompleted: false,
      })
    ).toEqual({ percent: 99, indeterminate: false });

    expect(
      computeCrawlProgressPercent({
        pagesDiscovered: 101,
        pagesCrawled: 101,
        discoveryComplete: true,
        isActive: false,
        isCompleted: true,
      })
    ).toEqual({ percent: 100, indeterminate: false });
  });
});

describe('collectSitemapUrls discovery & error separation', () => {
  it('discovers sitemap index + child sitemaps and counts only valid 2xx files', async () => {
    const host = 'https://index.example';
    const childUrls = (n: number) =>
      Array.from({ length: 35 }, (_, i) => `<url><loc>${host}/c${n}-p${i + 1}</loc></url>`).join('');

    const pages: Record<string, SafeFetchResult> = {
      [`${host}/sitemap_index.xml`]: makeResponse(
        `${host}/sitemap_index.xml`,
        200,
        `<?xml version="1.0"?><sitemapindex>
          <sitemap><loc>${host}/sitemap-1.xml</loc></sitemap>
          <sitemap><loc>${host}/sitemap-2.xml</loc></sitemap>
          <sitemap><loc>${host}/sitemap-3.xml</loc></sitemap>
        </sitemapindex>`,
        'application/xml'
      ),
      [`${host}/sitemap-1.xml`]: makeResponse(
        `${host}/sitemap-1.xml`,
        200,
        `<urlset>${childUrls(1)}</urlset>`,
        'application/xml'
      ),
      [`${host}/sitemap-2.xml`]: makeResponse(
        `${host}/sitemap-2.xml`,
        200,
        `<urlset>${childUrls(2)}</urlset>`,
        'application/xml'
      ),
      [`${host}/sitemap-3.xml`]: makeResponse(
        `${host}/sitemap-3.xml`,
        200,
        `<urlset>${childUrls(3)}</urlset>`,
        'application/xml'
      ),
      [`${host}/sitemap.xml`]: makeResponse(`${host}/sitemap.xml`, 404, 'Not found'),
    };

    const res = await collectSitemapUrls({
      targetUrl: `${host}/`,
      allowedHostname: 'index.example',
      robotsSitemapUrls: [],
      robots: makeRobots([]),
      fetchFn: async (url) => pages[url] ?? makeResponse(url, 404, 'Missing'),
    });

    expect(res.sitemapInfo.found).toBe(true);
    expect(res.sitemapInfo.isIndex).toBe(true);
    expect(res.filesFetched).toBe(4); // 1 index + 3 child sitemaps (404 /sitemap.xml excluded!)
    expect(res.totalUrlsFound).toBe(105);
    expect(res.errors).toEqual([]);
  });

  it('reports sitemap discovery errors separately and detects missing sitemap cleanly', async () => {
    const host = 'https://nositemap.example';
    const res = await collectSitemapUrls({
      targetUrl: `${host}/`,
      allowedHostname: 'nositemap.example',
      robotsSitemapUrls: [`${host}/broken-map.xml`],
      robots: makeRobots([`${host}/broken-map.xml`]),
      fetchFn: async (url) => makeResponse(url, 404, 'Not found'),
    });

    expect(res.sitemapInfo.found).toBe(false);
    expect(res.filesFetched).toBe(0);
    expect(res.totalUrlsFound).toBe(0);
    expect(res.errors).toHaveLength(1);
    expect(res.errors[0]).toContain('404');
  });
});

describe('runAllSiteChecks counter reconciliation invariants', () => {
  it('separates 2xx, 3xx, 4xx, 5xx, non-5xx unverifiable, and robots_blocked with Pages Checked <= Pages Found', () => {
    const mk = (
      idx: number,
      status: CrawledPageRecord['status'],
      httpStatus: number | null,
      inSitemap = false
    ): CrawledPageRecord => ({
      url: `https://site.example/p${idx}`,
      normalizedUrl: `https://site.example/p${idx}`,
      finalUrl: status === 'robots_blocked' ? null : `https://site.example/p${idx}`,
      depth: 1,
      discoveredFrom: inSitemap ? ['sitemap'] : ['internal_link'],
      inboundLinks: [],
      status,
      httpStatus,
      redirectChain: [],
      inSitemap,
      jsRenderSkipped: false,
      title: `Page ${idx}`,
      metaDescription: `Desc ${idx}`,
      canonicalUrl: null,
      canonicalizedElsewhere: false,
      isNoindex: false,
      renderMode: 'static',
      responseTimeMs: 10,
      htmlSizeBytes: 500,
      error: null,
    });

    const pages: CrawledPageRecord[] = [
      mk(1, 'ok', 200, true),
      mk(2, 'ok', 200, true),
      mk(3, 'redirect', 301, true),
      mk(4, 'failed', 404, false),
      mk(5, 'unverifiable', 503, false),
      mk(6, 'unverifiable', 403, false),
      mk(7, 'robots_blocked', null, false),
    ];

    // Even if a legacy caller passed pagesDiscovered = 0, invariant holds.
    const { crawlSummary } = runAllSiteChecks({
      pages,
      pagesDiscovered: 0,
      sitemapUrlsFound: 3,
      sitemapUrlsChecked: 3,
      sitemapFilesFetched: 1,
      sitemapFound: true,
      sitemapErrors: [],
      limitsHit: [],
    });

    expect(crawlSummary.totalPages).toBe(7);
    expect(crawlSummary.pagesDiscovered).toBe(7);
    expect(crawlSummary.totalPages).toBeLessThanOrEqual(crawlSummary.pagesDiscovered);
    expect(crawlSummary.healthyPages).toBe(2);
    expect(crawlSummary.redirectPages).toBe(1);
    expect(crawlSummary.failedPages).toBe(1);
    expect(crawlSummary.serverErrorPages).toBe(1);
    expect(crawlSummary.unverifiablePages).toBe(2);
    const non5xxUnverifiable = crawlSummary.unverifiablePages - (crawlSummary.serverErrorPages ?? 0);
    expect(non5xxUnverifiable).toBe(1);
    expect(crawlSummary.robotsBlockedPages).toBe(1);
    expect(
      crawlSummary.healthyPages +
        crawlSummary.redirectPages +
        crawlSummary.failedPages +
        (crawlSummary.serverErrorPages ?? 0) +
        non5xxUnverifiable +
        crawlSummary.robotsBlockedPages
    ).toBe(crawlSummary.totalPages);
    expect(crawlSummary.sitemapFilesFetched).toBe(1);
    expect(crawlSummary.sitemapFound).toBe(true);
    expect(crawlSummary.sitemapUrlsChecked).toBe(3);
    expect(crawlSummary.sitemapUrlsFound).toBe(3);
  });
});

const liveMongoUri = process.env.MONGODB_URI;
const describeMongo = liveMongoUri ? describe : describe.skip;

describeMongo('Live MongoDB crawl queue aggregate counts & concurrent isolation', () => {
  const scanIdA = new mongoose.Types.ObjectId().toString();
  const scanIdB = new mongoose.Types.ObjectId().toString();
  const attemptA = 'attempt-a';
  const attemptB = 'attempt-b';

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(liveMongoUri!);
    }
  });

  afterAll(async () => {
    await Promise.all([
      CrawlQueueItemModel.deleteMany({ scanId: { $in: [scanIdA, scanIdB] } }),
      CrawlPageModel.deleteMany({ scanId: { $in: [scanIdA, scanIdB] } }),
    ]);
  });

  it('returns exact counts from MongoDB aggregate() when scanId is passed as string (fixes 0/0 & 101/0 bug)', async () => {
    const queueStore = createMongoCrawlQueueStore();
    const pageStore = createMongoPageStore();
    const host = 'https://mongo-fixture.example';

    // Seed 105 unique sitemap URLs (reproduces user's 101+ page scenario).
    const seeds = Array.from({ length: 105 }, (_, i) => ({
      url: `${host}/page-${i + 1}`,
      normalizedUrl: `${host}/page-${i + 1}`,
      depth: 0,
      source: 'sitemap' as const,
      inSitemap: true,
    }));

    const insertedA = await queueStore.enqueueMany(scanIdA, attemptA, seeds);
    expect(insertedA).toBe(105);

    // Concurrent job B with 10 URLs (no sitemap) to verify zero cross-contamination.
    const seedsB = Array.from({ length: 10 }, (_, i) => ({
      url: `${host}/job-b-${i + 1}`,
      normalizedUrl: `${host}/job-b-${i + 1}`,
      depth: i === 0 ? 0 : 1,
      source: 'seed' as const,
      inSitemap: false,
    }));
    await queueStore.enqueueMany(scanIdB, attemptB, seedsB);

    // Direct aggregate check (previously returned ALL ZEROS due to uncast string scanId!).
    const preCountsA = await queueStore.getCounts(scanIdA, attemptA);
    expect(preCountsA).toEqual({
      total: 105,
      pending: 105,
      processing: 0,
      done: 0,
      sitemapFound: 105,
      sitemapChecked: 0,
    });

    const preCountsB = await queueStore.getCounts(scanIdB, attemptB);
    expect(preCountsB).toEqual({
      total: 10,
      pending: 10,
      processing: 0,
      done: 0,
      sitemapFound: 0,
      sitemapChecked: 0,
    });

    const progressSnapshotsA: CrawlProgressDoc[] = [];
    const crawlResA = await runBatchedCrawl({
      scanId: scanIdA,
      attemptId: attemptA,
      allowedHostname: 'mongo-fixture.example',
      followLinks: false,
      allowMultipleHosts: false,
      startedAt: new Date(),
      sitemapMeta: { filesFetched: 4, found: true, errors: [] },
      queueStore,
      pageStore,
      hostLimiter: createInMemoryHostLimiter(),
      robotsResolver: async () => makeRobots([`${host}/sitemap_index.xml`]),
      sitemapResolver: async () => ({
        checked: true,
        found: true,
        url: `${host}/sitemap_index.xml`,
        source: 'robots_txt',
        status: 200,
        urlCount: 105,
        isIndex: true,
        validXml: true,
        error: null,
      }),
      limits: {
        maxPages: null,
        maxDepth: null,
        maxDurationMs: null,
        batchSize: 25,
        concurrency: 5,
        hostDelayMs: 0,
        maxRetries: 0,
        maxPlaywrightPages: null,
        playwrightEnabled: false,
        maxExternalLinks: null,
        fetchTimeoutMs: 5000,
        fetchMaxBytes: 512 * 1024,
        maxRedirects: 3,
        playwrightTimeoutMs: 5000,
        userAgent: 'SEODoctorTest/1.0',
        llmMaxInputChars: 1000,
      },
      fetchFn: async (url) =>
        makeResponse(url, 200, `<html><head><title>${url}</title></head><body><h1>OK</h1></body></html>`),
      onProgress: (p) => {
        progressSnapshotsA.push(p);
      },
    });

    // Live progress must have shown real >0% values and NEVER exceeded pagesDiscovered.
    const midSnapshots = progressSnapshotsA.filter((p) => p.completedAt === null && p.pagesCrawled > 0);
    expect(midSnapshots.length).toBeGreaterThan(0);
    for (const snap of progressSnapshotsA) {
      expect(snap.pagesDiscovered).toBe(105);
      expect(snap.pagesCrawled).toBeLessThanOrEqual(snap.pagesDiscovered);
      if (snap.completedAt === null && snap.progressPercent !== null) {
        expect(snap.progressPercent).toBeLessThanOrEqual(99);
      }
    }
    expect(midSnapshots.some((s) => (s.progressPercent ?? 0) > 0)).toBe(true);

    expect(crawlResA.progress.pagesDiscovered).toBe(105);
    expect(crawlResA.progress.pagesCrawled).toBe(105);
    expect(crawlResA.progress.sitemapUrlsFound).toBe(105);
    expect(crawlResA.progress.sitemapUrlsChecked).toBe(105);
    expect(crawlResA.progress.sitemapFilesFetched).toBe(4);
    expect(crawlResA.progress.progressPercent).toBe(100);

    // Concurrent job B must remain completely untouched.
    const postCountsB = await queueStore.getCounts(scanIdB, attemptB);
    expect(postCountsB.total).toBe(10);
    expect(postCountsB.pending).toBe(10);
    expect(postCountsB.done).toBe(0);
  });
});
