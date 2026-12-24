import { describe, expect, it } from 'vitest';
import { createInMemoryHostLimiter } from '@/lib/crawler/hostLimiter';
import { crawlSite } from '@/lib/crawler/siteCrawler';
import { normalizeCrawlUrl, prepareFetchUrl } from '@/lib/crawler/urlNormalizer';
import type { SafeFetchResult } from '@/lib/security/safeFetch';

function htmlResponse(url: string, html: string, status = 200): SafeFetchResult {
  const body = Buffer.from(html, 'utf8');
  return {
    url,
    status,
    headers: { 'content-type': 'text/html; charset=utf-8' },
    body,
    text: html,
    redirectChain: [],
    responseTimeMs: 5,
    pinnedIp: '93.184.216.34',
  };
}

describe('urlNormalizer (requirement #2)', () => {
  it('normalizes fragments, trailing slashes, and known tracking params while preserving ref', () => {
    expect(normalizeCrawlUrl('https://Example.COM/About/?utm_source=email&gclid=123#team')).toBe(
      'https://example.com/About'
    );
    expect(normalizeCrawlUrl('https://example.com/About/')).toBe('https://example.com/About');
    expect(normalizeCrawlUrl('https://example.com/')).toBe('https://example.com/');

    // `ref` MUST be preserved because it can alter page content.
    const refNav = normalizeCrawlUrl('https://example.com/pricing?ref=nav&utm_medium=cpc');
    const refFooter = normalizeCrawlUrl('https://example.com/pricing?ref=footer');
    expect(refNav).toBe('https://example.com/pricing?ref=nav');
    expect(refFooter).toBe('https://example.com/pricing?ref=footer');
    expect(refNav).not.toBe(refFooter);
  });

  it('fetches discovered URLs as-is while deduplicating via normalized keys', async () => {
    const fetchedUrls: string[] = [];
    const discoveredLink = 'https://fixture.example.com/about/?utm_source=nav&ref=hero';
    const duplicateLink = 'https://fixture.example.com/about?ref=hero#section';

    await crawlSite({
      seedUrl: 'https://fixture.example.com/',
      robots: null,
      sitemapUrls: [],
      hostLimiter: createInMemoryHostLimiter(),
      limits: {
        maxPages: 10,
        maxDepth: 2,
        maxDurationMs: 10_000,
        concurrency: 1,
        hostDelayMs: 0,
        maxRetries: 0,
        maxPlaywrightPages: 0,
        playwrightEnabled: false,
        fetchTimeoutMs: 5000,
        fetchMaxBytes: 1024 * 1024,
        maxRedirects: 3,
        playwrightTimeoutMs: 5000,
        userAgent: 'SEODoctorBot/1.0',
      },
      fetchFn: async (url) => {
        fetchedUrls.push(url);
        if (url === 'https://fixture.example.com/') {
          return htmlResponse(
            url,
            `<html><head><title>Home</title></head><body>
              <a href="${discoveredLink}">First</a>
              <a href="${duplicateLink}">Second (same normalized key)</a>
              <a href="https://fixture.example.com/about?ref=footer">Different ref</a>
            </body></html>`
          );
        }
        return htmlResponse(url, '<html><head><title>About</title></head><body>About</body></html>');
      },
      sleepFn: async () => undefined,
    });

    // Exact discovered URL (with trailing slash + utm_source + ref=hero) was fetched;
    // the second link deduped to the same key; ref=footer stayed distinct and was fetched too.
    expect(fetchedUrls).toEqual([
      'https://fixture.example.com/',
      prepareFetchUrl(discoveredLink),
      'https://fixture.example.com/about?ref=footer',
    ]);
  });
});
