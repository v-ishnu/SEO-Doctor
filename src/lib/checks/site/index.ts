import { checkBrokenInternalLinks } from '@/lib/checks/site/brokenInternalLinks';
import { checkDuplicateDescriptions } from '@/lib/checks/site/duplicateDescriptions';
import { checkDuplicateTitles } from '@/lib/checks/site/duplicateTitles';
import { checkOrphanSitemapPages } from '@/lib/checks/site/orphanSitemapPages';
import { checkSitemapUrlHealth } from '@/lib/checks/site/sitemapUrlHealth';
import {
  ALL_PARTIAL_REASONS,
  type SiteCheckInput,
  type SiteCheckResult,
} from '@/lib/checks/site/types';
import type { CrawlLimitReason, CrawlSummaryDoc } from '@/lib/models/Scan';

export function runAllSiteChecks(input: SiteCheckInput): {
  siteChecks: SiteCheckResult[];
  crawlSummary: CrawlSummaryDoc;
} {
  const duplicateTitles = checkDuplicateTitles(input);
  const duplicateDescriptions = checkDuplicateDescriptions(input);
  const brokenInternalLinks = checkBrokenInternalLinks(input);
  const orphanSitemapPages = checkOrphanSitemapPages(input);
  const sitemapUrlHealth = checkSitemapUrlHealth(input);

  const siteChecks = [
    brokenInternalLinks,
    duplicateTitles,
    duplicateDescriptions,
    sitemapUrlHealth,
    orphanSitemapPages,
  ];

  const partialReasonSet = new Set<CrawlLimitReason>();
  for (const r of input.limitsHit) {
    if (ALL_PARTIAL_REASONS.has(r)) partialReasonSet.add(r);
  }
  const uncheckedSitemapUrls = Math.max(0, input.sitemapUrlsFound - input.sitemapUrlsChecked);
  const unverifiablePages = input.pages.filter((p) => p.status === 'unverifiable').length;
  const jsSkippedPages = input.pages.filter((p) => p.jsRenderSkipped).length;
  if (unverifiablePages > 0) partialReasonSet.add('unverifiable_pages');
  if (jsSkippedPages > 0) partialReasonSet.add('max_playwright_pages');
  if ((input.urlTrapsStopped ?? 0) > 0) partialReasonSet.add('url_trap');

  const isPartial =
    partialReasonSet.size > 0 ||
    uncheckedSitemapUrls > 0 ||
    siteChecks.some((c) => c.isPartial);

  // Enforce mathematical invariant: Pages Checked can never exceed Pages Found.
  const pagesDiscovered = Math.max(input.pagesDiscovered ?? 0, input.pages.length);
  const pagesLeftOut = Math.max(0, pagesDiscovered - input.pages.length);
  const serverErrorPages = input.pages.filter(
    (p) => p.httpStatus !== null && p.httpStatus >= 500 && p.httpStatus < 600
  ).length;
  const sitemapFound = input.sitemapFound ?? input.sitemapUrlsFound > 0;

  const crawlSummary: CrawlSummaryDoc = {
    totalPages: input.pages.length,
    pagesDiscovered,
    pagesLeftOut,
    healthyPages: input.pages.filter((p) => p.status === 'ok').length,
    redirectPages: input.pages.filter((p) => p.status === 'redirect').length,
    failedPages: input.pages.filter((p) => p.status === 'failed').length,
    serverErrorPages,
    unverifiablePages,
    noindexPages: input.pages.filter((p) => p.isNoindex).length,
    robotsBlockedPages: input.pages.filter((p) => p.status === 'robots_blocked').length,
    jsSkippedPages,
    sitemapUrlsFound: input.sitemapUrlsFound,
    sitemapUrlsChecked: input.sitemapUrlsChecked,
    sitemapUrlsUnchecked: uncheckedSitemapUrls,
    sitemapFilesFetched: input.sitemapFilesFetched ?? 0,
    sitemapFound,
    sitemapErrors: input.sitemapErrors ?? [],
    externalLinksChecked: input.externalLinksChecked ?? 0,
    externalLinksUnchecked: input.externalLinksUnchecked ?? 0,
    duplicateTitleGroups: duplicateTitles.affectedCount,
    duplicateDescriptionGroups: duplicateDescriptions.affectedCount,
    brokenInternalLinks: brokenInternalLinks.affectedCount,
    possibleOrphanPages: orphanSitemapPages.affectedCount,
    sitemapIssues: sitemapUrlHealth.affectedCount,
    urlTrapsStopped: input.urlTrapsStopped ?? 0,
    urlTrapSamples: input.urlTrapSamples ?? [],
    isPartial,
    partialReasons: [...partialReasonSet],
  };

  return { siteChecks, crawlSummary };
}
