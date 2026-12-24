import type { SiteCheckInput, SiteCheckResult } from '@/lib/checks/site/types';
import type { SiteAffectedItemDoc } from '@/lib/models/Scan';

function normalizeTextKey(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function checkDuplicateDescriptions(input: SiteCheckInput): SiteCheckResult {
  const eligible = input.pages.filter(
    (page) =>
      page.status === 'ok' &&
      !page.jsRenderSkipped &&
      !page.isNoindex &&
      !page.canonicalizedElsewhere &&
      page.metaDescription !== null &&
      page.metaDescription.trim().length > 0
  );

  const groups = new Map<string, { display: string; urls: string[] }>();
  for (const page of eligible) {
    const raw = page.metaDescription ?? '';
    const key = normalizeTextKey(raw);
    if (!key) continue;
    let group = groups.get(key);
    if (!group) {
      group = { display: raw.trim(), urls: [] };
      groups.set(key, group);
    }
    group.urls.push(page.finalUrl ?? page.url);
  }

  const duplicates = [...groups.values()].filter((g) => g.urls.length > 1);
  if (eligible.length === 0) {
    return {
      id: 'duplicate-descriptions',
      label: 'Duplicate Meta Descriptions',
      category: 'on-page',
      status: 'not_checked',
      severity: 'medium',
      isPartial: false,
      summary: 'No indexable, self-canonical pages with meta descriptions were available to compare.',
      evidence: 'Skipped duplicate comparison because no eligible pages had meta descriptions.',
      howToFix: 'Add concise, unique meta descriptions to indexable pages.',
      affectedCount: 0,
      affectedItems: [],
    };
  }

  if (duplicates.length === 0) {
    return {
      id: 'duplicate-descriptions',
      label: 'Duplicate Meta Descriptions',
      category: 'on-page',
      status: 'pass',
      severity: 'medium',
      isPartial: false,
      summary: `No duplicate meta descriptions found across ${eligible.length} eligible indexable page(s).`,
      evidence: `Compared ${eligible.length} indexable, non-canonicalized-elsewhere page(s); all descriptions are unique.`,
      howToFix: 'No action needed.',
      affectedCount: 0,
      affectedItems: [],
    };
  }

  const affectedItems: SiteAffectedItemDoc[] = duplicates.map((group) => ({
    url: group.urls[0] ?? '',
    detail: `Shared by ${group.urls.length} pages: "${group.display.slice(0, 120)}${group.display.length > 120 ? '…' : ''}"`,
    relatedUrls: group.urls,
  }));

  return {
    id: 'duplicate-descriptions',
    label: 'Duplicate Meta Descriptions',
    category: 'on-page',
    status: 'warn',
    severity: 'medium',
    isPartial: false,
    summary: `Found ${duplicates.length} duplicate meta description group(s) across ${eligible.length} eligible page(s).`,
    evidence: `${duplicates.reduce((acc, g) => acc + g.urls.length, 0)} indexable page(s) share identical meta descriptions (noindex, canonicalized-elsewhere, and JS-skipped pages were excluded).`,
    howToFix:
      'Write unique meta descriptions summarizing what sets each indexable page apart rather than reusing boilerplate text site-wide.',
    affectedCount: duplicates.length,
    affectedItems,
  };
}
