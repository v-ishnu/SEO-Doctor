import * as cheerio from 'cheerio';
import { describe, expect, it } from 'vitest';
import { runAllChecks } from '@/lib/checks';
import { checkBrokenLinks } from '@/lib/checks/brokenLinks';
import { runAllSiteChecks } from '@/lib/checks/site';
import { checkStatusCode } from '@/lib/checks/statusCode';
import { ExternalLinkCache } from '@/lib/crawler/externalLinkCache';
import { createInMemoryHostLimiter } from '@/lib/crawler/hostLimiter';
import { resolveEffectiveCrawlLimits } from '@/lib/crawler/scaling';
import { crawlSite } from '@/lib/crawler/siteCrawler';
import { calculateScores } from '@/lib/scoring/calculateScore';
import {
  generateOwnerToken,
  hashOwnerToken,
  verifyOwnerToken,
} from '@/lib/security/ownerToken';
import { SafeFetchError, type SafeFetchResult } from '@/lib/security/safeFetch';

function makeHtmlRes(url: string, html: string, status = 200): SafeFetchResult {
  return {
    url,
    status,
    headers: { 'content-type': 'text/html; charset=utf-8' },
    body: Buffer.from(html, 'utf8'),
    text: html,
    redirectChain: [],
    responseTimeMs: 5,
    pinnedIp: '93.184.216.34',
  };
}

