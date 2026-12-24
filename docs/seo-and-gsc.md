# SEO Doctor — Google Search Console & Technical SEO Setup

## 1. Environment Variables
Set these before deploying to production:

```env
NEXT_PUBLIC_SITE_URL=https://your-domain.com
GOOGLE_SITE_VERIFICATION=<token-from-gsc-html-tag-method>
```

- `NEXT_PUBLIC_SITE_URL` powers canonical URLs, `robots.txt`, `sitemap.xml`, Open Graph URLs, and JSON-LD structured data (falling back to `AUTH_URL` if unset).
- `GOOGLE_SITE_VERIFICATION` automatically outputs `<meta name="google-site-verification" content="..." />` in `src/app/layout.tsx`.

## 2. Google Search Console Verification
1. Open [Google Search Console](https://search.google.com/search-console).
2. Add a **Domain** property (DNS TXT record — recommended) or **URL prefix** property using the HTML tag token in `GOOGLE_SITE_VERIFICATION`.
3. Deploy and click **Verify**.

## 3. Submit XML Sitemap
1. Confirm `https://your-domain.com/sitemap.xml` returns HTTP `200` with `application/xml`.
2. Confirm `https://your-domain.com/robots.txt` returns HTTP `200`, allows `/`, `/tools`, `/guides`, disallows `/api/`, `/scans/`, `/billing/`, and references `Sitemap: https://your-domain.com/sitemap.xml`.
3. In GSC → **Sitemaps**, submit `sitemap.xml`.

## 4. URL Inspection & Indexing Monitoring
Inspect these canonical pages first:
- `/`
- `/tools`
- `/tools/website-seo-checker`
- `/tools/meta-tag-analyzer`
- `/tools/broken-link-checker`
- `/tools/xml-sitemap-checker`
- `/tools/robots-txt-checker`
- `/tools/structured-data-checker`
- `/tools/heading-and-alt-text-checker`
- `/tools/core-web-vitals-checker`
- `/tools/mobile-viewport-checker`
- `/guides` and all 5 `/guides/*` articles

Private routes (`/scans`, `/scans/*`, `/billing`) emit `noindex, nofollow` and are disallowed in `robots.txt`.

## 5. Rich Results Testing & Performance Monitoring
- Test `/`, `/tools/website-seo-checker`, and `/guides/how-to-perform-a-website-seo-audit` in [Google Rich Results Test](https://search.google.com/test/rich-results).
- Verify structured data contains **no fake ratings, reviews, or unverified prices**.
- Monitor **Core Web Vitals** (CrUX field data) in GSC once sufficient public Chrome traffic accumulates.
- Monitor **Search Performance** queries and CTR for tool-specific pages without adding keyword stuffing.
