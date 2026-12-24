import type { SiteCheckInput, SiteCheckResult } from '@/lib/checks/site/types';
import type { SiteAffectedItemDoc } from '@/lib/models/Scan';

export function checkBrokenInternalLinks(input: SiteCheckInput): SiteCheckResult {
  const brokenLinkedPages = input.pages.filter(
    (page) => page.status === 'failed' && page.inboundLinks.length > 0
  );
  const unverifiableLinkedPages = input.pages.filter(
    (page) => page.status === 'unverifiable' && page.inboundLinks.length > 0
  );

  if (brokenLinkedPages.length === 0) {
    if (unverifiableLinkedPages.length > 0) {
      return {
        id: 'broken-internal-links',
        label: 'Broken Internal Links',
        category: 'links',
        status: 'not_checked',
        severity: 'high',
        isPartial: true,
        summary: `No confirmed broken internal links; ${unverifiableLinkedPages.length} internally linked URL(s) could not be verified.`,
        evidence: `${unverifiableLinkedPages.length} URL(s) returned HTTP 403/429/5xx or timed out ("could not verify" — excluded from scores and not marked broken).`,
        howToFix: 'Re-check those URLs manually or rescan later to confirm their status.',
        affectedCount: 0,
        affectedItems: [],
      };
    }

    return {
      id: 'broken-internal-links',
      label: 'Broken Internal Links',
      category: 'links',
      status: 'pass',
      severity: 'high',
      isPartial: false,
      summary: 'No broken internal links were found among the crawled pages.',
      evidence: `Checked ${input.pages.length} crawled page(s); no internally linked URLs failed.`,
      howToFix: 'No action needed.',
      affectedCount: 0,
      affectedItems: [],
    };
  }

  const affectedItems: SiteAffectedItemDoc[] = brokenLinkedPages.map((page) => ({
    url: page.url,
    detail:
      page.httpStatus !== null
        ? `Returned HTTP ${page.httpStatus} (linked from ${page.inboundLinks.length} page(s))`
        : `${page.error ?? 'Request failed'} (linked from ${page.inboundLinks.length} page(s))`,
    relatedUrls: page.inboundLinks,
  }));

  const unvNote =
    unverifiableLinkedPages.length > 0
      ? ` An additional ${unverifiableLinkedPages.length} URL(s) could not be verified (403/429/5xx/timeout) and are not counted as broken.`
      : '';

  return {
    id: 'broken-internal-links',
    label: 'Broken Internal Links',
    category: 'links',
    status: 'fail',
    severity: 'high',
    isPartial: unverifiableLinkedPages.length > 0,
    summary: `Found ${brokenLinkedPages.length} confirmed broken internal URL(s) linked from other pages.`,
    evidence: `${brokenLinkedPages.length} internal target(s) returned 4xx errors; referring pages are listed under each affected URL.${unvNote}`,
    howToFix:
      'Update or remove the links on each referring page so internal navigation points to live 200 OK destinations, or add a 301 redirect if the page moved.',
    affectedCount: brokenLinkedPages.length,
    affectedItems,
  };
}
