import { describe, expect, it } from 'vitest';
import { createInMemoryHostLimiter } from '@/lib/crawler/hostLimiter';
import { crawlSite } from '@/lib/crawler/siteCrawler';
import type { SafeFetchResult } from '@/lib/security/safeFetch';
import { ScanTimer } from '@/lib/telemetry/scanTimings';

function htmlPage(url: string, body: string): SafeFetchResult {
  return {
    url,
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8' },
    body: Buffer.from(body, 'utf8'),
    text: body,
    redirectChain: [],
    responseTimeMs: 5,
    pinnedIp: '93.184.216.34',
  };
}

describe('5-page fixture crawl timing & immediate exit', () => {
  it('exits immediately with zero idle spin-poll sleeps and captures full timing breakdown', async () => {
    const base = 'https://five.example.com';
    const pages = new Map<string, string>([
      [
        `${base}/`,
        `<html><head><title>Home</title></head><body>
          <a href="/p1">1</a><a href="/p2">2</a><a href="/p3">3</a><a href="/p4">4</a>
        </body></html>`,
      ],
      [`${base}/p1`, '<html><head><title>P1</title></head><body>1</body></html>'],
      [`${base}/p2`, '<html><head><title>P2</title></head><body>2</body></html>'],
      [`${base}/p3`, '<html><head><title>P3</title></head><body>3</body></html>'],
      [`${base}/p4`, '<html><head><title>P4</title></head><body>4</body></html>'],
    ]);

    const timer = new ScanTimer({
      scanId: 'timing-test-5-pages',
      mode: 'site',
      url: `${base}/`,
      jobEnqueuedAtMs: Date.now() - 25,
    });
    timer.robotsMs = 12;
    timer.sitemapMs = 18;
    timer.sitemapFilesFetched = 1;
    timer.sitemapUrlsFound = 5;

    const steps: Array<string | null> = [];
    const idleSleeps: number[] = [];

    const result = await crawlSite({
      seedUrl: `${base}/`,
      robots: null,
      sitemapUrls: [],
      hostLimiter: createInMemoryHostLimiter(),
      limits: {
        maxPages: 50,
        maxDepth: null,
        maxDurationMs: 180_000,
        concurrency: 2,
        hostDelayMs: 50,
        maxRetries: 2,
        maxPlaywrightPages: 0,
        playwrightEnabled: false,
        fetchTimeoutMs: 10_000,
        fetchMaxBytes: 1024 * 1024,
        maxRedirects: 5,
        playwrightTimeoutMs: 10_000,
        userAgent: 'SEODoctorBot/1.0',
      },
      fetchFn: async (url) => htmlPage(url, pages.get(url) ?? ''),
      onPageTiming: (timing) => timer.recordPage(timing),
      onProgress: (progress) => {
        steps.push(progress.currentStep);
      },
      sleepFn: async (ms) => {
        idleSleeps.push(ms);
        await new Promise((resolve) => setTimeout(resolve, ms));
      },
    });

    timer.linkChecksMs = 1;
    timer.sitemapChecksMs = 2;
    timer.cruxMs = 5;
    timer.pagespeedMs = 10;
    timer.recordDbWrite('upsertPages', 4);
    timer.recordDbWrite('commit', 3);

    const summary = timer.snapshot('completed');

    expect(result.pages).toHaveLength(5);
    expect(result.limitsHit).toEqual([]);
    // Event-driven wakeup means zero idle spin-poll sleeps.
    expect(idleSleeps).toEqual([]);
    // Finishes well before any timeout (5 pages * 50ms delay ~= 200ms).
    expect(summary.totalMs).toBeLessThan(1500);
    // Current steps are reported cleanly.
    expect(steps).toContain('Crawling start page');
    expect(steps).toContain('Crawling pages');
    expect(steps[steps.length - 1]).toBe('Crawl finished');
    // All timing metrics are captured.
    expect(summary.queueWaitMs).toBeGreaterThanOrEqual(20);
    expect(summary.robotsMs).toBe(12);
    expect(summary.sitemapMs).toBe(18);
    expect(summary.pages).toHaveLength(5);
    expect(summary.totalLimiterWaitMs).toBeGreaterThanOrEqual(150);
    expect(summary.dbWritesMs).toBe(7);
  });
});
