import { describe, expect, it } from 'vitest';
import { calculateSiteHealthScore } from '@/lib/scoring/siteHealthScore';

describe('calculateSiteHealthScore (70/30 formula)', () => {
  it('computes round(0.70 * avgPageScore + 0.30 * siteChecksScore)', () => {
    const result = calculateSiteHealthScore({
      pageScores: [80, 100, null], // avg = 90 across 2 scored pages
      siteChecks: [
        {
          id: 'broken-internal-links',
          label: 'Broken Internal Links',
          category: 'links',
          status: 'pass', // weight 3 -> 3
          severity: 'high',
          isPartial: false,
          summary: '',
          evidence: '',
          howToFix: '',
          affectedCount: 0,
          affectedItems: [],
        },
        {
          id: 'duplicate-titles',
          label: 'Duplicate Title Tags',
          category: 'on-page',
          status: 'fail', // weight 3 -> 0
          severity: 'high',
          isPartial: false,
          summary: '',
          evidence: '',
          howToFix: '',
          affectedCount: 1,
          affectedItems: [],
        },
        {
          id: 'orphan-sitemap-pages',
          label: 'Orphans',
          category: 'crawlability',
          status: 'not_checked', // excluded
          severity: 'medium',
          isPartial: true,
          summary: '',
          evidence: '',
          howToFix: '',
          affectedCount: 0,
          affectedItems: [],
        },
      ],
      isPartial: true,
    });

    // siteChecksScore = 3/6 = 50; combined = round(0.7 * 90 + 0.3 * 50) = round(63 + 15) = 78
    expect(result.breakdown.avgPageScore).toBe(90);
    expect(result.breakdown.siteChecksScore).toBe(50);
    expect(result.breakdown.pagesScored).toBe(2);
    expect(result.breakdown.isPartial).toBe(true);
    expect(result.siteHealthScore).toBe(78);
  });

  it('returns null when neither component is scorable', () => {
    const result = calculateSiteHealthScore({
      pageScores: [null],
      siteChecks: [],
      isPartial: true,
    });
    expect(result.siteHealthScore).toBeNull();
  });
});
