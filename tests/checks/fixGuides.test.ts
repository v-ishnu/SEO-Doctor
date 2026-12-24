import { describe, expect, it } from 'vitest';
import { getStaticFixGuide, STATIC_FIX_GUIDES } from '@/lib/checks/fixGuides';
import { CHECK_METADATA } from '@/lib/checks/metadata';

const SITE_CHECK_IDS = [
  'broken-internal-links',
  'duplicate-titles',
  'duplicate-descriptions',
  'sitemap-url-health',
  'orphan-sitemap-pages',
];

describe('static fix guides (no AI calls)', () => {
  it('provides cause and WordPress/Next.js/HTML steps for every page and site check', () => {
    const allIds = [...Object.keys(CHECK_METADATA), ...SITE_CHECK_IDS];
    for (const id of allIds) {
      const guide = STATIC_FIX_GUIDES[id];
      expect(guide, `missing static fix guide for "${id}"`).toBeDefined();
      expect(guide!.likelyCause.length).toBeGreaterThan(10);
      expect(guide!.steps.wordpress.length).toBeGreaterThan(0);
      expect(guide!.steps.nextjs.length).toBeGreaterThan(0);
      expect(guide!.steps.html.length).toBeGreaterThan(0);
    }
  });

  it('returns a safe fallback guide for unknown check IDs', () => {
    const fallback = getStaticFixGuide('unknown-custom-check');
    expect(fallback.likelyCause.length).toBeGreaterThan(0);
    expect(fallback.steps.wordpress.length).toBeGreaterThan(0);
    expect(fallback.steps.nextjs.length).toBeGreaterThan(0);
    expect(fallback.steps.html.length).toBeGreaterThan(0);
  });
});
