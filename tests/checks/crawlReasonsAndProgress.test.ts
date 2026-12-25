import { describe, expect, it } from 'vitest';
import {
  categorizeCrawlReasons,
  formatPartialReasons,
} from '@/lib/checks/site/types';
import { resolveEffectiveCrawlLimits } from '@/lib/crawler/scaling';
import { getPlanLimits } from '@/lib/plans';

describe('categorizeCrawlReasons & formatPartialReasons', () => {
  it('classifies page_errors as a target-site error, not a subscription limit', () => {
    const categorized = categorizeCrawlReasons(['page_errors']);
    expect(categorized).toHaveLength(1);
    expect(categorized[0]?.key).toBe('page_errors');
    expect(categorized[0]?.category).toBe('page_error');
    expect(categorized[0]?.description).toMatch(/not a subscription limit/i);
  });

  it('classifies max_pages and max_depth as subscription_limit', () => {
    const categorized = categorizeCrawlReasons(['max_pages', 'max_depth']);
    expect(categorized.map((c) => c.category)).toEqual([
      'subscription_limit',
      'subscription_limit',
    ]);
  });

  it('classifies unverifiable_pages and robots_disallowed as crawler_access', () => {
    const categorized = categorizeCrawlReasons(['unverifiable_pages', 'robots_disallowed']);
    expect(categorized.map((c) => c.category)).toEqual(['crawler_access', 'crawler_access']);
  });

  it('classifies safety/cancellation/rendering caps as protection', () => {
    const categorized = categorizeCrawlReasons([
      'url_trap',
      'cancelled',
      'max_duration',
      'max_sitemaps',
      'max_sitemap_urls',
      'max_playwright_pages',
      'max_external_links',
    ]);
    expect(categorized.every((c) => c.category === 'protection')).toBe(true);
  });

  it('deduplicates repeated reasons and formats readable text without raw enum names', () => {
    const categorized = categorizeCrawlReasons(['page_errors', 'page_errors', 'unverifiable_pages']);
    expect(categorized).toHaveLength(2);

    const formatted = formatPartialReasons(['page_errors', 'robots_disallowed']);
    expect(formatted).not.toContain('page_errors');
    expect(formatted).not.toContain('robots_disallowed');
    expect(formatted).toContain('website/page http errors');
    expect(formatted).toContain('blocked by robots.txt');
  });
});

describe('Agency plan crawl entitlements & scaling', () => {
  it('returns unlimited server cap when CRAWL_MAX_PAGES_LIMIT=0 and no hidden sub-caps', () => {
    const limits = resolveEffectiveCrawlLimits(null, { CRAWL_MAX_PAGES_LIMIT: 0 });
    expect(limits).toEqual({
      pageLimit: null,
      maxDurationMs: null,
      maxDepth: null,
      maxSitemapFiles: null,
      maxSitemapDepth: null,
      maxSitemapUrls: null,
      maxPlaywrightPages: null,
      maxExternalLinks: null,
    });
  });

  it('applies configured Agency plan defaults without artificial downgrades', () => {
    const planEnv = {
      CRAWL_MAX_PAGES_LIMIT: 0,
      PLAN_FREE_MAX_PAGES: 50,
      PLAN_FREE_SITE_SCANS_PER_WEEK: 3,
      PLAN_FREE_AI_SUGGESTIONS_PER_MONTH: 5,
      PLAN_PRO_MAX_PAGES: 2000,
      PLAN_PRO_SITE_SCANS_PER_MONTH: 50,
      PLAN_PRO_AI_SUGGESTIONS_PER_MONTH: 100,
      PLAN_AGENCY_MAX_PAGES: 10000,
      PLAN_AGENCY_SITE_SCANS_PER_MONTH: 200,
      PLAN_AGENCY_AI_SUGGESTIONS_PER_MONTH: 500,
      PLAN_FREE_CONTENT_ANALYSES_PER_MONTH: 0,
      PLAN_PRO_CONTENT_ANALYSES_PER_MONTH: 30,
      PLAN_AGENCY_CONTENT_ANALYSES_PER_MONTH: 150,
    };
    const agencyLimits = getPlanLimits('agency', planEnv);
    expect(agencyLimits.plan).toBe('agency');
    expect(agencyLimits.maxPagesPerScan).toBe(10000);
    expect(agencyLimits.siteScansLimit).toBe(200);
    expect(agencyLimits.siteScansWindow).toBe('month');
    expect(agencyLimits.aiSuggestionsPerMonth).toBe(500);

    const effective = resolveEffectiveCrawlLimits(agencyLimits.maxPagesPerScan, planEnv);
    expect(effective.pageLimit).toBe(10000);
    expect(effective.maxDepth).toBeNull();
    expect(effective.maxDurationMs).toBeNull();
    expect(effective.maxPlaywrightPages).toBeNull();
    expect(effective.maxSitemapUrls).toBeNull();
    expect(effective.maxExternalLinks).toBeNull();
  });
});
