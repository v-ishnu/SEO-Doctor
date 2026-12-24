import { CHECK_METADATA, SEVERITY_WEIGHTS } from '@/lib/checks/metadata';
import type { CheckCategory, CheckResult } from '@/lib/checks/types';
import type { CategoryScoreDoc } from '@/lib/models/Scan';

export interface ScoreSummary {
  overallScore: number | null;
  categoryScores: CategoryScoreDoc[];
}

function statusScoreFactor(status: CheckResult['status']): number | null {
  switch (status) {
    case 'pass':
      return 1;
    case 'warn':
      return 0.5;
    case 'fail':
      return 0;
    case 'not_checked':
      // Excluded from denominator so unrunnable checks never distort the score.
      return null;
  }
}

/**
 * Computes deterministic overall (0–100) and per-category scores using each
 * check's fixed severity weight from CHECK_METADATA (identical whether pass or fail).
 * Checks with status "not_checked" are excluded from the score denominator.
 */
export function calculateScores(checks: CheckResult[]): ScoreSummary {
  let totalWeightedEarned = 0;
  let totalWeight = 0;

  const categoryBuckets = new Map<
    CheckCategory,
    {
      weightedEarned: number;
      weight: number;
      passCount: number;
      warnCount: number;
      failCount: number;
      notCheckedCount: number;
    }
  >();

  for (const check of checks) {
    let bucket = categoryBuckets.get(check.category);
    if (!bucket) {
      bucket = {
        weightedEarned: 0,
        weight: 0,
        passCount: 0,
        warnCount: 0,
        failCount: 0,
        notCheckedCount: 0,
      };
      categoryBuckets.set(check.category, bucket);
    }

    if (check.status === 'pass') bucket.passCount += 1;
    else if (check.status === 'warn') bucket.warnCount += 1;
    else if (check.status === 'fail') bucket.failCount += 1;
    else bucket.notCheckedCount += 1;

    const factor = statusScoreFactor(check.status);
    if (factor === null) continue;

    // Use the fixed severity weight defined in CHECK_METADATA so severity cannot shift with outcome.
    const fixedSeverity = CHECK_METADATA[check.id]?.severity ?? check.severity;
    const weight = SEVERITY_WEIGHTS[fixedSeverity];
    if (weight <= 0) continue;

    bucket.weightedEarned += factor * weight;
    bucket.weight += weight;
    totalWeightedEarned += factor * weight;
    totalWeight += weight;
  }

  const categoryScores: CategoryScoreDoc[] = [...categoryBuckets.entries()]
    .map(([category, bucket]) => ({
      category,
      score: bucket.weight > 0 ? Math.round((bucket.weightedEarned / bucket.weight) * 100) : null,
      passCount: bucket.passCount,
      warnCount: bucket.warnCount,
      failCount: bucket.failCount,
      notCheckedCount: bucket.notCheckedCount,
    }))
    .sort((a, b) => a.category.localeCompare(b.category));

  const overallScore = totalWeight > 0 ? Math.round((totalWeightedEarned / totalWeight) * 100) : null;

  return {
    overallScore,
    categoryScores,
  };
}
