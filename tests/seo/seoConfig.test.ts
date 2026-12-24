import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import robots from '@/app/robots';
import sitemap from '@/app/sitemap';
import { SEO_GUIDES } from '@/lib/seo/guidesCatalog';
import {
  buildArticleJsonLd,
  buildBreadcrumbJsonLd,
  buildOrganizationJsonLd,
  buildSoftwareApplicationJsonLd,
  buildWebSiteJsonLd,
} from '@/lib/seo/siteConfig';
import { SEO_TOOLS } from '@/lib/seo/toolsCatalog';

describe('SEO Doctor technical SEO, metadata, sitemap, robots, and structured data', () => {
  it('configures robots.txt to allow public pages and disallow private/app paths', () => {
    const prev = process.env.NEXT_PUBLIC_SITE_URL;
    process.env.NEXT_PUBLIC_SITE_URL = 'https://seodoctor.example.com';
    try {
      const r = robots();
      expect(r.sitemap).toBe('https://seodoctor.example.com/sitemap.xml');
      const rule = Array.isArray(r.rules) ? r.rules[0] : r.rules;
      expect(rule?.disallow).toEqual(expect.arrayContaining(['/api/', '/scans/', '/billing/']));
      expect(rule?.allow).toEqual(expect.arrayContaining(['/', '/tools', '/guides']));
    } finally {
      if (prev === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
      else process.env.NEXT_PUBLIC_SITE_URL = prev;
    }
  });

  it('generates a clean XML sitemap containing only unique canonical public URLs', () => {
    const prev = process.env.NEXT_PUBLIC_SITE_URL;
    process.env.NEXT_PUBLIC_SITE_URL = 'https://seodoctor.example.com';
    try {
      const entries = sitemap();
      const urls = entries.map((e) => e.url);
      expect(new Set(urls).size).toBe(urls.length);
      expect(urls).toContain('https://seodoctor.example.com/');
      expect(urls).toContain('https://seodoctor.example.com/tools');
      expect(urls).toContain('https://seodoctor.example.com/guides');

      for (const u of urls) {
        expect(u).not.toMatch(/\/(api|scans|billing)(\/|$)/);
        expect(u).not.toContain('?');
        expect(u).not.toContain('#');
      }
      expect(urls.length).toBe(3 + SEO_TOOLS.length + SEO_GUIDES.length);
    } finally {
      if (prev === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
      else process.env.NEXT_PUBLIC_SITE_URL = prev;
    }
  });

  it('gives every tool landing page unique titles, descriptions, steps, examples, and FAQs', () => {
    const titles = new Set(SEO_TOOLS.map((t) => t.seoTitle));
    const descs = new Set(SEO_TOOLS.map((t) => t.metaDescription));
    expect(titles.size).toBe(SEO_TOOLS.length);
    expect(descs.size).toBe(SEO_TOOLS.length);

    for (const tool of SEO_TOOLS) {
      expect(tool.h1.length).toBeGreaterThan(5);
      expect(tool.steps.length).toBeGreaterThanOrEqual(3);
      expect(tool.metrics.length).toBeGreaterThanOrEqual(1);
      expect(tool.faqs.length).toBeGreaterThanOrEqual(1);
      expect(tool.seoTitle).toContain('SEO Doctor');
      expect(tool.seoTitle.toLowerCase()).not.toContain('drdebuggers');
      expect(tool.metaDescription.toLowerCase()).not.toContain('drdebuggers');
      expect(tool.metaDescription.toLowerCase()).not.toContain('guaranteed');
    }
  });

  it('gives every guide unique titles, descriptions, and structured sections', () => {
    const titles = new Set(SEO_GUIDES.map((g) => g.seoTitle));
    const descs = new Set(SEO_GUIDES.map((g) => g.metaDescription));
    expect(titles.size).toBe(SEO_GUIDES.length);
    expect(descs.size).toBe(SEO_GUIDES.length);

    for (const guide of SEO_GUIDES) {
      expect(guide.sections.length).toBeGreaterThanOrEqual(3);
      expect(guide.seoTitle).toContain('SEO Doctor');
      expect(guide.metaDescription.toLowerCase()).not.toContain('guaranteed');
    }
  });

  it('builds valid JSON-LD schemas with no fake ratings, reviews, or prices', () => {
    const prev = process.env.NEXT_PUBLIC_SITE_URL;
    process.env.NEXT_PUBLIC_SITE_URL = 'https://seodoctor.example.com';
    try {
      const blocks = [
        buildOrganizationJsonLd(),
        buildWebSiteJsonLd(),
        buildSoftwareApplicationJsonLd({
          name: 'SEO Doctor',
          description: 'Technical SEO audit platform.',
          path: '/',
        }),
        buildBreadcrumbJsonLd([
          { name: 'Home', path: '/' },
          { name: 'Tools', path: '/tools' },
        ]),
        buildArticleJsonLd({
          headline: 'How to audit a website',
          description: 'Step-by-step audit guide.',
          path: '/guides/how-to-perform-a-website-seo-audit',
          datePublished: '2026-12-24',
          dateModified: '2026-12-24',
        }),
      ];

      for (const block of blocks) {
        const serialized = JSON.stringify(block);
        expect(serialized).not.toContain('aggregateRating');
        expect(serialized).not.toContain('"review"');
        expect(serialized).not.toContain('"offers"');
        expect(serialized.toLowerCase()).not.toContain('drdebuggers');
      }
    } finally {
      if (prev === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
      else process.env.NEXT_PUBLIC_SITE_URL = prev;
    }
  });

  it('contains zero DrDebuggers references in src/app, src/components, src/lib/seo, and public/', () => {
    const roots = ['src/app', 'src/components', 'src/lib/seo', 'public'];
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|tsx|css|svg|webmanifest|json)$/.test(entry.name)) {
          const text = fs.readFileSync(full, 'utf8');
          if (/dr\.?\s*debuggers/i.test(text)) hits.push(full);
        }
      }
    };
    for (const root of roots) walk(path.join(process.cwd(), root));
    expect(hits).toEqual([]);
  });
});
