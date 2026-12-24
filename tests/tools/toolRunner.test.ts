import { describe, expect, it, vi } from 'vitest';
import type { RobotsInfo } from '@/lib/fetcher/robots';
import type { SitemapInfo } from '@/lib/fetcher/sitemap';
import { INTERACTIVE_TOOL_LIST_SLUGS, SEO_TOOLS, getToolBySlug } from '@/lib/seo/toolsCatalog';
import {
  INTERACTIVE_TOOL_SLUGS,
  runFocusedTool,
  type ToolRunnerDeps,
} from '@/lib/services/toolRunner';

const mockRateLimitState = vi.hoisted(() => ({
  allowed: true,
  bucket: '',
  limit: 0,
}));

const mockSessionState = vi.hoisted(() => ({
  user: null as { id: string; email: string; name: string; image: null; plan: 'free' } | null,
}));

vi.mock('@/lib/auth', () => ({
  getSessionUser: vi.fn(async () => mockSessionState.user),
}));

vi.mock('@/lib/security/rateLimiter', () => ({
  checkRateLimit: vi.fn(async (params: { bucket: string; limit: number }) => {
    mockRateLimitState.bucket = params.bucket;
    mockRateLimitState.limit = params.limit;
    return {
      allowed: mockRateLimitState.allowed,
      limit: params.limit,
      remaining: mockRateLimitState.allowed ? params.limit - 1 : 0,
      resetAt: Date.now() + 60_000,
      retryAfterSeconds: 120,
    };
  }),
}));

vi.mock('@/lib/security/clientIp', () => ({
  ClientIpResolutionError: class ClientIpResolutionError extends Error {},
  getHashedClientKey: () => 'hashed-guest-key',
}));

function makeHtml(extra = ''): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Example SEO Page — Complete Guide</title>
  <meta name="description" content="A helpful, clear page description explaining what this example page covers for visitors and search engines." />
  <link rel="canonical" href="https://example.com/" />
  <meta property="og:title" content="Example OG Title" />
  <meta property="og:description" content="Example OG Description" />
  <meta property="og:image" content="https://example.com/og.png" />
  <meta property="og:url" content="https://example.com/" />
  <script type="application/ld+json">{"@context":"https://schema.org","@type":"WebSite","name":"Example"}</script>
</head>
<body>
  <h1>Main Heading</h1>
  <h2>Section Two</h2>
  <img src="/a.png" alt="Chart" />
  <img src="/b.png" />
  <a href="https://example.com/good">Good Link</a>
  <a href="https://example.com/broken">Broken Link</a>
  ${extra}
