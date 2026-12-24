import { describe, expect, it } from 'vitest';
import { CHECK_METADATA } from '@/lib/checks/metadata';
import type { CheckResult } from '@/lib/checks/types';
import { calculateScores } from '@/lib/scoring/calculateScore';

describe('calculateScores', () => {
  it('uses fixed severity weights and excludes not_checked from the denominator', () => {
    const checks: CheckResult[] = [
      // critical (weight 4) pass -> 4 / 4
      {
        id: 'https',
        category: 'security',
        status: 'pass',
        severity: CHECK_METADATA.https!.severity,
        evidence: 'ok',
        howToFix: 'none',
      },
      // critical (weight 4) fail -> 0 / 4
      {
        id: 'status-code',
        category: 'crawlability',
        status: 'fail',
        severity: 'low', // Even if caller passed wrong severity, fixed weight (critical=4) applies
        evidence: '500',
        howToFix: 'fix',
      },
      // high (weight 3) not_checked -> excluded from score
      {
        id: 'title',
        category: 'on-page',
        status: 'not_checked',
        severity: CHECK_METADATA.title!.severity,
        evidence: 'skipped',
        howToFix: 'retry',
      },
    ];

    const summary = calculateScores(checks);
    // 4 earned out of 8 total (4 + 4); title excluded
    expect(summary.overallScore).toBe(50);

    const onPage = summary.categoryScores.find((c) => c.category === 'on-page');
    expect(onPage).toEqual({
      category: 'on-page',
      score: null,
      passCount: 0,
      warnCount: 0,
      failCount: 0,
      notCheckedCount: 1,
    });
  });

  it('returns null overallScore when every check is not_checked', () => {
    const summary = calculateScores([
      {
        id: 'https',
        category: 'security',
        status: 'not_checked',
        severity: 'critical',
        evidence: 'none',
        howToFix: 'none',
      },
    ]);
    expect(summary.overallScore).toBeNull();
  });
});
