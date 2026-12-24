export type ToolCategoryId =
  | 'audits'
  | 'on-page'
  | 'crawlability'
  | 'links'
  | 'performance'
  | 'structured-data';

export interface ToolCategory {
  id: ToolCategoryId;
  label: string;
  description: string;
}

export interface SeoToolDefinition {
  slug: string;
  name: string;
  shortName: string;
  category: ToolCategoryId;
  seoTitle: string;
  metaDescription: string;
  h1: string;
  primaryKeyword: string;
  secondaryKeywords: string[];
  searchIntent: string;
  checkIds: string[];
  intro: string;
  howItWorks: string;
  steps: string[];
  metrics: Array<{ label: string; detail: string }>;
  example: {
    title: string;
    before: string;
    after: string;
    note: string;
  };
  faqs: Array<{ q: string; a: string }>;
  relatedToolSlugs: string[];
  relatedGuideSlugs: string[];
}

export const TOOL_CATEGORIES: ToolCategory[] = [
  {
    id: 'audits',
    label: 'Full Technical Audits',
    description: 'Comprehensive page-level and sitemap-wide checks with fixed-weight diagnostic scoring.',
  },
  {
    id: 'on-page',
    label: 'On-Page & Content Structure',
    description: 'Titles, meta descriptions, Open Graph tags, canonical URLs, headings, and image alt text.',
  },
  {
    id: 'crawlability',
    label: 'Crawlability & Indexing',
    description: 'robots.txt directives, XML sitemaps, orphan detection, noindex tags, and mobile viewport.',
  },
  {
    id: 'links',
    label: 'Links & Redirects',
    description: 'Broken internal/external link verification and redirect chain checks.',
  },
  {
    id: 'structured-data',
    label: 'Structured Data',
    description: 'JSON-LD parsing and basic @context / @type schema checks.',
  },
  {
    id: 'performance',
    label: 'Core Web Vitals',
    description: 'Strict separation of CrUX real-user field data and PageSpeed Insights synthetic lab data.',
  },
];

