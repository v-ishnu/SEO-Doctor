import { SEVERITY_WEIGHTS } from '@/lib/checks/metadata';
import type { SiteCheckResultDoc, SiteHealthBreakdownDoc } from '@/lib/models/Scan';

/**
 * SEO Doctor Site Health Score Formula (our own diagnostic measure — not a Google score):
 *
 *   1. avgPageScore    = mean of non-null `pageScore` values across crawled pages
 *                        (each page excludes `not_checked` checks, including 403/429/5xx/timeouts).
 *   2. siteChecksScore = severity-weighted score across site-wide checks
 *                        (pass = 1.0, warn = 0.5, fail = 0.0; `not_checked` excluded).
 *   3. siteHealthScore = round(0.70 * avgPageScore + 0.30 * siteChecksScore)
 *                        If only one component is available, that component is used directly.
 *                        If neither is available, returns null.
 */
export function calculateSiteHealthScore(params: {
  pageScores: Array<number | null>;
  siteChecks: SiteCheckResultDoc[];
  isPartial: boolean;
}): {
  siteHealthScore: number | null;
  breakdown: SiteHealthBreakdownDoc;
} {
  const validPageScores = params.pageScores.filter(
    (score): score is number => typeof score === 'number' && Number.isFinite(score)
  );

  const avgPageScore =
    validPageScores.length > 0
      ? Math.round(
          validPageScores.reduce((sum, value) => sum + value, 0) / validPageScores.length
        )
      : null;

  let weightedEarned = 0;
  let totalWeight = 0;
  for (const check of params.siteChecks) {
    if (check.status === 'not_checked') continue;
    const weight = SEVERITY_WEIGHTS[check.severity];
    if (weight <= 0) continue;
    const factor = check.status === 'pass' ? 1 : check.status === 'warn' ? 0.5 : 0;
    weightedEarned += factor * weight;
    totalWeight += weight;
  }

  const siteChecksScore = totalWeight > 0 ? Math.round((weightedEarned / totalWeight) * 100) : null;

  let siteHealthScore: number | null = null;
  if (avgPageScore !== null && siteChecksScore !== null) {
    siteHealthScore = Math.round(0.7 * avgPageScore + 0.3 * siteChecksScore);
  } else if (avgPageScore !== null) {
    siteHealthScore = avgPageScore;
  } else if (siteChecksScore !== null) {
    siteHealthScore = siteChecksScore;
  }

  return {
    siteHealthScore,
    breakdown: {
      avgPageScore,
      siteChecksScore,
      pagesScored: validPageScores.length,
      isPartial: params.isPartial,
    },
  };
}
