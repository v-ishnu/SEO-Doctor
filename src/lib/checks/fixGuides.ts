export type FixStack = 'wordpress' | 'nextjs' | 'html';

export interface StaticFixGuide {
  likelyCause: string;
  steps: Record<FixStack, string[]>;
}

/**
 * Deterministic, fixed-text "How to fix" guidance for every page-level and
 * site-wide SEO Doctor check. Never calls an LLM automatically.
 */
export const STATIC_FIX_GUIDES: Record<string, StaticFixGuide> = {
  viewport: {
    likelyCause:
      'Either <meta name="viewport"> is missing, lacks width=device-width, disables zoom, or was pushed into <body> because a <header>/<div> element appeared inside <head> before </head>.',
    steps: {
      wordpress: [
        'Inspect Appearance → Theme File Editor → header.php (or Elementor / Header-Footer plugin snippets) and confirm <meta name="viewport" content="width=device-width, initial-scale=1"> sits right after <meta charset> inside <head>.',
        'Check for custom header markup (<header>, <div>, <img>) accidentally injected via wp_head or a snippet plugin—HTML5 parsers close <head> early as soon as they see body elements, pushing later <meta> tags into <body>.',
        'Clear your page/CDN cache and re-scan the page.',
      ],
      nextjs: [
        'In App Router (app/layout.tsx), export `viewport` using Next.js Metadata API: `export const viewport = { width: "device-width", initialScale: 1 };`.',
        'Do not render HTML flow elements (`<header>`, `<div>`, `<img>`) inside `<head>`; place them in `<body>`.',
        'Remove `userScalable: false` or `maximumScale: 1` so mobile pinch-to-zoom remains enabled.',
      ],
      html: [
        'Add `<meta name="viewport" content="width=device-width, initial-scale=1">` immediately inside `<head>`, before stylesheets, scripts, or `</head>`.',
        'Verify no `<header>`, `<div>`, `<span>`, or `<img>` appears inside `<head>`.',
        'Remove `user-scalable=no` or `user-scalable=0` if present.',
      ],
    },
  },
  https: {
    likelyCause:
      'The page is served over plain HTTP instead of HTTPS, or an SSL/TLS redirect is missing or misconfigured.',
    steps: {
      wordpress: [
        'Install/enable a valid SSL certificate in your hosting control panel or Cloudflare.',
        'Update Settings → General → WordPress Address and Site Address to use `https://`.',
        'Enable a 301 HTTP → HTTPS redirect at the server or host level, then update mixed-content asset URLs.',
      ],
      nextjs: [
        'Enable HTTPS / TLS termination on your host or reverse proxy (Vercel, Cloudflare, nginx).',
        'Add a permanent 308/301 redirect from `http://` to `https://` at the edge/proxy.',
        'Ensure `metadataBase` and canonical URLs use `https://`.',
      ],
      html: [
        'Provision a TLS certificate (e.g., Let’s Encrypt) on your web server or CDN.',
        'Configure a server-level 301 redirect from port 80 (`http://`) to port 443 (`https://`).',
        'Update internal links and canonical URLs to `https://`.',
      ],
    },
  },
  'status-code': {
    likelyCause:
      'The page returns a 4xx client error (missing route, deleted page, auth wall) instead of HTTP 200 OK.',
    steps: {
      wordpress: [
        'Check whether the post/page is published (not Draft/Trash) and re-save Settings → Permalinks if routes broke.',
        'If the URL was permanently moved, add a 301 redirect via Yoast/Rank Math/Redirection plugin to the replacement URL.',
        'Remove dead URLs from menus, internal links, and your XML sitemap.',
      ],
      nextjs: [
        'Verify the corresponding route file (`app/.../page.tsx`) exists and does not call `notFound()` unintentionally.',
        'For moved routes, configure permanent redirects in `next.config.*` (`redirects()`).',
        'Remove obsolete routes from `sitemap.ts` and internal `<Link>` elements.',
      ],
      html: [
        'Restore the missing HTML file or fix server routing/rewrite rules.',
        'Add a 301 redirect in nginx/Apache for permanently moved URLs.',
        'Update navigation links and `sitemap.xml` so deleted pages are no longer referenced.',
      ],
    },
  },
  noindex: {
    likelyCause:
      'A `<meta name="robots" content="noindex">` tag or `X-Robots-Tag: noindex` HTTP header is preventing search engines from indexing this URL.',
    steps: {
      wordpress: [
        'Check Settings → Reading → ensure "Discourage search engines from indexing this site" is unchecked on production.',
        'In Yoast/Rank Math on the page editor (Advanced tab), set "Allow search engines to show this page" to Yes.',
        'Confirm your host or staging plugin is not sending an `X-Robots-Tag: noindex` header.',
      ],
      nextjs: [
        'Check `metadata.robots` in `app/layout.tsx` and the route’s `page.tsx`; remove `index: false` for public pages.',
        'Inspect `next.config.*` and `middleware.ts` for any `X-Robots-Tag` response headers.',
      ],
      html: [
        'Remove `<meta name="robots" content="noindex">` (or `none`) from `<head>` on pages meant to be indexed.',
        'Check server/CDN header rules and remove `X-Robots-Tag: noindex` on public routes.',
      ],
    },
  },
  title: {
    likelyCause:
      'The `<title>` tag is missing, too short/generic, or too long (often truncated in search results).',
    steps: {
      wordpress: [
        'Edit the page’s SEO title in Yoast SEO, Rank Math, or All in One SEO to be clear, unique, and roughly 50–60 characters.',
        'Check your plugin’s title template for duplicate site-name suffixes or empty variables.',
      ],
      nextjs: [
        'Set a unique `title` in `export const metadata` or `generateMetadata()` in the route’s `page.tsx`.',
        'Use a clean `title.template` in `app/layout.tsx` (e.g. `"%s | Brand"`).',
      ],
      html: [
        'Add or refine a single `<title>…</title>` inside `<head>` (~30–60 characters, unique per page).',
        'Avoid leaving empty or placeholder titles in shared templates.',
      ],
    },
  },
  'meta-description': {
    likelyCause:
      'The `<meta name="description">` tag is missing, too short, or overly long.',
    steps: {
      wordpress: [
        'Fill in the Meta Description field in Yoast/Rank Math with an accurate 70–160 character summary matching page content.',
        'Check that your SEO plugin template does not leave descriptions blank on custom post types.',
      ],
      nextjs: [
        'Add `description` in `export const metadata` or `generateMetadata()` on each route.',
        'Keep each page description concise, accurate, and distinct from other pages.',
      ],
      html: [
        'Add `<meta name="description" content="…">` inside `<head>` summarizing the actual page content (70–160 characters).',
        'Avoid copying the same description across multiple pages.',
      ],
    },
  },
  headings: {
    likelyCause:
      'The page is missing an `<h1>`, has multiple `<h1>` headings, or skips heading levels (e.g., H2 → H4).',
    steps: {
      wordpress: [
        'Ensure your theme outputs exactly one `<h1>` for the main page title (disable duplicate H1s added inside Elementor/block headers).',
        'Update subheadings in Gutenberg/Elementor to follow sequential hierarchy (`H1 → H2 → H3`).',
      ],
      nextjs: [
        'Render one semantic `<h1>` per page for the main headline and change logo/navbar headings to `<span>` or `<a>`.',
        'Use `<h2>` → `<h3>` strictly for document structure; apply styling with CSS classes, not heading levels.',
      ],
      html: [
        'Keep one `<h1>` describing the page topic, followed by nested `<h2>`, `<h3>`, etc. without skipping levels.',
        'Use CSS for visual font sizes instead of jumping heading tags.',
      ],
    },
  },
  'image-alt': {
    likelyCause:
      'One or more `<img>` tags are missing an `alt` attribute (or have empty `alt=""` on meaningful images).',
    steps: {
      wordpress: [
        'Open Media → Library (or the Image block in your editor) and add concise, factual Alt Text describing each meaningful image.',
        'For purely decorative icons/dividers, keep `alt=""` intentionally.',
      ],
      nextjs: [
        'Add a descriptive `alt` prop to every `<Image>` / `<img>` component (use `alt=""` only for decorative graphics).',
        'If images come from a CMS, validate or store alt text alongside the image asset.',
      ],
      html: [
        'Add `alt="Concise description of the image"` to every meaningful `<img>` tag.',
        'Avoid keyword stuffing; keep alt text accurate to what the image actually shows.',
      ],
    },
  },
  canonical: {
    likelyCause:
      'The page is missing `<link rel="canonical">`, uses a relative/invalid URL, or points to an unintended URL.',
    steps: {
      wordpress: [
        'Enable canonical URLs in Yoast SEO / Rank Math (they generate self-referencing canonicals automatically).',
        'Check the Advanced tab on affected pages to remove stale manual canonical overrides.',
      ],
      nextjs: [
        'Set `metadataBase` in `app/layout.tsx` and define `alternates: { canonical: "/path" }` per route via `generateMetadata()`.',
        'Make sure canonical URLs match the final `https://` URL and trailing-slash convention.',
      ],
      html: [
        'Add `<link rel="canonical" href="https://example.com/exact-page/">` inside `<head>`.',
        'Point to the preferred absolute `https://` URL without tracking parameters.',
      ],
    },
  },
  'open-graph': {
    likelyCause:
      'Essential Open Graph tags (`og:title`, `og:description`, `og:image`, `og:url`) are missing or incomplete.',
    steps: {
      wordpress: [
        'Enable Open Graph output in Yoast SEO / Rank Math (Social tab) and set a default Featured Image / social share image.',
        'Ensure no second plugin outputs conflicting `og:*` tags.',
      ],
      nextjs: [
        'Add an `openGraph` object (`title`, `description`, `url`, `images`) in `metadata` or `generateMetadata()`.',
        'Optionally place an `opengraph-image.png` file in `app/` or the route segment.',
      ],
      html: [
        'Add `<meta property="og:title">`, `og:description`, `og:url`, and `og:image` inside `<head>`.',
        'Use an absolute `https://` URL for `og:image` (typically 1200×630).',
      ],
    },
  },
  'structured-data': {
    likelyCause:
      'No valid JSON-LD `<script type="application/ld+json">` was found, or the JSON failed parsing / missed `@context` or `@type`.',
    steps: {
      wordpress: [
        'Enable schema output in Yoast SEO / Rank Math and verify the page type matches the content (Article, WebPage, FAQ, etc.).',
        'If using custom JSON-LD snippets, validate the JSON syntax (no trailing commas, unescaped quotes) and include only facts visible on the page.',
      ],
      nextjs: [
        'Render valid JSON-LD using `JSON.stringify()` with `"@context": "https://schema.org"` and an accurate `"@type"`.',
        'Sanitize any dynamic strings (`<` → `\\u003c`) and never include unverified prices, ratings, or reviews.',
      ],
      html: [
        'Add a `<script type="application/ld+json">` block containing valid JSON with `@context` and `@type`.',
        'Validate markup with Google’s Rich Results Test and remove any invented ratings, reviews, or prices.',
      ],
    },
  },
  'broken-links': {
    likelyCause:
      'One or more links on the page point to URLs returning HTTP 4xx errors (deleted pages, typos, or moved targets).',
    steps: {
      wordpress: [
        'Edit the affected post/page (or shared menu/footer template) and update or remove the broken link.',
        'For internal moved pages, add a 301 redirect in your SEO/Redirection plugin.',
      ],
      nextjs: [
        'Search your codebase for the broken `href` and fix the typo or point `<Link href="…">` to an active route.',
        'Add permanent redirects in `next.config.*` if old routes are linked externally.',
      ],
      html: [
        'Fix the typo or remove the dead `<a href="…">` tag in the HTML or shared include template.',
        'Verify the target returns HTTP 200 (or 301 to a healthy page).',
      ],
    },
  },
  redirects: {
    likelyCause:
      'The URL goes through one or more redirects (e.g., HTTP → HTTPS, trailing slash, or multi-hop redirect chain).',
    steps: {
      wordpress: [
        'Update internal links and sitemap URLs to point directly to the final destination URL.',
        'Flatten stacked redirects in your Redirection plugin, `.htaccess`, or Cloudflare rules to a single 301 hop.',
      ],
      nextjs: [
        'Check `trailingSlash` in `next.config.*` and update internal `<Link>` hrefs to match the canonical URL.',
        'Collapse chained redirects in `next.config.*` / `middleware.ts` into a single permanent redirect.',
      ],
      html: [
        'Update `<a href>`, canonical, and sitemap URLs to the final resolved URL.',
        'Simplify web-server rewrite rules so redirects finish in one 301 hop.',
      ],
    },
  },
  'robots-txt': {
    likelyCause:
      '`/robots.txt` is missing, unreadable, or blocks crawling of this URL.',
    steps: {
      wordpress: [
        'Check Settings → Reading and Yoast/Rank Math → Tools → File Editor for unintended `Disallow: /` rules.',
        'Ensure `/robots.txt` returns HTTP 200 and lists your `Sitemap:` URL.',
      ],
      nextjs: [
        'Add `app/robots.ts` returning allowed rules and your `sitemap` URL.',
        'Confirm you are not blocking public page routes with `disallow`.',
      ],
      html: [
        'Create `/robots.txt` at your site root with `User-agent: *`, allow rules for public pages, and `Sitemap: https://…/sitemap.xml`.',
      ],
    },
  },
  sitemap: {
    likelyCause:
      'No valid XML sitemap was found in `robots.txt` or at `/sitemap.xml`, or the sitemap XML returned an error.',
    steps: {
      wordpress: [
        'Enable XML Sitemaps in Yoast SEO / Rank Math (usually `/sitemap_index.xml`) and reference it in `robots.txt`.',
        'Flush permalinks if the sitemap URL returns 404.',
      ],
      nextjs: [
        'Add `app/sitemap.ts` generating all canonical public URLs with valid absolute `https://` locations.',
        'Reference it in `app/robots.ts`.',
      ],
      html: [
        'Generate a valid UTF-8 XML sitemap (`<urlset>` or `<sitemapindex>`) at `/sitemap.xml`.',
        'Include only canonical, indexable 200-status URLs and list it in `robots.txt`.',
      ],
    },
  },
  // Site-wide checks
  'broken-internal-links': {
    likelyCause:
      'Multiple pages link to internal URLs that return 4xx errors (often caused by a dead link in a shared header, footer, or old slug).',
    steps: {
      wordpress: [
        'Check Appearance → Menus, footer widgets, and Elementor global templates for the broken URL first.',
        'Add a 301 redirect for renamed/deleted slugs and update remaining in-content links.',
      ],
      nextjs: [
        'Update shared navigation/footer components and search the repo for the broken path.',
        'Add a permanent redirect in `next.config.*` if old URLs should forward.',
      ],
      html: [
        'Fix the broken `href` in shared navigation/footer templates, then update individual pages.',
        'Add server-level 301 redirects for retired paths.',
      ],
    },
  },
  'duplicate-titles': {
    likelyCause:
      'Two or more indexable pages share the exact same `<title>` text, typically from a generic template or copied pages.',
    steps: {
      wordpress: [
        'Review Yoast/Rank Math SEO titles for each URL in the group and make each title specific to its page topic.',
        'If duplicates are intentionally similar variations, consider consolidating or setting canonical/noindex appropriately.',
      ],
      nextjs: [
        'Ensure `generateMetadata()` incorporates unique route data (title, product/item name) rather than reusing a static layout title.',
      ],
      html: [
        'Write a unique, descriptive `<title>` for every indexable page in the group.',
        'Check server-side templates to confirm dynamic title variables are injected properly.',
      ],
    },
  },
  'duplicate-descriptions': {
    likelyCause:
      'Two or more indexable pages share the exact same meta description (often a site-wide fallback tag).',
    steps: {
      wordpress: [
        'Write unique meta descriptions in Yoast/Rank Math for each affected URL.',
        'Remove hardcoded duplicate `<meta name="description">` tags from `header.php`.',
      ],
      nextjs: [
        'Override `description` per route in `metadata` or `generateMetadata()` instead of relying only on `app/layout.tsx`.',
      ],
      html: [
        'Give each indexable page a distinct `<meta name="description">` matching that page’s actual content.',
      ],
    },
  },
  'sitemap-url-health': {
    likelyCause:
      'URLs listed in the sitemap redirect, return errors, are marked `noindex`, or were not yet checked.',
    steps: {
      wordpress: [
        'Verify your SEO plugin excludes drafts, redirected URLs, and `noindex` pages from the sitemap.',
        'Re-save permalinks and regenerate the sitemap cache.',
      ],
      nextjs: [
        'Filter `app/sitemap.ts` so it outputs only final canonical, indexable HTTP 200 URLs.',
      ],
      html: [
        'Remove redirected, 4xx/5xx, and `noindex` URLs from `sitemap.xml`, replacing redirects with their final destination URLs.',
      ],
    },
  },
  'orphan-sitemap-pages': {
    likelyCause:
      'Sitemap URLs had no discovered internal links pointing to them from other crawled pages.',
    steps: {
      wordpress: [
        'Add relevant internal links from your main navigation, hub/category pages, or related posts to important pages.',
        'Remove obsolete pages from your sitemap if they are no longer meant to be discovered.',
      ],
      nextjs: [
        'Link to those routes from category indexes, navigation, or related-content sections using `<Link>`.',
        'Prune retired routes from `app/sitemap.ts`.',
      ],
      html: [
        'Add contextual internal links from index/hub pages so crawlers and visitors can reach these URLs.',
        'Note: if a crawl was marked partial, re-run a full crawl before removing URLs.',
      ],
    },
  },
};

const DEFAULT_FIX_GUIDE: StaticFixGuide = {
  likelyCause: 'This check detected a configuration or markup issue on the affected page(s).',
  steps: {
    wordpress: [
      'Inspect the affected page and its shared theme/SEO plugin settings, update the configuration, clear cache, and re-scan.',
    ],
    nextjs: [
      'Inspect the affected route’s `page.tsx`, shared `layout.tsx`, or `next.config.*`, deploy the fix, and re-scan.',
    ],
    html: [
      'Update the HTML or server configuration flagged in the evidence below and re-scan to verify.',
    ],
  },
};

export function getStaticFixGuide(checkId: string): StaticFixGuide {
  return STATIC_FIX_GUIDES[checkId] ?? DEFAULT_FIX_GUIDE;
}
