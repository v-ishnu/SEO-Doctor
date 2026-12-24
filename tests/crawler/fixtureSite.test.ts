import robotsParser from 'robots-parser';
import { describe, expect, it } from 'vitest';
import { runAllSiteChecks } from '@/lib/checks/site';
import { createInMemoryHostLimiter } from '@/lib/crawler/hostLimiter';
import { crawlSite } from '@/lib/crawler/siteCrawler';
import type { RobotsInfo } from '@/lib/fetcher/robots';
import { collectSitemapUrls } from '@/lib/fetcher/sitemap';
import type { SafeFetchResult } from '@/lib/security/safeFetch';

interface FixtureRoute {
  status: number;
  headers?: Record<string, string>;
  body: string;
  redirectChain?: Array<{ url: string; status: number }>;
  finalUrl?: string;
  throwError?: string;
}

describe('full Phase 2 crawl using local fixture site', () => {
  it('crawls sitemap indexes, follows internal links, backs off on 429, isolates errors, and detects all site-wide issues', async () => {
    const base = 'https://fixture.example.com';
    let retryHits = 0;

    const routes: Record<string, FixtureRoute> = {
      [`${base}/robots.txt`]: {
        status: 200,
        headers: { 'content-type': 'text/plain' },
        body: `User-agent: *\nDisallow: /robots-blocked\nSitemap: ${base}/sitemap-index.xml\n`,
      },
      [`${base}/sitemap-index.xml`]: {
        status: 200,
        headers: { 'content-type': 'application/xml' },
        body: `<?xml version="1.0" encoding="UTF-8"?>
          <sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
            <sitemap><loc>${base}/sitemap-a.xml</loc></sitemap>
            <sitemap><loc>${base}/sitemap-b.xml</loc></sitemap>
          </sitemapindex>`,
      },
      [`${base}/sitemap-a.xml`]: {
        status: 200,
        headers: { 'content-type': 'application/xml' },
        body: `<?xml version="1.0" encoding="UTF-8"?>
          <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
            <url><loc>${base}/</loc></url>
            <url><loc>${base}/orphan</loc></url>
            <url><loc>${base}/sm-redirect</loc></url>
            <url><loc>${base}/sm-404</loc></url>
            <url><loc>${base}/sm-noindex</loc></url>
          </urlset>`,
      },
      [`${base}/sitemap-b.xml`]: {
        status: 200,
        headers: { 'content-type': 'application/xml' },
        body: `<?xml version="1.0" encoding="UTF-8"?>
          <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
            <url><loc>${base}/dup-a</loc></url>
            <url><loc>${base}/dup-b</loc></url>
          </urlset>`,
      },
      [`${base}/`]: {
        status: 200,
        body: `<html><head><title>Fixture Home</title><meta name="description" content="Home description"></head>
          <body>
            <a href="/dup-a">Dup A</a>
            <a href="/dup-b">Dup B</a>
            <a href="/dup-noindex">Dup Noindex</a>
            <a href="/dup-canon">Dup Canon</a>
            <a href="/broken">Broken</a>
            <a href="/rate-limited">Rate Limited</a>
            <a href="/robots-blocked">Blocked</a>
            <a href="/throws">Throws</a>
          </body></html>`,
      },
      [`${base}/dup-a`]: {
        status: 200,
        body: `<html><head><title>Same Title</title><meta name="description" content="Same description"></head><body><a href="/broken">Also links broken</a></body></html>`,
      },
      [`${base}/dup-b`]: {
        status: 200,
        body: `<html><head><title>Same Title</title><meta name="description" content="Same description"></head><body>B</body></html>`,
      },
      [`${base}/dup-noindex`]: {
        status: 200,
        body: `<html><head><title>Same Title</title><meta name="description" content="Same description"><meta name="robots" content="noindex"></head><body>NI</body></html>`,
      },
      [`${base}/dup-canon`]: {
        status: 200,
        body: `<html><head><title>Same Title</title><meta name="description" content="Same description"><link rel="canonical" href="${base}/"></head><body>Canon</body></html>`,
      },
      [`${base}/broken`]: {
        status: 404,
        body: '<html><head><title>Not Found</title></head><body>404</body></html>',
      },
      [`${base}/orphan`]: {
        status: 200,
        body: '<html><head><title>Orphan Page</title><meta name="description" content="Orphan"></head><body>No links here</body></html>',
      },
      [`${base}/sm-redirect`]: {
        status: 200,
        finalUrl: `${base}/`,
        redirectChain: [{ url: `${base}/sm-redirect`, status: 301 }],
        body: '<html><head><title>Fixture Home</title></head><body>Redirected</body></html>',
      },
      [`${base}/sm-404`]: {
        status: 404,
        body: '<html><body>Missing</body></html>',
      },
      [`${base}/sm-noindex`]: {
        status: 200,
        headers: { 'content-type': 'text/html', 'x-robots-tag': 'noindex' },
        body: '<html><head><title>Hidden</title></head><body>Noindex via header</body></html>',
      },
      [`${base}/throws`]: {
        status: 0,
        body: '',
        throwError: 'Simulated network reset',
      },
    };

    const fixtureFetch = async (url: string): Promise<SafeFetchResult> => {
      if (url === `${base}/rate-limited`) {
        retryHits += 1;
        if (retryHits === 1) {
          return {
            url,
            status: 429,
            headers: { 'content-type': 'text/plain', 'retry-after': '0' },
            body: Buffer.from('Too Many Requests'),
            text: 'Too Many Requests',
            redirectChain: [],
            responseTimeMs: 5,
            pinnedIp: '93.184.216.34',
          };
        }
        return {
          url,
          status: 200,
          headers: { 'content-type': 'text/html' },
          body: Buffer.from('<html><head><title>Recovered</title></head><body>OK</body></html>'),
          text: '<html><head><title>Recovered</title></head><body>OK</body></html>',
          redirectChain: [],
          responseTimeMs: 5,
          pinnedIp: '93.184.216.34',
        };
      }

      const route = routes[url];
      if (!route) {
        return {
          url,
          status: 404,
          headers: { 'content-type': 'text/html' },
          body: Buffer.from('404'),
          text: '404',
          redirectChain: [],
          responseTimeMs: 5,
          pinnedIp: '93.184.216.34',
        };
      }

      if (route.throwError) {
        throw new Error(route.throwError);
      }

      return {
        url: route.finalUrl ?? url,
        status: route.status,
        headers: { 'content-type': 'text/html; charset=utf-8', ...route.headers },
        body: Buffer.from(route.body, 'utf8'),
        text: route.body,
        redirectChain: route.redirectChain ?? [],
        responseTimeMs: 5,
        pinnedIp: '93.184.216.34',
      };
    };

    const robotsText = routes[`${base}/robots.txt`]!.body;
    const parser = robotsParser(`${base}/robots.txt`, robotsText);
    const robots: RobotsInfo = {
      checked: true,
      url: `${base}/robots.txt`,
      found: true,
      status: 200,
      allowedForTarget: true,
      crawlDelayMs: null,
      sitemapUrls: [`${base}/sitemap-index.xml`],
      rawText: robotsText,
      error: null,
      isAllowed: (u) => parser.isAllowed(u, 'SEODoctorBot/1.0') ?? true,
    };

    const sitemapCollection = await collectSitemapUrls({
      targetUrl: `${base}/`,
      allowedHostname: 'fixture.example.com',
      robotsSitemapUrls: robots.sitemapUrls,
      robots,
      fetchFn: fixtureFetch,
    });

    expect(sitemapCollection.filesFetched).toBe(3); // index + 2 child sitemaps
    expect(sitemapCollection.urls).toHaveLength(7);

    const crawlResult = await crawlSite({
      seedUrl: `${base}/`,
      robots,
      sitemapUrls: sitemapCollection.urls,
      initialLimitsHit: sitemapCollection.limitsHit,
      hostLimiter: createInMemoryHostLimiter(),
      limits: {
        maxPages: 50,
        maxDepth: 4,
        maxDurationMs: 30_000,
        concurrency: 2,
        hostDelayMs: 0,
        maxRetries: 2,
        maxPlaywrightPages: 0,
        playwrightEnabled: false,
        fetchTimeoutMs: 5000,
        fetchMaxBytes: 1024 * 1024,
        maxRedirects: 3,
        playwrightTimeoutMs: 5000,
        userAgent: 'SEODoctorBot/1.0',
      },
      fetchFn: fixtureFetch,
      sleepFn: async () => undefined,
    });

    // 429 was retried and succeeded on attempt 2.
    expect(retryHits).toBe(2);
    const rateLimitedPage = crawlResult.pages.find((p) => p.url === `${base}/rate-limited`);
    expect(rateLimitedPage?.status).toBe('ok');

    // Network error on /throws is classified unverifiable and did NOT fail the crawl.
    const thrownPage = crawlResult.pages.find((p) => p.url === `${base}/throws`);
    expect(thrownPage?.status).toBe('unverifiable');

    // robots.txt disallowed page was marked robots_blocked.
    const blockedPage = crawlResult.pages.find((p) => p.url === `${base}/robots-blocked`);
    expect(blockedPage?.status).toBe('robots_blocked');

    const { siteChecks, crawlSummary } = runAllSiteChecks({
      pages: crawlResult.pages,
      sitemapUrlsFound: crawlResult.sitemapUrlsFound,
      sitemapUrlsChecked: crawlResult.sitemapUrlsChecked,
      limitsHit: crawlResult.limitsHit,
    });

    // Duplicate title/desc includes ONLY /dup-a and /dup-b (excludes noindex + canonicalized-elsewhere).
    const dupTitles = siteChecks.find((c) => c.id === 'duplicate-titles');
    expect(dupTitles?.affectedCount).toBe(1);
    expect(dupTitles?.affectedItems[0]?.relatedUrls.sort()).toEqual([
      `${base}/dup-a`,
      `${base}/dup-b`,
    ]);

    // Broken internal link /broken includes BOTH referring pages (/ and /dup-a).
    const brokenLinks = siteChecks.find((c) => c.id === 'broken-internal-links');
    const brokenEntry = brokenLinks?.affectedItems.find((item) => item.url === `${base}/broken`);
    expect(brokenEntry?.relatedUrls.sort()).toEqual([`${base}/`, `${base}/dup-a`]);

    // /orphan is flagged as a possible orphan AND marked partial due to robots_disallowed/page_errors.
    const orphans = siteChecks.find((c) => c.id === 'orphan-sitemap-pages');
    expect(orphans?.isPartial).toBe(true);
    expect(orphans?.affectedItems.some((item) => item.url === `${base}/orphan`)).toBe(true);

    // Sitemap health flags redirect, 404, and noindex with exact 7 of 7 coverage.
    const sitemapHealth = siteChecks.find((c) => c.id === 'sitemap-url-health');
    const flaggedUrls = sitemapHealth?.affectedItems.map((i) => i.url).sort();
    expect(flaggedUrls).toEqual([`${base}/sm-404`, `${base}/sm-noindex`, `${base}/sm-redirect`]);
    expect(crawlSummary.sitemapUrlsChecked).toBe(7);
    expect(crawlSummary.sitemapUrlsFound).toBe(7);
    expect(crawlSummary.isPartial).toBe(true);
  });
});
