import { describe, expect, it } from 'vitest';
import { createInMemoryHostLimiter } from '@/lib/crawler/hostLimiter';
import { resolveEffectiveCrawlLimits } from '@/lib/crawler/scaling';
import { crawlSite } from '@/lib/crawler/siteCrawler';

describe('unlimited crawl limits & cooperative cancel', () => {
  it('returns null (unlimited) for all secondary caps and makes CRAWL_MAX_PAGES_LIMIT optional', () => {
    const unlimited = resolveEffectiveCrawlLimits(null, { CRAWL_MAX_PAGES_LIMIT: 0 });
    expect(unlimited).toEqual({
      pageLimit: null,
      maxDurationMs: null,
      maxDepth: null,
      maxSitemapFiles: null,
      maxSitemapDepth: null,
      maxSitemapUrls: null,
      maxPlaywrightPages: null,
      maxExternalLinks: null,
    });

    const capped = resolveEffectiveCrawlLimits(null, { CRAWL_MAX_PAGES_LIMIT: 250 });
    expect(capped.pageLimit).toBe(250);
    expect(capped.maxDurationMs).toBeNull();
    expect(capped.maxDepth).toBeNull();
    expect(capped.maxSitemapFiles).toBeNull();
    expect(capped.maxSitemapDepth).toBeNull();
    expect(capped.maxSitemapUrls).toBeNull();
    expect(capped.maxPlaywrightPages).toBeNull();
    expect(capped.maxExternalLinks).toBeNull();

    expect(resolveEffectiveCrawlLimits(999, { CRAWL_MAX_PAGES_LIMIT: 500 }).pageLimit).toBe(500);
    expect(resolveEffectiveCrawlLimits(999, { CRAWL_MAX_PAGES_LIMIT: 0 }).pageLimit).toBe(999);
  });

  it('stops promptly on cancel and preserves partial crawled pages', async () => {
    let cancelNow = false;
    let fetches = 0;

    const result = await crawlSite({
      seedUrl: 'https://cancel.example.com/',
      robots: null,
      sitemapUrls: [],
      hostLimiter: createInMemoryHostLimiter(),
      isCancelRequested: () => cancelNow,
      limits: {
        maxPages: 50,
        maxDepth: null,
        maxDurationMs: 10_000,
        concurrency: 1,
        hostDelayMs: 0,
        maxRetries: 0,
        maxPlaywrightPages: 0,
        playwrightEnabled: false,
        fetchTimeoutMs: 5000,
        fetchMaxBytes: 1024 * 1024,
        maxRedirects: 2,
        playwrightTimeoutMs: 5000,
        userAgent: 'SEODoctorBot/1.0',
      },
      fetchFn: async (url) => {
        fetches += 1;
        if (fetches === 2) cancelNow = true;
        return {
          url,
          status: 200,
          headers: { 'content-type': 'text/html' },
          body: Buffer.from(
            '<html><head><title>P</title></head><body><a href="/a">A</a><a href="/b">B</a><a href="/c">C</a></body></html>'
          ),
          text: '<html><head><title>P</title></head><body><a href="/a">A</a><a href="/b">B</a><a href="/c">C</a></body></html>',
          redirectChain: [],
          responseTimeMs: 5,
          pinnedIp: '93.184.216.34',
        };
      },
    });

    expect(result.cancelled).toBe(true);
    expect(result.limitsHit).toContain('cancelled');
    expect(result.pages.length).toBe(2);
  });
});
