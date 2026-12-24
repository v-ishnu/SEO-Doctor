import type { SiteCheckInput, SiteCheckResult } from '@/lib/checks/site/types';
import type { SiteAffectedItemDoc } from '@/lib/models/Scan';

function normalizeTextKey(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function checkDuplicateTitles(input: SiteCheckInput): SiteCheckResult {
  const eligible = input.pages.filter(
    (page) =>
      page.status === 'ok' &&
      !page.jsRenderSkipped &&
      !page.isNoindex &&
      !page.canonicalizedElsewhere &&
      page.title !== null &&
      page.title.trim().length > 0
  );

  const groups = new Map<string, { display: string; urls: string[] }>();
  for (const page of eligible) {
    const raw = page.title ?? '';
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
      id: 'duplicate-titles',
      label: 'Duplicate Title Tags',
      category: 'on-page',
      status: 'not_checked',
      severity: 'high',
      isPartial: false,
      summary: 'No indexable, self-canonical pages with titles were available to compare.',
      evidence: 'Skipped duplicate comparison because no eligible pages were crawled.',
      howToFix: 'Ensure pages return HTTP 200 HTML with <title> tags and are allowed to be crawled.',
      affectedCount: 0,
      affectedItems: [],
    };
  }

  if (duplicates.length === 0) {
    return {
      id: 'duplicate-titles',
      label: 'Duplicate Title Tags',
      category: 'on-page',
      status: 'pass',
      severity: 'high',
      isPartial: false,
      summary: `No duplicate titles found across ${eligible.length} eligible indexable page(s).`,
      evidence: `Compared ${eligible.length} indexable, non-canonicalized-elsewhere page(s); all titles are unique.`,
      howToFix: 'No action needed.',
      affectedCount: 0,
      affectedItems: [],
    };
  }

  const affectedItems: SiteAffectedItemDoc[] = duplicates.map((group) => ({
    url: group.urls[0] ?? '',
    detail: `Shared by ${group.urls.length} pages: "${group.display}"`,
    relatedUrls: group.urls,
  }));

  return {
    id: 'duplicate-titles',
    label: 'Duplicate Title Tags',
    category: 'on-page',
    status: 'warn',
    severity: 'high',
    isPartial: false,
    summary: `Found ${duplicates.length} duplicate title group(s) across ${eligible.length} eligible page(s).`,
    evidence: `${duplicates.reduce((acc, g) => acc + g.urls.length, 0)} indexable page(s) share duplicate titles (noindex, canonicalized-elsewhere, and JS-skipped pages were excluded).`,
    howToFix:
      'Give each indexable page a unique, descriptive <title> reflecting its specific topic. If pages intentionally mirror one another, use canonical tags or noindex where appropriate.',
    affectedCount: duplicates.length,
    affectedItems,
  };
}