describe('approved pre-Phase-3 requirements (changes #1–#6)', () => {
  it('#1 skips content checks on JS shells when Playwright budget is exhausted and marks scan partial', async () => {
    const spaShell =
      '<html><head><title>App</title></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>';

    const crawlResult = await crawlSite({
      seedUrl: 'https://spa.example.com/',
      robots: null,
      sitemapUrls: [],
      hostLimiter: createInMemoryHostLimiter(),
      limits: {
        maxPages: 10,
        maxDepth: null,
        maxDurationMs: 10_000,
        concurrency: 1,
        hostDelayMs: 0,
        maxRetries: 0,
        maxPlaywrightPages: 0,
        playwrightEnabled: true,
        fetchTimeoutMs: 5000,
        fetchMaxBytes: 1024 * 1024,
        maxRedirects: 3,
        playwrightTimeoutMs: 5000,
        userAgent: 'SEODoctorBot/1.0',
      },
      fetchFn: async (url) => makeHtmlRes(url, spaShell),
    });

    expect(crawlResult.pages[0]?.jsRenderSkipped).toBe(true);
    expect(crawlResult.limitsHit).toContain('max_playwright_pages');

    const checks = await runAllChecks(
      {
        initialUrl: 'https://spa.example.com/',
        finalUrl: 'https://spa.example.com/',
        httpStatus: 200,
        headers: {},
        redirectChain: [],
        html: spaShell,
        $: cheerio.load(spaShell),
        robots: null,
        sitemap: null,
      },
      { jsRenderSkipped: true }
    );

    for (const id of ['title', 'meta-description', 'headings', 'image-alt', 'canonical', 'broken-links']) {
      expect(checks.find((c) => c.id === id)?.status, `expected ${id} not_checked`).toBe('not_checked');
    }
    expect(checks.find((c) => c.id === 'https')?.status).toBe('pass');
    expect(checks.find((c) => c.id === 'status-code')?.status).toBe('pass');

    const { crawlSummary } = runAllSiteChecks({
      pages: crawlResult.pages,
      sitemapUrlsFound: 0,
      sitemapUrlsChecked: 0,
      limitsHit: crawlResult.limitsHit,
    });
    expect(crawlSummary.isPartial).toBe(true);
    expect(crawlSummary.jsSkippedPages).toBe(1);
  });

  it('#2 never returns pass when any link is unchecked/unverifiable, but still reports confirmed broken links', async () => {
    const htmlWithUnchecked =
      '<html><body><a href="https://a.example/">A</a><a href="https://b.example/">B</a></body></html>';

    const notCheckedRes = await checkBrokenLinks({
      initialUrl: 'https://site.example/',
      finalUrl: 'https://site.example/',
      httpStatus: 200,
      headers: {},
      redirectChain: [],
      html: htmlWithUnchecked,
      $: cheerio.load(htmlWithUnchecked),
      robots: null,
      sitemap: null,
      linkChecker: async (url) =>
        url.includes('a.example')
          ? { url, status: 200, ok: true, outcome: 'ok' }
          : { url, status: null, ok: false, outcome: 'unchecked' },
    });
    expect(notCheckedRes.status).toBe('not_checked');

    const failWithUnchecked = await checkBrokenLinks({
      initialUrl: 'https://site.example/',
      finalUrl: 'https://site.example/',
      httpStatus: 200,
      headers: {},
      redirectChain: [],
      html: htmlWithUnchecked,
      $: cheerio.load(htmlWithUnchecked),
      robots: null,
      sitemap: null,
      linkChecker: async (url) =>
        url.includes('a.example')
          ? { url, status: 404, ok: false, outcome: 'broken' }
          : { url, status: null, ok: false, outcome: 'unchecked' },
    });
    expect(failWithUnchecked.status).toBe('fail');
    expect(failWithUnchecked.evidence).toContain('a.example');
    expect(failWithUnchecked.evidence).toContain('unchecked');
  });

  it('#3 checks each unique external link once, cached, and respects the per-scan cap', async () => {
    let networkCalls = 0;
    const cache = new ExternalLinkCache({
      maxUniqueLinks: 2,
      fetchFn: async (url) => {
        networkCalls += 1;
        return makeHtmlRes(url, '', url.includes('forbidden') ? 403 : 200);
      },
    });

    const r1 = await cache.check('https://ext1.example/page');
    const r1Dup = await cache.check('https://ext1.example/page#section');
    const r2 = await cache.check('https://forbidden.example/');
    const r3OverCap = await cache.check('https://ext3.example/');

    expect(r1.outcome).toBe('ok');
    expect(r1Dup.outcome).toBe('ok');
    expect(r2.outcome).toBe('could_not_verify');
    expect(r3OverCap.outcome).toBe('unchecked');
    expect(networkCalls).toBe(2);
    expect(cache.getStats()).toEqual({
      checked: 2,
      unchecked: 1,
      broken: 0,
      couldNotVerify: 1,
      cacheHits: 1,
    });
  });

  it('#4 does not stop crawls early on max depth by default', async () => {
    const scaled = resolveEffectiveCrawlLimits(null, {
      CRAWL_MAX_PAGES_LIMIT: 0,
    });
    expect(scaled.maxDepth).toBeNull();
    expect(scaled.pageLimit).toBeNull();

    // Linear 7-page chain (depth 0..6) must crawl completely with maxDepth: null.
    const result = await crawlSite({
      seedUrl: 'https://deep.example.com/d0',
      robots: null,
      sitemapUrls: [],
      hostLimiter: createInMemoryHostLimiter(),
      limits: {
        maxPages: 50,
        maxDepth: scaled.maxDepth,
        maxDurationMs: 10_000,
        concurrency: 2,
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
        const match = /\/d(\d+)$/.exec(url);
        const idx = match ? Number(match[1]) : 99;
        const nextLink = idx < 6 ? `<a href="/d${idx + 1}">next</a>` : '';
        return makeHtmlRes(url, `<html><head><title>D${idx}</title></head><body>${nextLink}</body></html>`);
      },
    });

    expect(result.pages).toHaveLength(7);
    expect(result.limitsHit).not.toContain('max_depth');
  });

  it('#5 verifies owner tokens using SHA-256 + timingSafeEqual', () => {
    const token = generateOwnerToken();
    const hash = hashOwnerToken(token);

    expect(hash).not.toBe(token);
    expect(verifyOwnerToken(token, hash)).toBe(true);
    expect(verifyOwnerToken(generateOwnerToken(), hash)).toBe(false);
    expect(verifyOwnerToken(null, hash)).toBe(false);
    expect(verifyOwnerToken('short', hash)).toBe(false);
    expect(verifyOwnerToken(token, null)).toBe(false);
  });

  it('#6 treats 403, 429, 5xx, and timeouts as could-not-verify and excludes them from scores', async () => {
    for (const status of [403, 429, 500, 503]) {
      const check = checkStatusCode({
        initialUrl: 'https://example.com/',
        finalUrl: 'https://example.com/',
        httpStatus: status,
        headers: {},
        redirectChain: [],
        html: null,
        $: null,
        robots: null,
        sitemap: null,
      });
      expect(check.status, `HTTP ${status} should be not_checked`).toBe('not_checked');
      expect(check.evidence.toLowerCase()).toContain('could not verify');
    }

    // Scoring with a passing https check + unverifiable status-code must yield 100, NOT 50!
    const score = calculateScores([
      {
        id: 'https',
        category: 'security',
        status: 'pass',
        severity: 'critical',
        evidence: 'ok',
        howToFix: 'none',
      },
      checkStatusCode({
        initialUrl: 'https://example.com/',
        finalUrl: 'https://example.com/',
        httpStatus: 403,
        headers: {},
        redirectChain: [],
        html: null,
        $: null,
        robots: null,
        sitemap: null,
      }),
    ]);
    expect(score.overallScore).toBe(100);

    // Timeout in crawlSite marks page `unverifiable`, never `failed`.
    const crawl = await crawlSite({
      seedUrl: 'https://timeout.example.com/',
      robots: null,
      sitemapUrls: [],
      hostLimiter: createInMemoryHostLimiter(),
      limits: {
        maxPages: 5,
        maxDepth: null,
        maxDurationMs: 5000,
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
      fetchFn: async () => {
        throw new SafeFetchError('TIMEOUT', 'Timed out');
      },
    });
    expect(crawl.pages[0]?.status).toBe('unverifiable');
    expect(crawl.limitsHit).toContain('unverifiable_pages');
  });
});
