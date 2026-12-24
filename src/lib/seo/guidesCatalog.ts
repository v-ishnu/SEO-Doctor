export interface GuideSection {
  heading: string;
  paragraphs: string[];
  bullets?: string[];
  code?: string;
}

export interface SeoGuide {
  slug: string;
  title: string;
  seoTitle: string;
  metaDescription: string;
  category: string;
  readingTime: string;
  datePublished: string;
  dateModified: string;
  excerpt: string;
  sections: GuideSection[];
  relatedToolSlugs: string[];
  relatedGuideSlugs: string[];
}

export const SEO_GUIDES: SeoGuide[] = [
  {
    slug: 'how-to-perform-a-website-seo-audit',
    title: 'How to Perform a Technical Website SEO Audit',
    seoTitle: 'How to Perform a Website SEO Audit (Step-by-Step Guide) | SEO Doctor',
    metaDescription:
      'A practical checklist for auditing crawlability, indexing, HTTPS, metadata, headings, broken links, sitemaps, and Core Web Vitals—starting with high-severity issues first.',
    category: 'Technical SEO',
    readingTime: '6 min read',
    datePublished: '2026-12-24',
    dateModified: '2026-12-24',
    excerpt:
      'Walk through a structured, evidence-first website SEO audit: confirm crawlability and indexing, fix template-wide issues first, and verify performance honestly.',
    sections: [
      {
        heading: '1. Confirm crawlability and HTTP health first',
        paragraphs: [
          'Before rewriting copy or tweaking titles, verify that search engines can actually reach and index your important pages. A healthy 2xx status code over HTTPS, an accurate robots.txt file, and no accidental noindex directives are foundational.',
          'Check both HTML meta robots tags and HTTP response headers (X-Robots-Tag). CDN rules and staging configs often inject noindex headers without modifying page templates.',
        ],
        bullets: [
          'Verify your primary pages return HTTP 200 over HTTPS without unnecessary redirect chains.',
          'Confirm robots.txt allows public pages while blocking private API, account, and billing routes.',
          'Ensure noindex is only used on private, transactional, or intentionally excluded URLs.',
        ],
      },
      {
        heading: '2. Audit your XML sitemap and internal links',
        paragraphs: [
          'Your XML sitemap should list only canonical, indexable, HTTP 200 URLs. When a sitemap lists redirects, 404s, or noindex pages, crawlers receive conflicting signals.',
          'Compare sitemap URLs against discovered internal links to identify possible orphan pages—content listed in the sitemap that has no visible internal link path from the rest of your site.',
        ],
      },
      {
        heading: '3. Fix shared template issues before individual pages',
        paragraphs: [
          'If 40 pages share a missing canonical tag, duplicate title, or misplaced viewport tag, editing pages one by one wastes hours. Grouping issues by severity and check ID reveals root causes inside shared layouts, theme headers, or SEO plugin defaults.',
        ],
      },
      {
        heading: '4. Separate real-user vitals from synthetic lab data',
        paragraphs: [
          'Use CrUX real-user field metrics (LCP, INP, CLS) when available to judge actual visitor experience. Use PageSpeed Insights lab runs (LCP, CLS, TBT) for repeatable debugging—and never treat lab TBT as field INP.',
        ],
      },
      {
        heading: '5. Re-verify after deploying fixes',
        paragraphs: [
          'After deploying updates, re-run affected checks, validate eligible JSON-LD in Google’s Rich Results Test, and inspect key URLs in Google Search Console. Technical improvements strengthen crawlability and usability, though ranking changes are never guaranteed.',
        ],
      },
    ],
    relatedToolSlugs: ['website-seo-checker', 'xml-sitemap-checker', 'meta-tag-analyzer'],
    relatedGuideSlugs: ['how-to-fix-technical-seo-issues', 'how-to-check-meta-tags'],
  },
  {
    slug: 'how-to-check-meta-tags',
    title: 'How to Check and Optimize Website Meta Tags',
    seoTitle: 'How to Check Website Meta Tags (Title, Description, Canonical & OG) | SEO Doctor',
    metaDescription:
      'Learn how to inspect title tags, meta descriptions, canonical URLs, noindex directives, and Open Graph tags to prevent duplicates and improve snippet clarity.',
    category: 'On-Page SEO',
    readingTime: '5 min read',
    datePublished: '2026-12-24',
    dateModified: '2026-12-24',
    excerpt:
      'A focused guide to auditing every essential tag inside <head>—without keyword stuffing or duplicate template metadata.',
    sections: [
      {
        heading: 'Write unique, descriptive title tags',
        paragraphs: [
          'Every indexable page should have a concise, unique <title> matching its primary intent. Put the main subject near the front and keep branding consistent at the end.',
          'Avoid repeating identical boilerplate titles across tool pages, category pages, or blog posts.',
        ],
      },
      {
        heading: 'Use meta descriptions as clear summaries',
        paragraphs: [
          'Meta descriptions do not directly determine rankings, but a clear, accurate summary helps readers decide whether your result answers their question. Avoid copying the same description across dozens of URLs.',
        ],
      },
      {
        heading: 'Set canonical URLs consistently',
        paragraphs: [
          'Use self-referencing absolute canonical URLs on every indexable page so query parameters, tracking tags, or trailing-slash variations do not create duplicate versions.',
        ],
        code: '<link rel="canonical" href="https://example.com/tools/meta-tag-analyzer" />',
      },
      {
        heading: 'Complete Open Graph metadata for social sharing',
        paragraphs: [
          'When links are shared in Slack, LinkedIn, X, or messaging apps, platforms read og:title, og:description, og:url, and og:image. Always provide an absolute image URL sized cleanly (e.g., 1200×630).',
        ],
      },
    ],
    relatedToolSlugs: ['meta-tag-analyzer', 'structured-data-checker', 'heading-and-alt-text-checker'],
    relatedGuideSlugs: ['how-to-perform-a-website-seo-audit', 'how-to-fix-technical-seo-issues'],
  },
  {
    slug: 'how-to-optimize-robots-txt-and-xml-sitemaps',
    title: 'How to Optimize robots.txt and XML Sitemaps',
    seoTitle: 'How to Optimize robots.txt & XML Sitemaps for Crawlability | SEO Doctor',
    metaDescription:
      'Practical rules for clean robots.txt files and XML sitemaps: allow public content, disallow private routes, link your sitemap, and remove redirecting or noindex URLs.',
    category: 'Crawlability',
    readingTime: '5 min read',
    datePublished: '2026-12-24',
    dateModified: '2026-12-24',
    excerpt:
      'Keep search engine crawlers focused on your valuable canonical URLs by aligning robots.txt rules with a clean, up-to-date XML sitemap.',
    sections: [
      {
        heading: 'Keep robots.txt simple and explicit',
        paragraphs: [
          'robots.txt tells crawlers which paths they may or may not request. Allow all public pages, tools, and guides while disallowing API endpoints, private dashboards, and transactional routes.',
        ],
        code: `User-agent: *
Allow: /
Disallow: /api/
Disallow: /scans/
Disallow: /billing/

Sitemap: https://example.com/sitemap.xml`,
      },
      {
        heading: 'Do not confuse robots.txt with noindex',
        paragraphs: [
          'If a URL is blocked in robots.txt, crawlers cannot fetch it to read a <meta name="robots" content="noindex"> tag. For private data, require authentication. For public pages you want excluded from search results, allow crawling and emit noindex instead.',
        ],
      },
      {
        heading: 'Maintain a canonical-only XML sitemap',
        paragraphs: [
          'Generate your sitemap automatically from real routes or database records so every URL returns HTTP 200, is canonical, and is indexable. Exclude query-parameter variants, redirects, and 404s.',
        ],
        bullets: [
          'Reference your sitemap URL inside robots.txt.',
          'Submit /sitemap.xml directly in Google Search Console.',
          'Fix possible orphan pages by adding contextual internal links from category hubs or related guides.',
        ],
      },
    ],
    relatedToolSlugs: ['robots-txt-checker', 'xml-sitemap-checker', 'broken-link-checker'],
    relatedGuideSlugs: ['how-to-perform-a-website-seo-audit', 'how-to-fix-technical-seo-issues'],
  },
  {
    slug: 'how-to-fix-technical-seo-issues',
    title: 'How to Identify and Fix Common Technical SEO Problems',
    seoTitle: 'How to Identify & Fix Technical SEO Problems | SEO Doctor',
    metaDescription:
      'Prioritize and resolve common technical SEO issues: broken internal links, redirect chains, duplicate titles, missing canonicals, misplaced viewport tags, and invalid JSON-LD.',
    category: 'Technical SEO',
    readingTime: '6 min read',
    datePublished: '2026-12-24',
    dateModified: '2026-12-24',
    excerpt:
      'A triage framework for fixing technical issues by severity and blast radius instead of chasing minor cosmetic warnings.',
    sections: [
      {
        heading: 'Prioritize by severity and affected page count',
        paragraphs: [
          'Start with critical blockers (HTTP errors, non-HTTPS URLs, accidental noindex) before tackling high-severity issues (missing titles, broken internal links, canonical mismatches) and lower-severity improvements (Open Graph tweaks).',
        ],
      },
      {
        heading: 'Eliminate redirect chains and broken internal links',
        paragraphs: [
          'Every time a URL changes, update internal navigation, footers, and in-body links to point straight to the final HTTP 200 URL. Redirects are great for external backlinks, but internal links should avoid extra hops.',
        ],
      },
      {
        heading: 'Check HTML head validity for mobile viewport tags',
        paragraphs: [
          'In HTML5, block elements like <header> or stray text inside <head> force browsers to close <head> prematurely. Move layout elements into <body> so <meta name="viewport"> stays inside <head>.',
        ],
      },
      {
        heading: 'Validate JSON-LD with verified facts only',
        paragraphs: [
          'Check for trailing commas, unescaped quotes, and missing @context or @type fields. Never populate ratings, reviews, or prices that do not visibly exist on the page.',
        ],
      },
    ],
    relatedToolSlugs: [
      'website-seo-checker',
      'broken-link-checker',
      'mobile-viewport-checker',
      'structured-data-checker',
    ],
    relatedGuideSlugs: [
      'how-to-perform-a-website-seo-audit',
      'understanding-core-web-vitals-field-vs-lab',
    ],
  },
  {
    slug: 'understanding-core-web-vitals-field-vs-lab',
    title: 'Understanding Core Web Vitals: Field Data (CrUX) vs. Lab Data (PageSpeed)',
    seoTitle: 'Core Web Vitals Explained: CrUX Field Data vs PageSpeed Lab | SEO Doctor',
    metaDescription:
      'Understand the difference between CrUX real-user field metrics (LCP, INP, CLS) and synthetic PageSpeed Insights lab metrics (LCP, CLS, TBT)—and why TBT is not INP.',
    category: 'Performance',
    readingTime: '5 min read',
    datePublished: '2026-12-24',
    dateModified: '2026-12-24',
    excerpt:
      'Avoid misinterpreting performance reports by separating real-user CrUX metrics from synthetic Lighthouse lab runs.',
    sections: [
      {
        heading: 'What field data (CrUX) measures',
        paragraphs: [
          'The Chrome UX Report aggregates real-user measurements over a rolling window at the 75th percentile (p75). It reports LCP (loading), INP (interactivity), and CLS (visual stability). New or lower-traffic sites may have no field data yet.',
        ],
      },
      {
        heading: 'What lab data (PageSpeed Insights) measures',
        paragraphs: [
          'Synthetic Lighthouse runs load your page in a controlled environment to help you reproduce and debug slow assets. Lab data reports Performance Score, LCP, CLS, and TBT (Total Blocking Time).',
        ],
      },
      {
        heading: 'Why TBT is never presented as INP',
        paragraphs: [
          'TBT tracks main-thread blocking during initial load without real clicks or taps. INP measures how fast the page responds to actual user interactions throughout the visit. Treat TBT as a helpful diagnostic proxy during debugging, never as a substitute for INP.',
        ],
      },
      {
        heading: 'High-impact fixes for LCP, INP, and CLS',
        paragraphs: [
          'Focus on measurable bottlenecks rather than arbitrary micro-optimizations:',
        ],
        bullets: [
          'LCP: Optimize hero images, self-host fonts with font-display: swap, and reduce server TTFB.',
          'INP / TBT: Trim unused client JavaScript, defer non-critical work, and avoid heavy synchronous handlers.',
          'CLS: Set explicit width and height on images and reserve space for dynamic banners or widgets.',
        ],
      },
    ],
    relatedToolSlugs: ['core-web-vitals-checker', 'mobile-viewport-checker', 'website-seo-checker'],
    relatedGuideSlugs: ['how-to-perform-a-website-seo-audit', 'how-to-fix-technical-seo-issues'],
  },
];

export function getGuideBySlug(slug: string): SeoGuide | undefined {
  return SEO_GUIDES.find((g) => g.slug === slug);
}
