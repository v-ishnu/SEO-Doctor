import { describe, expect, it } from 'vitest';
import { runAllSiteChecks } from '@/lib/checks/site';
import { checkOrphanSitemapPages } from '@/lib/checks/site/orphanSitemapPages';
import { checkSitemapUrlHealth } from '@/lib/checks/site/sitemapUrlHealth';
import type { CrawledPageRecord } from '@/lib/crawler/siteCrawler';
import type { CrawlLimitReason } from '@/lib/models/Scan';

function makePage(overrides: Partial<CrawledPageRecord>): CrawledPageRecord {
  const url = overrides.url ?? 'https://example.com/page';
  return {
    url,
    normalizedUrl: overrides.normalizedUrl ?? url,
    finalUrl: overrides.finalUrl ?? url,
    depth: 1,
    discoveredFrom: ['internal_link'],
    inboundLinks: ['https://example.com/'],
    status: 'ok',
    httpStatus: 200,
    redirectChain: [],
    inSitemap: true,
    jsRenderSkipped: false,
    title: 'Unique Title',
    metaDescription: 'Unique description',
    canonicalUrl: 'https://example.com/page',
    canonicalizedElsewhere: false,
    isNoindex: false,
    renderMode: 'static',
    responseTimeMs: 10,
    htmlSizeBytes: 500,
    error: null,
    ...overrides,
  };
}

describe('site checks partial & coverage guarantees (requirements #1 and #6)', () => {
  it.each<CrawlLimitReason>([
    'max_playwright_pages',
    'max_sitemaps',
    'robots_disallowed',
    'max_pages',
    'max_depth',
    'max_duration',
    'max_sitemap_urls',
    'page_errors',
  ])('marks orphan-sitemap-pages as partial when %s occurs', (reason) => {
    const result = checkOrphanSitemapPages({
      pages: [
        makePage({
          url: 'https://example.com/orphan',
          normalizedUrl: 'https://example.com/orphan',
          discoveredFrom: ['sitemap'],
          inboundLinks: [],
          inSitemap: true,
        }),
      ],
      sitemapUrlsFound: 1,
      sitemapUrlsChecked: 1,
      limitsHit: [reason],
    });

    expect(result.isPartial).toBe(true);
    expect(result.evidence.toLowerCase()).toContain('partial');
  });

  it('shows exact sitemap URLs checked out of found and never implies unchecked URLs are healthy', () => {
    const healthyOnlyChecked = checkSitemapUrlHealth({
      pages: [
        makePage({ url: 'https://example.com/a', normalizedUrl: 'https://example.com/a' }),
        makePage({ url: 'https://example.com/b', normalizedUrl: 'https://example.com/b' }),
        makePage({ url: 'https://example.com/c', normalizedUrl: 'https://example.com/c' }),
      ],
      sitemapUrlsFound: 10,
      sitemapUrlsChecked: 3,
      limitsHit: ['max_pages'],
    });

    expect(healthyOnlyChecked.status).toBe('warn');
    expect(healthyOnlyChecked.isPartial).toBe(true);
    expect(healthyOnlyChecked.summary).toContain('3');
    expect(healthyOnlyChecked.summary).toContain('7');
    expect(healthyOnlyChecked.evidence).toContain('3 of 10');
    expect(healthyOnlyChecked.evidence).toContain('7 unchecked');
    expect(healthyOnlyChecked.evidence.toLowerCase()).toContain('not assumed healthy');
  });

  it('excludes noindex and canonicalized-elsewhere pages from duplicate title/description groups', () => {
    const { siteChecks } = runAllSiteChecks({
      pages: [
        makePage({
          url: 'https://example.com/dup-1',
          normalizedUrl: 'https://example.com/dup-1',
          title: 'Shared',
          metaDescription: 'Shared desc',
        }),
        makePage({
          url: 'https://example.com/dup-2',
          normalizedUrl: 'https://example.com/dup-2',
          title: 'Shared',
          metaDescription: 'Shared desc',
        }),
        makePage({
          url: 'https://example.com/noindex',
          normalizedUrl: 'https://example.com/noindex',
          title: 'Shared',
          metaDescription: 'Shared desc',
          isNoindex: true,
        }),
        makePage({
          url: 'https://example.com/canonical-elsewhere',
          normalizedUrl: 'https://example.com/canonical-elsewhere',
          title: 'Shared',
          metaDescription: 'Shared desc',
          canonicalizedElsewhere: true,
        }),
      ],
      sitemapUrlsFound: 4,
      sitemapUrlsChecked: 4,
      limitsHit: [],
    });

    const dupTitles = siteChecks.find((c) => c.id === 'duplicate-titles');
    const dupDescs = siteChecks.find((c) => c.id === 'duplicate-descriptions');
    expect(dupTitles?.affectedCount).toBe(1);
    expect(dupTitles?.affectedItems[0]?.relatedUrls).toEqual([
      'https://example.com/dup-1',
      'https://example.com/dup-2',
    ]);
    expect(dupDescs?.affectedCount).toBe(1);
    expect(dupDescs?.affectedItems[0]?.relatedUrls).toEqual([
      'https://example.com/dup-1',
      'https://example.com/dup-2',
    ]);
  });
});
