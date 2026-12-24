import type { CrawledPageRecord } from '@/lib/crawler/siteCrawler';
import type { CrawlLimitReason, SiteCheckResultDoc } from '@/lib/models/Scan';

export interface SiteCheckInput {
  pages: CrawledPageRecord[];
  pagesDiscovered?: number;
  sitemapUrlsFound: number;
  sitemapUrlsChecked: number;
  externalLinksChecked?: number;
  externalLinksUnchecked?: number;
  urlTrapsStopped?: number;
  urlTrapSamples?: string[];
  limitsHit: CrawlLimitReason[];
}

export const ALL_PARTIAL_REASONS: ReadonlySet<CrawlLimitReason> = new Set([
  'max_pages',
  'max_depth',
  'max_duration',
  'max_sitemaps',
  'max_sitemap_urls',
  'max_playwright_pages',
  'max_external_links',
  'page_errors',
  'unverifiable_pages',
  'robots_disallowed',
  'url_trap',
  'cancelled',
]);

export function formatPartialReasons(reasons: CrawlLimitReason[]): string {
  const labels: Record<CrawlLimitReason, string> = {
    max_pages: 'hit max page limit',
    max_depth: 'hit max depth limit',
    max_duration: 'hit max crawl time limit',
    max_sitemaps: 'hit sitemap file/depth limit',
    max_sitemap_urls: 'hit max sitemap URL limit',
    max_playwright_pages: 'hit Playwright JS-render page limit',
    max_external_links: 'hit per-scan external link cap',
    page_errors: 'one or more pages failed to fetch',
    unverifiable_pages: 'one or more pages could not be verified (403/429/5xx/timeout)',
    robots_disallowed: 'some URLs were disallowed by robots.txt',
    url_trap: 'URL trap(s) detected and stopped (endless query or calendar links)',
    cancelled: 'crawl was cancelled by owner',
  };
  return reasons.map((r) => labels[r]).join('; ');
}

export type SiteCheckResult = SiteCheckResultDoc;