</body>
</html>`;
}

function makeDeps(overrides: Partial<ToolRunnerDeps> = {}): ToolRunnerDeps {
  const defaultRobots: RobotsInfo = {
    checked: true,
    url: 'https://example.com/robots.txt',
    found: true,
    status: 200,
    allowedForTarget: true,
    crawlDelayMs: null,
    sitemapUrls: ['https://example.com/sitemap.xml'],
    rawText: 'User-agent: *\nAllow: /\nSitemap: https://example.com/sitemap.xml',
    error: null,
    isAllowed: () => true,
  };
  const defaultSitemap: SitemapInfo = {
    checked: true,
    found: true,
    url: 'https://example.com/sitemap.xml',
    source: 'robots_txt',
    status: 200,
    urlCount: 12,
    isIndex: false,
    validXml: true,
    error: null,
  };
  return {
    fetchRobotsFn: vi.fn(async () => defaultRobots),
    fetchSitemapFn: vi.fn(async () => defaultSitemap),
    fetchPageFn: vi.fn(async (url: string) => ({
      url,
      status: 200,
      headers: { 'content-type': 'text/html' },
      text: makeHtml(),
      body: Buffer.from(makeHtml(), 'utf8'),
      bytes: makeHtml().length,
      redirectChain: [],
      contentType: 'text/html',
      responseTimeMs: 42,
      pinnedIp: '93.184.216.34',
    })),
    linkChecker: vi.fn(async (url: string) =>
      url.includes('broken')
        ? { url, status: 404, ok: false, outcome: 'broken' as const }
        : { url, status: 200, ok: true, outcome: 'ok' as const }
    ),
    fetchCruxFn: vi.fn(async () => ({
      source: 'crux' as const,
      status: 'available' as const,
      lcpMs: 1800,
      inpMs: 120,
      cls: 0.04,
      formFactor: 'PHONE' as const,
      originFallback: false,
      note: 'URL-level CrUX',
      fetchedAt: new Date('2026-12-25T00:00:00.000Z'),
    })),
    fetchPsiFn: vi.fn(async () => ({
      source: 'pagespeed' as const,
      status: 'available' as const,
      lcpMs: 2100,
      cls: 0.02,
      tbtMs: 190,
      performanceScore: 91,
      strategy: 'mobile' as const,
      note: 'PSI Lab',
      fetchedAt: new Date('2026-12-25T00:00:00.000Z'),
    })),
    ...overrides,
  };
}

describe('Focused SEO Tools — independent execution, catalog, and security', () => {
  it('exposes all 10 interactive tools in catalog with unique titles and descriptions while preserving legacy guides', () => {
    expect(INTERACTIVE_TOOL_LIST_SLUGS).toEqual(INTERACTIVE_TOOL_SLUGS);
    expect(INTERACTIVE_TOOL_LIST_SLUGS).toHaveLength(10);

    const titles = new Set<string>();
    const descs = new Set<string>();
    for (const slug of INTERACTIVE_TOOL_LIST_SLUGS) {
      const def = getToolBySlug(slug);
      expect(def).toBeDefined();
      titles.add(def!.seoTitle);
      descs.add(def!.metaDescription);
    }
    expect(titles.size).toBe(10);
    expect(descs.size).toBe(10);

    // Legacy guide pages remain intact for SEO backwards compatibility
    for (const legacy of [
      'website-seo-checker',
      'meta-tag-analyzer',
      'xml-sitemap-checker',
      'robots-txt-checker',
      'heading-and-alt-text-checker',
    ]) {
      expect(SEO_TOOLS.some((t) => t.slug === legacy)).toBe(true);
    }
  });

  it('executes ONLY the requested check modules for each of the 10 tools', async () => {
    const cases: Array<{ tool: (typeof INTERACTIVE_TOOL_SLUGS)[number]; expectedIds: string[] }> = [
      { tool: 'title-and-meta-description-checker', expectedIds: ['title', 'meta-description'] },
      { tool: 'heading-structure-checker', expectedIds: ['headings'] },
      { tool: 'image-alt-text-checker', expectedIds: ['image-alt'] },
      { tool: 'broken-link-checker', expectedIds: ['broken-links'] },
      { tool: 'robots-txt-and-sitemap-checker', expectedIds: ['robots-txt', 'sitemap'] },
      { tool: 'canonical-and-noindex-checker', expectedIds: ['canonical', 'noindex'] },
      { tool: 'open-graph-preview', expectedIds: ['open-graph'] },
      { tool: 'structured-data-checker', expectedIds: ['structured-data'] },
      { tool: 'mobile-viewport-checker', expectedIds: ['viewport'] },
      { tool: 'core-web-vitals-checker', expectedIds: [] },
    ];

    for (const c of cases) {
      const deps = makeDeps();
      const res = await runFocusedTool({
        tool: c.tool,
        normalizedUrl: 'https://example.com/',
        maxBrokenLinkChecks: 10,
        deps,
      });
      expect(res.checks.map((x) => x.id)).toEqual(c.expectedIds);

      if (c.tool === 'robots-txt-and-sitemap-checker') {
        // Must NEVER fetch page HTML!
        expect(deps.fetchPageFn).not.toHaveBeenCalled();
      }
      if (c.tool === 'core-web-vitals-checker') {
        expect(deps.fetchPageFn).not.toHaveBeenCalled();
        // Field INP (120ms) and Lab TBT (190ms) remain strictly separated
        expect(res.details?.coreWebVitals?.field.inpMs).toBe(120);
        expect(res.details?.coreWebVitals?.lab.tbtMs).toBe(190);
      }
    }
  });

  it('does NOT block robots.txt & sitemap tool when robots.txt disallows target, but blocks page-HTML tools', async () => {
    const disallowedRobots: RobotsInfo = {
      checked: true,
      url: 'https://example.com/robots.txt',
      found: true,
      status: 200,
      allowedForTarget: false,
      crawlDelayMs: null,
      sitemapUrls: ['https://example.com/sitemap.xml'],
      rawText: 'User-agent: *\nDisallow: /',
      error: null,
      isAllowed: () => false,
    };

    const deps = makeDeps({ fetchRobotsFn: vi.fn(async () => disallowedRobots) });

    // Tool 5 MUST still inspect robots.txt & sitemap
    const robotsRes = await runFocusedTool({
      tool: 'robots-txt-and-sitemap-checker',
      normalizedUrl: 'https://example.com/',
      deps,
    });
    expect(robotsRes.robotsBlocked).toBe(false);
    expect(robotsRes.checks.map((c) => c.id)).toEqual(['robots-txt', 'sitemap']);
    expect(deps.fetchPageFn).not.toHaveBeenCalled();

    // HTML tool MUST respect Disallow and NOT fetch page content
    const titleRes = await runFocusedTool({
      tool: 'title-and-meta-description-checker',
      normalizedUrl: 'https://example.com/',
      deps,
    });
    expect(titleRes.robotsBlocked).toBe(true);
    expect(titleRes.checks).toEqual([]);
    expect(deps.fetchPageFn).not.toHaveBeenCalled();
  });

  it('enforces auth on Core Web Vitals, SSRF rejection, cross-origin check, and rate limits on POST /api/tools/run', async () => {
    const { POST } = await import('@/app/api/tools/run/route');

    // Cross-origin blocked (403)
    const badOrigin = await POST(
      new Request('http://localhost:3000/api/tools/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', origin: 'https://evil.example' },
        body: JSON.stringify({ tool: 'title-and-meta-description-checker', url: 'https://example.com' }),
      }) as never
    );
    expect(badOrigin.status).toBe(403);

    // Core Web Vitals blocked for guests (401)
    mockSessionState.user = null;
    const guestVitals = await POST(
      new Request('http://localhost:3000/api/tools/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ tool: 'core-web-vitals-checker', url: 'https://example.com' }),
      }) as never
    );
    expect(guestVitals.status).toBe(401);

    // Rate limited returns 429 with Retry-After
    mockRateLimitState.allowed = false;
    const limited = await POST(
      new Request('http://localhost:3000/api/tools/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ tool: 'broken-link-checker', url: 'https://example.com' }),
      }) as never
    );
    expect(limited.status).toBe(429);
    expect(limited.headers.get('Retry-After')).toBe('120');
    expect(mockRateLimitState.bucket).toBe('tool-broken-links');
    expect(mockRateLimitState.limit).toBe(10); // Guest broken-link cap

    // SSRF private IP blocked (400)
    mockRateLimitState.allowed = true;
    const ssrf = await POST(
      new Request('http://localhost:3000/api/tools/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ tool: 'open-graph-preview', url: 'http://127.0.0.1/secret' }),
      }) as never
    );
    expect(ssrf.status).toBe(400);
  });
});
