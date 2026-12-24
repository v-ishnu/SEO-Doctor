import { describe, expect, it } from 'vitest';
import { runAllChecks } from '@/lib/checks';
import { CHECK_METADATA } from '@/lib/checks/metadata';
import { makeContext } from './helpers';

const REQUIRED_IDS = [
  'https',
  'status-code',
  'redirects',
  'title',
  'meta-description',
  'headings',
  'image-alt',
  'canonical',
  'noindex',
  'robots-txt',
  'sitemap',
  'open-graph',
  'structured-data',
  'viewport',
  'broken-links',
];

describe('check registry contract', () => {
  it('runs all 15 checks returning strictly the required fields and fixed severity', async () => {
    const emptyResults = await runAllChecks(
      makeContext({
        finalUrl: null,
        httpStatus: null,
        html: null,
        robots: null,
        sitemap: null,
      })
    );

    expect(emptyResults).toHaveLength(15);
    expect(emptyResults.map((r) => r.id).sort()).toEqual([...REQUIRED_IDS].sort());

    const populatedResults = await runAllChecks(
      makeContext({
        finalUrl: 'https://example.com/',
        httpStatus: 200,
        html: `<html><head>
          <title>SEO Doctor Sample Audit Page</title>
          <meta name="description" content="A complete sample HTML document used to verify every single check contract in SEO Doctor Phase 1.">
          <meta name="viewport" content="width=device-width, initial-scale=1">
          <link rel="canonical" href="https://example.com/">
          <meta property="og:title" content="SEO Doctor">
          <meta property="og:description" content="Sample">
          <meta property="og:image" content="https://example.com/og.png">
          <meta property="og:url" content="https://example.com/">
          <script type="application/ld+json">{"@context":"https://schema.org","@type":"WebPage"}</script>
        </head><body><h1>Hello World</h1><img src="/logo.png" alt="Logo"></body></html>`,
        robots: {
          checked: true,
          url: 'https://example.com/robots.txt',
          found: true,
          status: 200,
          allowedForTarget: true,
          crawlDelayMs: null,
          sitemapUrls: ['https://example.com/sitemap.xml'],
          rawText: 'User-agent: *\nAllow: /',
          error: null,
          isAllowed: () => true,
        },
        sitemap: {
          checked: true,
          found: true,
          url: 'https://example.com/sitemap.xml',
          source: 'robots_txt',
          status: 200,
          urlCount: 3,
          isIndex: false,
          validXml: true,
          error: null,
        },
        linkChecker: async (url) => ({ url, status: 200, ok: true }),
      })
    );

    const byIdEmpty = new Map(emptyResults.map((r) => [r.id, r]));
    for (const res of populatedResults) {
      expect(Object.keys(res).sort()).toEqual([
        'category',
        'evidence',
        'howToFix',
        'id',
        'severity',
        'status',
      ]);
      expect(res.severity).toBe(CHECK_METADATA[res.id]?.severity);
      expect(res.severity).toBe(byIdEmpty.get(res.id)?.severity);
    }
  });
});
