import {
  ALL_PARTIAL_REASONS,
  formatPartialReasons,
  type SiteCheckInput,
  type SiteCheckResult,
} from '@/lib/checks/site/types';
import type { CrawlLimitReason, SiteAffectedItemDoc } from '@/lib/models/Scan';

export function checkOrphanSitemapPages(input: SiteCheckInput): SiteCheckResult {
  const partialReasons = new Set<CrawlLimitReason>();
  for (const reason of input.limitsHit) {
    if (ALL_PARTIAL_REASONS.has(reason)) {
      partialReasons.add(reason);
    }
  }
  if (input.pages.some((p) => p.status === 'failed')) {
    partialReasons.add('page_errors');
  }
  if (input.pages.some((p) => p.status === 'unverifiable')) {
    partialReasons.add('unverifiable_pages');
  }
  if (input.pages.some((p) => p.status === 'robots_blocked')) {
    partialReasons.add('robots_disallowed');
  }
  if (input.pages.some((p) => p.jsRenderSkipped)) {
    partialReasons.add('max_playwright_pages');
  }

  const uncheckedSitemapUrls = Math.max(0, input.sitemapUrlsFound - input.sitemapUrlsChecked);
  const isPartial = partialReasons.size > 0 || uncheckedSitemapUrls > 0;
  const reasonsList = [...partialReasons];

  if (input.sitemapUrlsFound === 0) {
    return {
      id: 'orphan-sitemap-pages',
      label: 'Possible Orphan Pages (Sitemap)',
      category: 'crawlability',
      status: 'not_checked',
      severity: 'medium',
      isPartial,
      summary: 'No sitemap URLs were found to compare against internal links.',
      evidence:
        isPartial && reasonsList.length > 0
          ? `Sitemap comparison could not run (partial crawl: ${formatPartialReasons(reasonsList)}).`
          : 'Publish an XML sitemap to enable orphan-page comparison.',
      howToFix: 'Create and reference an XML sitemap in /robots.txt, then re-run the site crawl.',
      affectedCount: 0,
      affectedItems: [],
    };
  }

  const possibleOrphans = input.pages.filter(
    (page) =>
      page.inSitemap &&
      !page.discoveredFrom.includes('seed') &&
      !page.discoveredFrom.includes('internal_link') &&
      page.inboundLinks.length === 0
  );

  const partialSuffix = isPartial
    ? ` Result is partial because links may have been missed (${reasonsList.length > 0 ? formatPartialReasons(reasonsList) : `${uncheckedSitemapUrls} sitemap URL(s) unchecked`}).`
    : '';

  if (possibleOrphans.length === 0) {
    return {
      id: 'orphan-sitemap-pages',
      label: 'Possible Orphan Pages (Sitemap)',
      category: 'crawlability',
      status: isPartial ? 'warn' : 'pass',
      severity: 'medium',
      isPartial,
      summary: isPartial
        ? `No possible orphan pages found among checked URLs (partial result — ${input.sitemapUrlsChecked} of ${input.sitemapUrlsFound} sitemap URLs checked).`
        : `All ${input.sitemapUrlsChecked} sitemap URL(s) had at least one internal link found.`,
      evidence: `Compared ${input.sitemapUrlsChecked} of ${input.sitemapUrlsFound} discovered sitemap URL(s) against internal <a href> links.${partialSuffix}`,
      howToFix: isPartial
        ? 'Review any unvisited pages or limits listed above; a partial crawl cannot guarantee zero orphan pages.'
        : 'No action needed.',
      affectedCount: 0,
      affectedItems: [],
    };
  }

  const affectedItems: SiteAffectedItemDoc[] = possibleOrphans.map((page) => ({
    url: page.url,
    detail: isPartial
      ? 'Possible orphan page (no internal links found in this partial crawl)'
      : 'Possible orphan page (no internal links found during crawl)',
    relatedUrls: [],
  }));

  return {
    id: 'orphan-sitemap-pages',
    label: 'Possible Orphan Pages (Sitemap)',
    category: 'crawlability',
    status: 'warn',
    severity: 'medium',
    isPartial,
    summary: `Found ${possibleOrphans.length} possible orphan page(s) in sitemap${isPartial ? ' (partial result)' : ''}.`,
    evidence: `${possibleOrphans.length} sitemap URL(s) had no internal <a href> links pointing to them among the crawled pages (${input.sitemapUrlsChecked} of ${input.sitemapUrlsFound} sitemap URLs checked).${partialSuffix}`,
    howToFix:
      'Add relevant internal links from navigation, category pages, or related content to important sitemap pages. If a URL is intentionally unlisted or obsolete, review whether it belongs in the sitemap.',
    affectedCount: possibleOrphans.length,
    affectedItems,
  };
}
