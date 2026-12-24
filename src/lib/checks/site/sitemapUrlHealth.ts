import { formatPartialReasons, type SiteCheckInput, type SiteCheckResult } from '@/lib/checks/site/types';
import type { CrawlLimitReason, SiteAffectedItemDoc } from '@/lib/models/Scan';

export function checkSitemapUrlHealth(input: SiteCheckInput): SiteCheckResult {
  const found = input.sitemapUrlsFound;
  const checked = input.sitemapUrlsChecked;
  const unchecked = Math.max(0, found - checked);

  const sitemapGaps = input.limitsHit.filter(
    (r): r is CrawlLimitReason =>
      r === 'max_sitemaps' ||
      r === 'max_sitemap_urls' ||
      r === 'max_pages' ||
      r === 'max_duration' ||
      r === 'robots_disallowed' ||
      r === 'cancelled' ||
      r === 'unverifiable_pages'
  );

  if (found === 0) {
    return {
      id: 'sitemap-url-health',
      label: 'Sitemap URL Health',
      category: 'crawlability',
      status: 'not_checked',
      severity: 'medium',
      isPartial: sitemapGaps.length > 0,
      summary: 'No sitemap URLs were found to check (0 of 0 checked).',
      evidence:
        sitemapGaps.length > 0
          ? `Sitemap discovery hit limit(s): ${formatPartialReasons(sitemapGaps)}.`
          : 'No same-host URLs were discovered in /sitemap.xml or robots.txt sitemaps.',
      howToFix: 'Publish a valid XML sitemap referencing canonical 200 OK URLs.',
      affectedCount: 0,
      affectedItems: [],
    };
  }

  const sitemapPages = input.pages.filter((page) => page.inSitemap);
  const affectedItems: SiteAffectedItemDoc[] = [];
  let unverifiableCount = 0;

  for (const page of sitemapPages) {
    const issues: string[] = [];
    if (page.status === 'robots_blocked') {
      issues.push('disallowed by robots.txt');
    } else if (page.status === 'unverifiable') {
      unverifiableCount += 1;
      issues.push(
        page.httpStatus !== null
          ? `could not verify (HTTP ${page.httpStatus})`
          : `could not verify (${page.error ?? 'timeout/network error'})`
      );
    } else if (page.status === 'failed') {
      issues.push(
        page.httpStatus !== null ? `failed with HTTP ${page.httpStatus}` : `failed (${page.error ?? 'fetch error'})`
      );
    }
    if (page.status === 'redirect' || page.redirectChain.length > 0) {
      const firstStatus = page.redirectChain[0]?.status ?? page.httpStatus ?? 301;
      issues.push(`redirects (HTTP ${firstStatus} → ${page.finalUrl ?? 'unknown'})`);
    }
    if (page.isNoindex) {
      issues.push('marked noindex');
    }

    if (issues.length > 0) {
      affectedItems.push({
        url: page.url,
        detail: issues.join('; '),
        relatedUrls: page.finalUrl && page.finalUrl !== page.url ? [page.finalUrl] : [],
      });
    }
  }

  const isPartial = unchecked > 0 || sitemapGaps.length > 0 || unverifiableCount > 0;
  const coverageLine = `Checked ${checked} of ${found} discovered sitemap URL(s)${unchecked > 0 ? ` (${unchecked} unchecked — status unknown)` : ''}.`;
  const gapNote =
    sitemapGaps.length > 0
      ? ` Sitemap/crawl gaps encountered: ${formatPartialReasons(sitemapGaps)}.`
      : '';

  if (affectedItems.length === 0) {
    if (isPartial) {
      return {
        id: 'sitemap-url-health',
        label: 'Sitemap URL Health',
        category: 'crawlability',
        status: 'warn',
        severity: 'medium',
        isPartial: true,
        summary: `No issues in the ${checked} checked sitemap URL(s), but ${unchecked} URL(s) were not checked (partial result).`,
        evidence: `${coverageLine} Unchecked URLs have unknown status and are not assumed healthy.${gapNote}`,
        howToFix:
          'Increase crawl limits or split audits by section to verify the remaining unchecked sitemap URLs.',
        affectedCount: 0,
        affectedItems: [],
      };
    }

    return {
      id: 'sitemap-url-health',
      label: 'Sitemap URL Health',
      category: 'crawlability',
      status: 'pass',
      severity: 'medium',
      isPartial: false,
      summary: `All ${checked} of ${found} sitemap URL(s) returned healthy, indexable responses.`,
      evidence: `${coverageLine} None redirected, failed, were blocked by robots.txt, or carried noindex.`,
      howToFix: 'No action needed.',
      affectedCount: 0,
      affectedItems: [],
    };
  }

  const hasConfirmedFailures = sitemapPages.some(
    (p) => p.status === 'failed' || p.status === 'robots_blocked'
  );
  const onlyUnverifiable =
    !hasConfirmedFailures &&
    sitemapPages.every(
      (p) => p.status !== 'redirect' && !p.isNoindex && p.redirectChain.length === 0
    );

  return {
    id: 'sitemap-url-health',
    label: 'Sitemap URL Health',
    category: 'crawlability',
    status: hasConfirmedFailures ? 'fail' : onlyUnverifiable ? 'not_checked' : 'warn',
    severity: 'medium',
    isPartial,
    summary: `Found ${affectedItems.length} sitemap URL item(s) across ${checked} of ${found} checked URL(s)${unchecked > 0 ? ` (${unchecked} unchecked)` : ''}.`,
    evidence: `${coverageLine} ${affectedItems.length} checked sitemap URL(s) redirect, fail, are blocked, could not be verified, or carry noindex.${isPartial ? ' Unchecked or unverifiable URLs are not assumed healthy.' : ''}${gapNote}`,
    howToFix:
      'Keep only canonical, indexable, 200 OK URLs in your XML sitemap. Remove noindex/broken URLs, update redirecting entries, and re-check any 403/429/5xx/timeout URLs.',
    affectedCount: affectedItems.length,
    affectedItems,
  };
}