export const SEO_TOOLS: SeoToolDefinition[] = [
  {
    slug: 'website-seo-checker',
    name: 'Website SEO Checker',
    shortName: 'Site SEO Checker',
    category: 'audits',
    seoTitle: 'Website SEO Checker — Free Technical SEO Audit Tool | SEO Doctor',
    metaDescription:
      'Run a technical SEO audit on any public webpage or XML sitemap. Check 15 fixed-weight signals including HTTPS, canonicals, titles, robots.txt, sitemaps, links, and Core Web Vitals.',
    h1: 'Website SEO Checker & Technical Audit Tool',
    primaryKeyword: 'website seo checker',
    secondaryKeywords: ['seo audit tool', 'seo analysis tool', 'website analyzer'],
    searchIntent: 'Commercial / tool execution — audit a website URL and prioritize technical fixes.',
    checkIds: [
      'https',
      'status-code',
      'noindex',
      'title',
      'meta-description',
      'headings',
      'canonical',
      'viewport',
      'image-alt',
      'robots-txt',
      'sitemap',
      'structured-data',
      'open-graph',
      'redirects',
      'broken-links',
    ],
    intro:
      'Audit any public http or https URL across 15 modular SEO checks with fixed severity weights. Every finding reports pass, warn, fail, or not_checked alongside direct evidence and WordPress, Next.js, and plain HTML fix guidance.',
    howItWorks:
      'SEO Doctor validates that the target resolves only to a public IP address, fetches the HTML (using Playwright through an IP-pinning egress proxy only when JavaScript rendering is needed), inspects robots.txt and XML sitemaps, and evaluates every check independently.',
    steps: [
      'Paste a public http:// or https:// URL into the audit tool on the home page.',
      'Choose Single Page (available without sign-in) or sign in with Google for All Sitemap Pages, Chosen URLs, or full internal-link crawling.',
      'Review the SEO Doctor diagnostic score, category scores, and checks sorted by fixed severity weight.',
      'Expand any flagged issue to inspect raw evidence and copy static WordPress, Next.js, or plain HTML fix steps.',
    ],
    metrics: [
      {
        label: 'SEO Doctor Diagnostic Score (0–100)',
        detail:
          'Weighted ratio of passing checks. It is SEO Doctor’s own diagnostic measure—not a Google score—and checks marked not_checked are excluded from the denominator.',
      },
      {
        label: 'Site Health Formula (Multi-page)',
        detail:
          'Calculated as round(0.70 × avgPageScore + 0.30 × siteChecksScore), reflecting both individual pages and site-wide issues like duplicates, broken internal links, and possible orphans.',
      },
      {
        label: 'Partial Crawl Disclosure',
        detail:
          'If a scan hits a plan page limit, URL trap, or robots.txt disallow, it is labeled partial and explicitly shows how many discovered URLs remained unchecked.',
      },
    ],
    example: {
      title: 'Typical home-page audit finding',
      before: 'HTTP 200 over http:// with missing canonical tag and 2 images lacking alt attributes.',
      after: '301 redirect to https://, self-referencing canonical URL, and descriptive alt text on informative images.',
      note: 'Fixing technical issues improves crawlability and usability; search engines control ranking outcomes.',
    },
    faqs: [
      {
        q: 'Can I audit a single page without creating an account?',
        a: 'Yes. Guests can run single-page audits directly from the home page. Multi-page sitemap crawls, scan history, revocable share links, and on-demand Core Web Vitals require Google sign-in.',
      },
      {
        q: 'Why do HTTP 403, 429, 5xx, and timeouts show as "not checked"?',
        a: 'When a remote server blocks or fails to respond reliably, SEO Doctor refuses to guess. Those checks are excluded from the score denominator so transient blocks never penalize your score.',
      },
    ],
    relatedToolSlugs: ['meta-tag-analyzer', 'xml-sitemap-checker', 'broken-link-checker'],
    relatedGuideSlugs: ['how-to-perform-a-website-seo-audit', 'how-to-fix-technical-seo-issues'],
  },
  {
    slug: 'meta-tag-analyzer',
    name: 'Meta Tag Analyzer',
    shortName: 'Meta Tags',
    category: 'on-page',
    seoTitle: 'Meta Tag Analyzer — Check Title, Description, Canonical & OG Tags | SEO Doctor',
    metaDescription:
      'Analyze HTML title tags, meta descriptions, canonical links, robots noindex directives, and Open Graph tags. Spot missing, truncated, or duplicate metadata across your site.',
    h1: 'Meta Tag Analyzer',
    primaryKeyword: 'meta tag analyzer',
    secondaryKeywords: ['check meta tags', 'title tag checker', 'meta description checker', 'open graph checker'],
    searchIntent: 'Informational & tool — inspect and improve head metadata and social previews.',
    checkIds: ['title', 'meta-description', 'canonical', 'noindex', 'open-graph'],
    intro:
      'Inspect every critical <head> tag that helps search engines and social platforms understand a page: <title>, meta description, canonical URL, meta robots / X-Robots-Tag noindex directives, and Open Graph tags.',
    howItWorks:
      'The parser reads both the initial HTML response and HTTP headers (so header-level X-Robots-Tag: noindex is caught too). During multi-page crawls, SEO Doctor also flags duplicate titles and descriptions while excluding noindex and canonicalized-elsewhere pages.',
    steps: [
      'Submit your URL in the audit form and open the completed report.',
      'Filter checks to On-Page SEO, Crawlability & Indexing, and Social Sharing.',
      'Review evidence for Title Tag, Meta Description, Canonical URL, Indexing Directives, and Open Graph Tags.',
      'For full sites, inspect Issues Grouped by Severity to catch shared template defaults affecting multiple pages at once.',
    ],
    metrics: [
      {
        label: 'Title Tag',
        detail: 'Verifies presence, non-empty content, and balanced length so titles stay readable in search snippets.',
      },
      {
        label: 'Meta Description',
        detail: 'Checks that a clear, unique summary exists to describe the page intent to searchers.',
      },
      {
        label: 'Canonical & noindex',
        detail: 'Flags missing canonical tags and accidental noindex directives in either HTML meta tags or HTTP headers.',
      },
      {
        label: 'Open Graph Tags',
        detail: 'Validates og:title, og:description, og:image, and og:url for clean social link previews.',
      },
    ],
    example: {
      title: 'Replacing a duplicate template title',
      before: '<title>Home</title> with no meta description and missing og:image.',
      after: '<title>Technical SEO Audit Tool — SEO Doctor</title> paired with a unique 140-character meta description and absolute og:image URL.',
      note: 'Each indexable page should describe its own unique topic rather than sharing boilerplate defaults.',
    },
    faqs: [
      {
        q: 'Why does SEO Doctor ignore noindex pages when checking duplicate titles?',
        a: 'Pages intentionally marked noindex or canonicalized to another URL are not competing as primary indexed pages, so grouping them with indexable pages creates noisy false positives.',
      },
      {
        q: 'Does a page also need X-Robots-Tag checked?',
        a: 'Yes. Servers and CDNs can emit X-Robots-Tag: noindex via HTTP headers even when no <meta name="robots"> tag exists in the HTML.',
      },
    ],
    relatedToolSlugs: ['structured-data-checker', 'heading-and-alt-text-checker', 'website-seo-checker'],
    relatedGuideSlugs: ['how-to-check-meta-tags', 'how-to-perform-a-website-seo-audit'],
  },
  {
    slug: 'broken-link-checker',
    name: 'Broken Link Checker',
    shortName: 'Broken Links',
    category: 'links',
    seoTitle: 'Broken Link Checker — Find 4xx/5xx & Redirect Chain Issues | SEO Doctor',
    metaDescription:
      'Detect broken internal and external links plus unnecessary redirect chains safely. Multi-page crawls cache unique external links and list every source page linking to a broken URL.',
    h1: 'Broken Link & Redirect Chain Checker',
    primaryKeyword: 'broken link checker',
    secondaryKeywords: ['check broken internal links', 'redirect chain checker', '404 link checker'],
    searchIntent: 'Tool — find dead links and extra redirect hops across a page or site.',
    checkIds: ['broken-links', 'redirects'],
    intro:
      'Verify a bounded sample of links on any page—or crawl internal links across your entire site—to catch dead 404/410 URLs and multi-hop redirect chains without overwhelming target servers.',
    howItWorks:
      'Requests flow through safeFetch with strict SSRF IP pinning, per-host Redis concurrency/delay limits, and timeouts. During multi-page crawls, each unique external link is checked once and cached per scan.',
    steps: [
      'Start a Single Page audit to test links on one URL, or sign in for a site crawl to map broken internal links across pages.',
      'Open the Broken Links check or Site-Wide Findings section.',
      'Review confirmed broken URLs alongside the exact source pages that link to them.',
      'Update dead internal links to their final 200 canonical URLs or remove outdated outbound references.',
    ],
    metrics: [
      {
        label: 'Confirmed Broken vs. Unchecked',
        detail: 'Unchecked links (due to caps, timeouts, 403, or 429) are labeled not_checked / could not verify—never reported as healthy.',
      },
      {
        label: 'Redirect Hops',
        detail: 'Flags unnecessary redirect chains (e.g., http → https → non-www → trailing slash) so links can point straight to the final URL.',
      },
    ],
    example: {
      title: 'Collapsing a broken internal link and redirect chain',
      before: 'Footer links to http://example.com/old-docs → 301 → /docs/ → 301 → /docs (or 404).',
      after: 'Footer links directly to https://example.com/docs returning HTTP 200 with zero intermediate hops.',
      note: 'Fixing broken links on shared layouts resolves dozens of affected pages in one edit.',
    },
    faqs: [
      {
        q: 'Why are some external links marked "could not verify"?',
        a: 'Some sites return 403, 429, or timeouts to automated crawlers. SEO Doctor reports those honestly as could not verify rather than falsely marking them broken or healthy.',
      },
      {
        q: 'Are internal link findings grouped by source page?',
        a: 'Yes. Multi-page crawls list every broken internal URL along with the pages linking to it so you can update templates quickly.',
      },
    ],
    relatedToolSlugs: ['xml-sitemap-checker', 'robots-txt-checker', 'website-seo-checker'],
    relatedGuideSlugs: ['how-to-fix-technical-seo-issues', 'how-to-perform-a-website-seo-audit'],
  },
  {
    slug: 'xml-sitemap-checker',
    name: 'XML Sitemap Checker',
    shortName: 'XML Sitemap',
    category: 'crawlability',
    seoTitle: 'XML Sitemap Checker — Validate Sitemaps, Indexes & Orphan Pages | SEO Doctor',
    metaDescription:
      'Validate XML sitemaps and sitemap index files, find sitemap URLs that redirect, fail, or carry noindex, and spot possible orphan pages missing internal links.',
    h1: 'XML Sitemap Checker & Orphan Page Finder',
    primaryKeyword: 'xml sitemap checker',
    secondaryKeywords: ['sitemap validator', 'sitemap index checker', 'orphan page checker'],
    searchIntent: 'Tool — verify sitemap health and compare sitemap URLs with internal links.',
    checkIds: ['sitemap'],
    intro:
      'Verify that your XML sitemap (declared in robots.txt or served at /sitemap.xml) is reachable and valid. With a multi-page scan, SEO Doctor expands sitemap index files in batches to check URL health and highlight possible orphan pages.',
    howItWorks:
      'SEO Doctor discovers sitemap URLs from robots.txt and /sitemap.xml, streams nested sitemap indexes into MongoDB in batches, compares discovered URLs against crawled internal links, and counts exactly how many sitemap URLs were checked versus found.',
    steps: [
      'Run a Single Page audit to verify basic sitemap discovery and XML validity.',
      'For full verification, sign in and choose "All sitemap pages" on the audit form.',
      'Check Site Crawl Summary for "Sitemap checked / found" counts and any partial-crawl notice.',
      'Review Sitemap URL Health and Possible Orphan Pages in Site-Wide Findings.',
    ],
    metrics: [
      {
        label: 'Sitemap Checked vs. Found',
        detail: 'Always shows both numbers explicitly. Unchecked sitemap URLs are never implied to be healthy.',
      },
      {
        label: 'Sitemap URL Health',
        detail: 'Flags sitemap entries that redirect (3xx), fail (4xx/5xx), or carry noindex directives.',
      },
      {
        label: 'Possible Orphan Pages',
        detail: 'URLs listed in the sitemap with zero discovered internal links. Marked partial whenever any limit or gap could hide links.',
      },
    ],
    example: {
      title: 'Cleaning stale URLs from a sitemap',
      before: 'sitemap.xml lists 101 URLs including 4 redirects, 1 noindex login page, and 2 unlinked guides.',
      after: 'sitemap.xml includes only canonical HTTP 200 indexable URLs, and both guides are linked from relevant hub pages.',
      note: 'A clean sitemap helps crawlers discover important URLs faster and avoids wasting crawl budget on redirects or noindex pages.',
    },
    faqs: [
      {
        q: 'Does SEO Doctor support sitemap index files?',
        a: 'Yes. Nested sitemap index files are followed and processed in batches with flat memory usage and URL-trap protection.',
      },
      {
        q: 'When are orphan page results marked partial?',
        a: 'Whenever any crawl limit, robots.txt disallow, or skipped page could hide an internal link pointing to a sitemap URL.',
      },
    ],
    relatedToolSlugs: ['robots-txt-checker', 'broken-link-checker', 'website-seo-checker'],
    relatedGuideSlugs: [
      'how-to-optimize-robots-txt-and-xml-sitemaps',
      'how-to-perform-a-website-seo-audit',
    ],
  },
  {
    slug: 'robots-txt-checker',
    name: 'robots.txt Checker',
    shortName: 'robots.txt',
    category: 'crawlability',
    seoTitle: 'robots.txt Checker — Test Crawlability & Disallow Rules | SEO Doctor',
    metaDescription:
      'Check whether your robots.txt file exists, is reachable, and allows crawling of important URLs. Verify Sitemap declarations and catch accidental Disallow blocks.',
    h1: 'robots.txt Checker & Crawlability Tester',
    primaryKeyword: 'robots.txt checker',
    secondaryKeywords: ['check robots.txt', 'robots txt tester', 'crawlability checker'],
    searchIntent: 'Tool — confirm robots.txt rules do not accidentally block key pages.',
    checkIds: ['robots-txt'],
    intro:
      'Fetch and inspect /robots.txt for your domain to verify reachability, spot accidental Disallow directives blocking the audited page, and discover declared XML sitemap URLs.',
    howItWorks:
      'Before crawling any site, SEO Doctor fetches /robots.txt through the same SSRF-protected transport, respects all matching rules during crawling, and tracks how many discovered URLs were blocked by robots.txt.',
    steps: [
      'Enter the page URL you want to verify in the audit form.',
      'Open the robots.txt check inside the report to see whether crawling is allowed.',
      'In site crawls, check Site Crawl Summary for the total count of robots.txt-blocked pages.',
      'Ensure private app/API routes stay disallowed while public marketing, tool, and article pages remain crawlable.',
    ],
    metrics: [
      {
        label: 'Allow / Disallow Status',
        detail: 'Reports clearly whether the audited URL is permitted or blocked by robots.txt.',
      },
      {
        label: 'Sitemap Directive Discovery',
        detail: 'Reads Sitemap: entries inside robots.txt to locate sitemap and sitemap index files automatically.',
      },
    ],
    example: {
      title: 'Allowing public content while blocking private paths',
      before: 'User-agent: * / Disallow: / (accidentally left over from staging).',
      after: 'Allow public pages while disallowing /api/, /scans/, and /billing/, plus a full Sitemap: URL.',
      note: 'Remember: robots.txt controls crawling, not indexing. Use noindex (plus authentication for private data) to keep URLs out of search results.',
    },
    faqs: [
      {
        q: 'Does robots.txt block a URL from appearing in Google Search?',
        a: 'Not by itself. If another site links to a disallowed URL, it can still be indexed without a snippet. Use authentication or a noindex directive on crawlable pages when you want removal.',
      },
      {
        q: 'Does SEO Doctor respect robots.txt when crawling?',
        a: 'Yes. Disallowed URLs are skipped and counted transparently as robots_blocked in the crawl summary.',
      },
    ],
    relatedToolSlugs: ['xml-sitemap-checker', 'meta-tag-analyzer', 'website-seo-checker'],
    relatedGuideSlugs: [
      'how-to-optimize-robots-txt-and-xml-sitemaps',
      'how-to-fix-technical-seo-issues',
    ],
  },
  {
    slug: 'structured-data-checker',
    name: 'Structured Data Checker',
    shortName: 'Structured Data',
    category: 'structured-data',
    seoTitle: 'Structured Data Checker (JSON-LD) — Validate Schema Markup | SEO Doctor',
    metaDescription:
      'Inspect and validate JSON-LD structured data scripts on any webpage. Check syntax errors, @context, and @type declarations without inventing fake ratings or prices.',
    h1: 'Structured Data (JSON-LD) Checker',
    primaryKeyword: 'structured data checker',
    secondaryKeywords: ['json-ld checker', 'schema markup checker', 'validate json-ld'],
    searchIntent: 'Tool — detect JSON-LD syntax errors and missing schema fundamentals.',
    checkIds: ['structured-data'],
    intro:
      'Parse every <script type="application/ld+json"> block on a page to verify valid JSON syntax and required @context and @type properties so search engines can interpret your structured data cleanly.',
    howItWorks:
      'SEO Doctor extracts JSON-LD blocks safely from static HTML or Playwright-rendered DOM (when required), parses each block defensively, and flags malformed JSON or missing @context/@type keys.',
    steps: [
      'Submit a public page URL in the audit form.',
      'Open the Structured Data (JSON-LD) check in the report.',
      'Fix any JSON syntax errors or missing @context / @type fields.',
      'Cross-check eligible schema types in Google’s Rich Results Test before deploying changes.',
    ],
    metrics: [
      {
        label: 'JSON Syntax & Core Keys',
        detail: 'Validates JSON parsing and checks for @context (typically https://schema.org) and @type declarations.',
      },
      {
        label: 'Integrity Policy',
        detail: 'Only declare verified facts. Never invent ratings, reviews, or prices in structured data—SEO Doctor’s optional AI helper also strips unverified fields.',
      },
    ],
    example: {
      title: 'Clean Organization & WebSite JSON-LD',
      before: 'Malformed JSON-LD with trailing comma or missing @context.',
      after: 'Valid JSON containing @context: "https://schema.org", @type: "WebSite", name, url, and publisher.',
      note: 'Valid structured data does not guarantee rich snippets, as search engines decide display eligibility.',
    },
    faqs: [
      {
        q: 'Which schema types should a typical site start with?',
        a: 'Start with Organization, WebSite, WebPage, and BreadcrumbList across your site, plus Article on editorial guides and SoftwareApplication on genuine tools.',
      },
      {
        q: 'Should I add AggregateRating or Review schema without real reviews?',
        a: 'No. Fabricated ratings or reviews violate Google’s structured data guidelines and can result in manual actions.',
      },
    ],
    relatedToolSlugs: ['meta-tag-analyzer', 'website-seo-checker', 'heading-and-alt-text-checker'],
    relatedGuideSlugs: ['how-to-check-meta-tags', 'how-to-fix-technical-seo-issues'],
  },
  {
    slug: 'heading-and-alt-text-checker',
    name: 'Heading & Image Alt Text Checker',
    shortName: 'Headings & Alt',
    category: 'on-page',
    seoTitle: 'Heading Order & Image Alt Text Checker — On-Page SEO Audit | SEO Doctor',
    metaDescription:
      'Audit H1 presence, heading hierarchy (H1–H6) for skipped levels, and missing image alt attributes on any page or across an entire site crawl.',
    h1: 'Heading Hierarchy & Image Alt Text Checker',
    primaryKeyword: 'heading checker',
    secondaryKeywords: ['h1 checker', 'image alt text checker', 'heading order checker'],
    searchIntent: 'Tool — improve document structure and image accessibility/SEO.',
    checkIds: ['headings', 'image-alt'],
    intro:
      'Verify that each page has one clear H1 heading, avoids skipped heading levels (such as jumping from H2 straight to H4), and provides descriptive alt text on informative images.',
    howItWorks:
      'Cheerio parses the DOM heading outline and every <img> tag, capturing missing or empty alt attributes while allowing purely decorative images to stay clean. For signed-in owners on a single image issue, optional on-demand AI alt text fetches the actual image through safeFetch rather than guessing from filenames.',
    steps: [
      'Run an audit on the page or site you want to review.',
      'Open H1 & Heading Order and Image Alt Text under On-Page SEO.',
      'Ensure one primary H1 describes the page topic and nest subheadings sequentially (H2 → H3).',
      'Write concise, factual alt attributes for meaningful images and keep decorative icons marked aria-hidden="true" or alt="".',
    ],
    metrics: [
      {
        label: 'H1 & Hierarchy Order',
        detail: 'Flags missing H1s, multiple H1s, and skipped heading levels that confuse screen readers and document outlines.',
      },
      {
        label: 'Image Alt Coverage',
        detail: 'Reports images missing the alt attribute and counts affected assets clearly in evidence.',
      },
    ],
    example: {
      title: 'Semantic outline and descriptive alt text',
      before: 'Logo uses <h1>, page jumps <h2> to <h4>, and chart image has no alt attribute.',
      after: 'Logo uses <span>/<a>, one <h1> states the page topic, subheadings follow H2 → H3, and chart image describes its trend.',
      note: 'Good heading structure and alt text help both accessibility tools and search engines understand page content.',
    },
    faqs: [
      {
        q: 'Should decorative icons or backgrounds have keyword-filled alt text?',
        a: 'No. Decorative images should use empty alt="" (or aria-hidden="true" for inline SVG icons) so screen readers skip them cleanly.',
      },
      {
        q: 'Can SEO Doctor suggest alt text without seeing the image?',
        a: 'No. If the image cannot be fetched safely within size and type limits, SEO Doctor refuses to guess alt text.',
      },
    ],
    relatedToolSlugs: ['meta-tag-analyzer', 'mobile-viewport-checker', 'website-seo-checker'],
    relatedGuideSlugs: ['how-to-perform-a-website-seo-audit', 'how-to-check-meta-tags'],
  },
  {
    slug: 'core-web-vitals-checker',
    name: 'Core Web Vitals Checker',
    shortName: 'Web Vitals',
    category: 'performance',
    seoTitle: 'Core Web Vitals Checker — CrUX Field Data vs PageSpeed Lab | SEO Doctor',
    metaDescription:
      'Measure real-user CrUX metrics (LCP, INP, CLS) separately from synthetic PageSpeed Insights lab metrics (LCP, CLS, TBT, score). TBT is never presented as INP.',
    h1: 'Core Web Vitals Checker (CrUX vs. PageSpeed Lab)',
    primaryKeyword: 'core web vitals checker',
    secondaryKeywords: ['website speed checker', 'pagespeed insights checker', 'crux checker'],
    searchIntent: 'Tool — inspect real-user vs. synthetic page performance accurately.',
    checkIds: [],
    intro:
      'Review real-user Core Web Vitals (LCP, INP, CLS) from the Chrome UX Report (CrUX) alongside synthetic lab diagnostics (LCP, CLS, TBT, performance score) from PageSpeed Insights—strictly separated and clearly labeled.',
    howItWorks:
      'Single-page audits run CrUX and PageSpeed Insights when API keys are configured. On multi-page crawls, vitals are fetched on demand per page by the scan owner to preserve API quota.',
    steps: [
      'Run a single-page audit (or sign in and open a crawled page detail view, then click "Load CrUX & PageSpeed").',
      'Compare Field Data (Real Users · CrUX p75) and Lab Data (Synthetic · PSI) side by side.',
      'If CrUX reports no field data (common for new or lower-traffic pages), use lab data only as a debugging baseline.',
      'Optimize large hero images (LCP), main-thread JavaScript work (TBT / INP), and explicit image dimensions (CLS).',
    ],
    metrics: [
      {
        label: 'Field Data (CrUX API · p75)',
        detail: 'Real Chrome user metrics over a rolling window: LCP, INP, and CLS. Clearly marked unavailable when insufficient traffic exists.',
      },
      {
        label: 'Lab Data (PageSpeed Insights)',
        detail: 'Synthetic Lighthouse run: Performance Score, LCP, CLS, and TBT (Total Blocking Time). TBT is a lab proxy and is never presented as INP.',
      },
    ],
    example: {
      title: 'Reading field vs. lab responsibly',
      before: 'Treating a synthetic Lighthouse TBT score as real-user INP.',
      after: 'Reporting "No real-user field data available" when CrUX has no entry, while diagnosing render-blocking scripts with lab LCP and TBT.',
      note: 'Field metrics reflect actual devices and networks; lab metrics reflect controlled runs used for debugging.',
    },
    faqs: [
      {
        q: 'Why does SEO Doctor never label TBT as INP?',
        a: 'Total Blocking Time (TBT) measures main-thread blocking during page load in a synthetic lab run. Interaction to Next Paint (INP) measures actual user interaction latency in the field. They are distinct metrics.',
      },
      {
        q: 'Why is CrUX sometimes empty for my site?',
        a: 'CrUX requires sufficient public Chrome traffic to report anonymized p75 field data. Smaller or brand-new sites often have no CrUX entry yet.',
      },
    ],
    relatedToolSlugs: ['mobile-viewport-checker', 'website-seo-checker', 'broken-link-checker'],
    relatedGuideSlugs: [
      'understanding-core-web-vitals-field-vs-lab',
      'how-to-fix-technical-seo-issues',
    ],
  },
  {
    slug: 'mobile-viewport-checker',
    name: 'Mobile Viewport Checker',
    shortName: 'Mobile Viewport',
    category: 'crawlability',
    seoTitle: 'Mobile Viewport Checker — Verify Responsive Meta Viewport Tag | SEO Doctor',
    metaDescription:
      'Check that every page declares a valid responsive <meta name="viewport"> tag with width=device-width and avoid common HTML placement issues inside <head>.',
    h1: 'Mobile Viewport Meta Tag Checker',
    primaryKeyword: 'mobile viewport checker',
    secondaryKeywords: ['viewport meta tag checker', 'mobile friendly meta check'],
    searchIntent: 'Tool — verify responsive viewport configuration for mobile users.',
    checkIds: ['viewport'],
    intro:
      'Verify that pages include a responsive <meta name="viewport" content="width=device-width, initial-scale=1"> tag inside the document <head> and catch invalid HTML placement that can push the viewport tag into <body>.',
    howItWorks:
      'SEO Doctor inspects both the raw HTML <head> and any parsed viewport meta tags across the document. If a misplaced element (such as <header> inside <head>) forces browsers to close <head> early, it flags a warning with clear remediation guidance instead of misreporting a missing tag.',
    steps: [
      'Audit any URL from the home page or crawl your full sitemap.',
      'Inspect the Mobile Viewport Tag check under Mobile Usability.',
      'Confirm the tag includes width=device-width and sits cleanly inside <head>.',
      'Test narrow mobile widths (375px–430px) to verify no horizontal scrolling occurs.',
    ],
    metrics: [
      {
        label: 'Viewport Declaration',
        detail: 'Checks for presence of meta name="viewport" and verifies width=device-width.',
      },
      {
        label: 'Head Placement Check',
        detail: 'Warns when a viewport tag exists in the raw HTML but was displaced outside <head> by malformed markup.',
      },
    ],
    example: {
      title: 'Standard responsive viewport tag',
      before: 'Missing viewport tag (mobile browsers zoom out to ~980px desktop layout).',
      after: '<meta name="viewport" content="width=device-width, initial-scale=1" /> placed cleanly inside <head>.',
      note: 'Avoid disabling user zoom (maximum-scale=1 or user-scalable=no) for accessibility.',
    },
    faqs: [
      {
        q: 'Why can a page show a viewport warning even when the tag exists in view-source?',
        a: 'In HTML5, elements like <header> or stray text inside <head> automatically close <head>, causing a viewport tag placed afterward to land inside <body>.',
      },
      {
        q: 'In Next.js App Router, where should viewport settings live?',
        a: 'Next.js automatically emits a responsive viewport tag, and custom settings belong in the exported `viewport` object rather than `metadata`.',
      },
    ],
    relatedToolSlugs: ['core-web-vitals-checker', 'heading-and-alt-text-checker', 'website-seo-checker'],
    relatedGuideSlugs: ['how-to-fix-technical-seo-issues', 'how-to-perform-a-website-seo-audit'],
  },
  {
    slug: 'title-and-meta-description-checker',
    name: 'Title & Meta Description Checker',
    shortName: 'Title & Meta',
    category: 'on-page',
    seoTitle: 'Title & Meta Description Checker — Preview & Length Audit | SEO Doctor',
    metaDescription:
      'Check a webpage’s HTML title tag and meta description for presence, length balance, and search snippet readiness using SEO Doctor’s live check modules.',
    h1: 'Title & Meta Description Checker',
    primaryKeyword: 'title and meta description checker',
    secondaryKeywords: ['title tag checker', 'meta description length checker', 'serp snippet checker'],
    searchIntent: 'Tool — verify title and meta description on a single URL.',
    checkIds: ['title', 'meta-description'],
    intro:
      'Fetch any single public URL to inspect its exact <title> tag and meta description length, verify both are present, and spot truncation or missing-tag warnings without running a full audit.',
    howItWorks:
      'SEO Doctor checks robots.txt first, safely fetches only the target HTML through SSRF IP pinning, and runs the exact checkTitle and checkMetaDescription modules used by the full audit.',
    steps: [
      'Enter any public http:// or https:// URL below.',
      'Click Check to fetch the page HTML and run the Title & Meta Description checks.',
      'Review the extracted title, description, character counts, and fix guidance.',
      'Use "Run full audit" if you want all 15 checks or a full-site duplicate scan.',
    ],
    metrics: [
      { label: 'Title Tag', detail: 'Verifies a non-empty <title> tag with balanced length for search snippets.' },
      { label: 'Meta Description', detail: 'Checks for a concise, descriptive meta description that summarizes page intent.' },
    ],
    example: {
      title: 'Balanced title & meta description',
      before: 'Title: "Home" (4 chars) · Meta description missing.',
      after: 'Title: "Technical SEO Audit Tool — SEO Doctor" (39 chars) · Description: 140 chars summarizing real capabilities.',
      note: 'Good titles and descriptions improve clarity for searchers; search engines may rewrite snippets dynamically.',
    },
    faqs: [
      {
        q: 'Does this count against my monthly site-scan quota?',
        a: 'No. Single-URL tool checks do not consume your multi-page monthly/weekly scan quota and are protected only by per-hour rate limits.',
      },
    ],
    relatedToolSlugs: ['canonical-and-noindex-checker', 'open-graph-preview', 'heading-structure-checker'],
    relatedGuideSlugs: ['how-to-check-meta-tags', 'how-to-perform-a-website-seo-audit'],
  },
  {
    slug: 'heading-structure-checker',
    name: 'Heading Structure Checker',
    shortName: 'Heading Order',
    category: 'on-page',
    seoTitle: 'Heading Structure Checker (H1–H6 Outline) | SEO Doctor',
    metaDescription:
      'Inspect a webpage’s H1–H6 heading hierarchy, detect missing or multiple H1 tags, and catch skipped heading levels cleanly.',
    h1: 'Heading Structure & H1–H6 Checker',
    primaryKeyword: 'heading structure checker',
    secondaryKeywords: ['h1 checker', 'heading hierarchy checker', 'h1 h2 h3 checker'],
    searchIntent: 'Tool — inspect a page’s semantic heading outline.',
    checkIds: ['headings'],
    intro:
      'Quickly inspect a page’s full H1–H6 heading outline and catch missing H1 tags, multiple H1s, or skipped heading levels (such as jumping from H2 straight to H4).',
    howItWorks:
      'Checks robots.txt, safely fetches the target page HTML, parses H1–H6 elements with Cheerio, and runs SEO Doctor’s shared checkHeadings module.',
    steps: [
      'Enter a public webpage URL and click Check.',
      'Review the pass/warn/fail status from checkHeadings.',
      'Inspect the extracted H1–H6 outline list for skipped levels or empty headings.',
    ],
    metrics: [
      { label: 'H1 Coverage', detail: 'Checks for exactly one primary H1 describing the page topic.' },
      { label: 'Sequential Nesting', detail: 'Flags skipped heading levels that degrade document outline clarity.' },
    ],
    example: {
      title: 'Clean outline',
      before: 'Multiple H1 tags and an H2 jumping straight to H4.',
      after: 'One H1 followed logically by H2 sections and H3 subsections.',
      note: 'Semantic headings help both readers and accessibility tools scan your page.',
    },
    faqs: [
      {
        q: 'How many headings are displayed in the outline?',
        a: 'Up to the first 100 headings are listed in DOM order alongside the full checkHeadings evaluation.',
      },
    ],
    relatedToolSlugs: ['title-and-meta-description-checker', 'image-alt-text-checker', 'mobile-viewport-checker'],
    relatedGuideSlugs: ['how-to-perform-a-website-seo-audit', 'how-to-check-meta-tags'],
  },
  {
    slug: 'image-alt-text-checker',
    name: 'Image Alt Text Checker',
    shortName: 'Image Alt Text',
    category: 'on-page',
    seoTitle: 'Image Alt Text Checker — Find Missing & Empty Alt Attributes | SEO Doctor',
    metaDescription:
      'Scan any webpage to count images missing alt attributes or carrying empty alt text, using SEO Doctor’s live checkImageAlt module.',
    h1: 'Image Alt Text Checker',
    primaryKeyword: 'image alt text checker',
    secondaryKeywords: ['missing alt text checker', 'img alt audit'],
    searchIntent: 'Tool — find images lacking alt attributes on a URL.',
    checkIds: ['image-alt'],
    intro:
      'Check every <img> tag on a single URL to identify missing or empty alt attributes and review sample image sources directly.',
    howItWorks:
      'Respects robots.txt, fetches target HTML via safeFetch, runs checkImageAlt, and lists up to 50 sample images needing attention.',
    steps: [
      'Paste a public webpage URL and submit.',
      'Check total images, missing alt attributes, and empty alt attributes.',
      'Add factual alt text to informative images and keep purely decorative images marked alt="".',
    ],
    metrics: [
      { label: 'Missing alt Attribute', detail: 'Images lacking an alt attribute entirely.' },
      { label: 'Empty alt=""', detail: 'Reported separately since decorative images may legitimately use empty alt text.' },
    ],
    example: {
      title: 'Descriptive alt text',
      before: '<img src="/chart.png">',
      after: '<img src="/chart.png" alt="Monthly crawl errors decreasing from 42 to 6">',
      note: 'Describe what the image shows factually instead of stuffing keywords.',
    },
    faqs: [
      {
        q: 'Are decorative icons flagged as failures?',
        a: 'Decorative images with alt="" are counted separately so you can review them without false alarm.',
      },
    ],
    relatedToolSlugs: ['heading-structure-checker', 'open-graph-preview', 'mobile-viewport-checker'],
    relatedGuideSlugs: ['how-to-perform-a-website-seo-audit', 'how-to-fix-technical-seo-issues'],
  },
  {
    slug: 'robots-txt-and-sitemap-checker',
    name: 'robots.txt & Sitemap Checker',
    shortName: 'robots & Sitemap',
    category: 'crawlability',
    seoTitle: 'robots.txt & XML Sitemap Checker — Crawlability & Discovery | SEO Doctor',
    metaDescription:
      'Inspect /robots.txt directives, verify crawl permission, and validate declared or default XML sitemaps without fetching page HTML.',
    h1: 'robots.txt & XML Sitemap Checker',
    primaryKeyword: 'robots.txt and sitemap checker',
    secondaryKeywords: ['check robots.txt and sitemap', 'sitemap validator', 'robots.txt tester'],
    searchIntent: 'Tool — inspect robots.txt rules and XML sitemap validity together.',
    checkIds: ['robots-txt', 'sitemap'],
    intro:
      'Inspect /robots.txt directly—never blocked by robots.txt crawl rules—and validate either the Sitemap: URL declared inside it or the default /sitemap.xml path.',
    howItWorks:
      'Calls fetchRobotsTxt and fetchSitemapInfo directly over safeFetch (never fetches the page HTML itself), then runs checkRobotsTxt and checkSitemap.',
    steps: [
      'Enter your domain or page URL.',
      'Inspect whether robots.txt allows crawling, any crawl-delay, and declared Sitemap URLs.',
      'Verify that your XML sitemap returns HTTP 200 and valid <urlset> or <sitemapindex> XML.',
    ],
    metrics: [
      { label: 'robots.txt Status', detail: 'HTTP status, crawl permission for the target URL, and raw snippet.' },
      { label: 'Sitemap Validity', detail: 'Checks HTTP reachability, XML format, index detection, and URL count.' },
    ],
    example: {
      title: 'Clean robots.txt + sitemap declaration',
      before: 'Missing Sitemap directive and staging Disallow: / left active.',
      after: 'Public pages allowed, private app paths disallowed, and full Sitemap: https://example.com/sitemap.xml.',
      note: 'To run a full sitemap URL health & orphan check, click "Run full audit" while signed in.',
    },
    faqs: [
      {
        q: 'Will a Disallow: / rule block this tool from reading robots.txt?',
        a: 'No. This tool always fetches /robots.txt itself and validates the sitemap without crawling disallowed page content.',
      },
    ],
    relatedToolSlugs: ['canonical-and-noindex-checker', 'broken-link-checker', 'xml-sitemap-checker'],
    relatedGuideSlugs: ['how-to-optimize-robots-txt-and-xml-sitemaps', 'how-to-fix-technical-seo-issues'],
  },
  {
    slug: 'canonical-and-noindex-checker',
    name: 'Canonical & noindex Checker',
    shortName: 'Canonical & noindex',
    category: 'crawlability',
    seoTitle: 'Canonical URL & noindex Directive Checker | SEO Doctor',
    metaDescription:
      'Verify rel="canonical" tags, meta robots directives, and HTTP X-Robots-Tag headers on any webpage to catch accidental deindexing or canonical mismatches.',
    h1: 'Canonical & noindex Checker',
    primaryKeyword: 'canonical and noindex checker',
    secondaryKeywords: ['canonical tag checker', 'noindex checker', 'x-robots-tag checker'],
    searchIntent: 'Tool — verify indexability and canonical URL configuration.',
    checkIds: ['canonical', 'noindex'],
    intro:
      'Inspect a page’s rel="canonical" tag alongside both HTML <meta name="robots"> and HTTP X-Robots-Tag headers to catch accidental noindex blocks and canonical issues.',
    howItWorks:
      'Checks robots.txt, safely fetches the target URL with response headers, and runs checkCanonical and checkNoindex directly.',
    steps: [
      'Submit a public URL.',
      'Review the canonical href, meta robots content, and HTTP X-Robots-Tag header.',
      'Remove unintended noindex directives or point duplicate URLs to the right canonical URL.',
    ],
    metrics: [
      { label: 'Canonical Tag', detail: 'Verifies valid canonical link presence and target URL.' },
      { label: 'noindex Check', detail: 'Catches noindex/none in both HTML meta tags and HTTP headers.' },
    ],
    example: {
      title: 'Preventing accidental deindexing',
      before: 'HTTP header X-Robots-Tag: noindex left on a production landing page.',
      after: 'Header removed on public pages and self-referencing canonical URL emitted.',
      note: 'Private app routes should stay protected by authentication and noindex.',
    },
    faqs: [
      {
        q: 'Does this check HTTP response headers as well as HTML meta tags?',
        a: 'Yes. X-Robots-Tag headers emitted by CDNs or servers are inspected alongside HTML meta robots tags.',
      },
    ],
    relatedToolSlugs: ['title-and-meta-description-checker', 'robots-txt-and-sitemap-checker', 'structured-data-checker'],
    relatedGuideSlugs: ['how-to-check-meta-tags', 'how-to-fix-technical-seo-issues'],
  },
  {
    slug: 'open-graph-preview',
    name: 'Open Graph Preview',
    shortName: 'OG Preview',
    category: 'on-page',
    seoTitle: 'Open Graph Preview & OG Tag Checker | SEO Doctor',
    metaDescription:
      'Preview how a webpage link renders on social platforms by inspecting og:title, og:description, og:image, og:url, and og:site_name with SEO Doctor.',
    h1: 'Open Graph Tag Checker & Link Preview',
    primaryKeyword: 'open graph preview',
    secondaryKeywords: ['og tag checker', 'social preview checker', 'open graph tester'],
    searchIntent: 'Tool — inspect Open Graph tags and preview link cards.',
    checkIds: ['open-graph'],
    intro:
      'Fetch any public URL to inspect og:title, og:description, og:image, og:url, and og:site_name tags and see a clean text-safe social card preview.',
    howItWorks:
      'Checks robots.txt, safely fetches the page HTML, runs checkOpenGraph, and previews extracted OG fields alongside title/description fallbacks.',
    steps: [
      'Paste a public URL and click Check.',
      'Review the simulated social preview card and raw Open Graph tag table.',
      'Add any missing og:title, og:description, og:image, or og:url tags in your page head.',
    ],
    metrics: [
      { label: 'Core OG Tags', detail: 'Checks og:title, og:description, og:image, and og:url.' },
      { label: 'Fallback Signals', detail: 'Displays <title> and meta description fallbacks when OG tags are missing.' },
    ],
    example: {
      title: 'Complete social card',
      before: 'Shared URL displays blank preview without og:image or og:description.',
      after: 'Absolute og:image URL plus clear og:title, og:description, and og:url tags.',
      note: 'Social platforms cache previews, so clear their debugger cache after deploying updates.',
    },
    faqs: [
      {
        q: 'Does the preview execute or render raw HTML from the target page?',
        a: 'No. Every extracted value is escaped and rendered strictly as plain text.',
      },
    ],
    relatedToolSlugs: ['title-and-meta-description-checker', 'image-alt-text-checker', 'structured-data-checker'],
    relatedGuideSlugs: ['how-to-check-meta-tags', 'how-to-perform-a-website-seo-audit'],
  },
];

export const INTERACTIVE_TOOL_LIST_SLUGS = [
  'title-and-meta-description-checker',
  'heading-structure-checker',
  'image-alt-text-checker',
  'broken-link-checker',
  'robots-txt-and-sitemap-checker',
  'canonical-and-noindex-checker',
  'open-graph-preview',
  'structured-data-checker',
  'mobile-viewport-checker',
  'core-web-vitals-checker',
] as const;

export function getInteractiveTools(): SeoToolDefinition[] {
  return INTERACTIVE_TOOL_LIST_SLUGS.map((slug) =>
    SEO_TOOLS.find((t) => t.slug === slug)
  ).filter((t): t is SeoToolDefinition => Boolean(t));
}

export function getToolBySlug(slug: string): SeoToolDefinition | undefined {
  return SEO_TOOLS.find((t) => t.slug === slug);
}

export function getToolsByCategory(category: ToolCategoryId): SeoToolDefinition[] {
  return SEO_TOOLS.filter((t) => t.category === category);
}
