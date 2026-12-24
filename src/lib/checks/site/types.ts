import type { CrawledPageRecord } from '@/lib/crawler/siteCrawler';
import type { CrawlLimitReason, SiteCheckResultDoc } from '@/lib/models/Scan';

export interface SiteCheckInput {
  pages: CrawledPageRecord[];
  pagesDiscovered?: number;
  sitemapUrlsFound: number;
  sitemapUrlsChecked: number;
  sitemapFilesFetched?: number;
  sitemapFound?: boolean;
  sitemapErrors?: string[];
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

export type CrawlReasonCategory = 'subscription_limit' | 'page_error' | 'crawler_access' | 'protection';

export interface CategorizedCrawlReason {
  key: CrawlLimitReason;
  category: CrawlReasonCategory;
  label: string;
  description: string;
}

const CRAWL_REASON_META: Record<CrawlLimitReason, Omit<CategorizedCrawlReason, 'key'>> = {
  max_pages: {
    category: 'subscription_limit',
    label: 'Page limit reached',
    description:
      'Reached the maximum number of pages allowed for this audit (plan cap or optional server limit). Discovered pages beyond this limit were left unchecked.',
  },
  max_depth: {
    category: 'subscription_limit',
    label: 'Max crawl depth reached',
    description: 'Stopped discovering deeper links beyond the configured crawl depth limit.',
  },
  max_duration: {
    category: 'protection',
    label: 'Crawl duration limit reached',
    description: 'Stopped cleanly after reaching the maximum allowed crawl duration.',
  },
  max_sitemaps: {
    category: 'protection',
    label: 'Sitemap file limit reached',
    description: 'Not all nested sitemap files were fetched.',
  },
  max_sitemap_urls: {
    category: 'protection',
    label: 'Sitemap URL limit reached',
    description: 'Stopped importing additional sitemap URLs past the configured cap.',
  },
  max_playwright_pages: {
    category: 'protection',
    label: 'JS rendering budget reached',
    description:
      'Pages needing JavaScript beyond the Playwright budget had DOM checks marked "not checked" instead of failing on empty HTML.',
  },
  max_external_links: {
    category: 'protection',
    label: 'External link check cap reached',
    description: 'Remaining unique external links were left unchecked rather than marked healthy.',
  },
  page_errors: {
    category: 'page_error',
    label: 'Website/page HTTP errors',
    description:
      'One or more discovered pages (or sitemap files) returned HTTP errors such as 404/410 or failed to load. This is a target-site issue, not a subscription limit.',
  },
  unverifiable_pages: {
    category: 'crawler_access',
    label: 'Could not verify some pages',
    description:
      'Some pages returned 403, 429, 5xx, or timed out. These are excluded from scoring so transient blocks never penalize your SEO score.',
  },
  robots_disallowed: {
    category: 'crawler_access',
    label: 'Blocked by robots.txt',
    description:
      'Some URLs are disallowed by the site’s robots.txt file, so SEO Doctor skipped fetching them as required.',
  },
  url_trap: {
    category: 'protection',
    label: 'URL trap protection triggered',
    description:
      'Endless query, calendar, or repeating-path links were stopped to keep the crawl finite.',
  },
  cancelled: {
    category: 'protection',
    label: 'Audit cancelled',
    description: 'Crawl was cancelled by the scan owner; results from already-checked pages are preserved.',
  },
};

export function categorizeCrawlReasons(reasons: CrawlLimitReason[]): CategorizedCrawlReason[] {
  const seen = new Set<CrawlLimitReason>();
  const out: CategorizedCrawlReason[] = [];
  for (const r of reasons) {
    if (seen.has(r)) continue;
    seen.add(r);
    const meta = CRAWL_REASON_META[r];
    if (meta) {
      out.push({ key: r, ...meta });
    }
  }
  return out;
}

export function formatPartialReasons(reasons: CrawlLimitReason[]): string {
  return categorizeCrawlReasons(reasons)
    .map((r) => r.label.toLowerCase())
    .join('; ');
}

export type SiteCheckResult = SiteCheckResultDoc;
