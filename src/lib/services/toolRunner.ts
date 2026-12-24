import * as cheerio from 'cheerio';
import type { CheerioAPI } from 'cheerio';
import type { SerializedScan } from '@/lib/api/scanTypes';
import { checkBrokenLinks } from '@/lib/checks/brokenLinks';
import { checkCanonical } from '@/lib/checks/canonical';
import { checkHeadings } from '@/lib/checks/headings';
import { checkImageAlt } from '@/lib/checks/imageAlt';
import { checkMetaDescription } from '@/lib/checks/metaDescription';
import { checkNoindex } from '@/lib/checks/noindex';
import { checkOpenGraph } from '@/lib/checks/openGraph';
import { checkRobotsTxt } from '@/lib/checks/robotsTxt';
import { checkSitemap } from '@/lib/checks/sitemap';
import { checkStructuredData } from '@/lib/checks/structuredData';
import { checkTitle } from '@/lib/checks/title';
import type { CheckContext, CheckResult } from '@/lib/checks/types';
import { checkViewport } from '@/lib/checks/viewport';
import { getEnv } from '@/lib/env';
import { fetchRobotsTxt, type RobotsInfo } from '@/lib/fetcher/robots';
import { fetchSitemapInfo, type SitemapInfo } from '@/lib/fetcher/sitemap';
import { safeFetch, SafeFetchError, type RedirectHop, type SafeFetchResult } from '@/lib/security/safeFetch';
import { fetchCruxFieldVitals } from '@/lib/services/crux';
import { fetchPageSpeedLabVitals } from '@/lib/services/pagespeed';

export const INTERACTIVE_TOOL_SLUGS = [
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

export type InteractiveToolSlug = (typeof INTERACTIVE_TOOL_SLUGS)[number];

export function isInteractiveToolSlug(slug: string): slug is InteractiveToolSlug {
  return (INTERACTIVE_TOOL_SLUGS as readonly string[]).includes(slug);
}

export interface ToolHeadingItem {
  level: number;
  text: string;
}

export interface ToolMissingAltItem {
  src: string;
  reason: 'missing_alt' | 'empty_alt';
}

export interface ToolStructuredDataBlock {
  index: number;
  valid: boolean;
  types: string[];
  error: string | null;
}

export interface ToolRunResponse {
  tool: InteractiveToolSlug;
  inputUrl: string;
  finalUrl: string | null;
  httpStatus: number | null;
  robotsBlocked: boolean;
  blockedMessage: string | null;
  checks: CheckResult[];
  durationMs: number;
  limitsApplied?: {
    maxBrokenLinkChecks?: number;
    requiresSignIn?: boolean;
  };
  details?: {
    titleMeta?: {
      title: string | null;
      titleLength: number;
      metaDescription: string | null;
      metaDescriptionLength: number;
    };
    headings?: ToolHeadingItem[];
    images?: {
      total: number;
      missingAltCount: number;
      emptyAltCount: number;
      samples: ToolMissingAltItem[];
    };
    canonicalNoindex?: {
      canonical: string | null;
      metaRobots: string | null;
      xRobotsTag: string | null;
    };
    openGraph?: {
      title: string | null;
      description: string | null;
      image: string | null;
      url: string | null;
      siteName: string | null;
      type: string | null;
      fallbackTitle: string | null;
      fallbackDescription: string | null;
    };
    structuredData?: {
      blockCount: number;
      blocks: ToolStructuredDataBlock[];
    };
    viewport?: {
      content: string | null;
      foundInHead: boolean;
      foundInRawHtml: boolean;
    };
    robotsSitemap?: {
      robotsUrl: string;
      robotsFound: boolean;
      robotsStatus: number | null;
      allowedForTarget: boolean | null;
      crawlDelayMs: number | null;
      sitemapUrls: string[];
      robotsSnippet: string | null;
      sitemap: SitemapInfo;
    };
    coreWebVitals?: SerializedScan['coreWebVitals'];
  };
}

export interface ToolRunnerDeps {
  fetchPageFn?: (url: string) => Promise<SafeFetchResult>;
  fetchRobotsFn?: (url: string) => Promise<RobotsInfo>;
  fetchSitemapFn?: (url: string, robotsSitemaps: string[]) => Promise<SitemapInfo>;
  fetchCruxFn?: typeof fetchCruxFieldVitals;
  fetchPsiFn?: typeof fetchPageSpeedLabVitals;
  linkChecker?: CheckContext['linkChecker'];
}

function collectJsonLdTypes(node: unknown, out: Set<string>): void {
  if (!node) return;
  if (Array.isArray(node)) {
    for (const item of node) collectJsonLdTypes(item, out);
    return;
  }
  if (typeof node === 'object') {
    const obj = node as Record<string, unknown>;
    const t = obj['@type'];
    if (typeof t === 'string' && t.trim()) out.add(t.trim());
    if (Array.isArray(t)) {
      for (const item of t) {
        if (typeof item === 'string' && item.trim()) out.add(item.trim());
      }
    }
    if (Array.isArray(obj['@graph'])) {
      collectJsonLdTypes(obj['@graph'], out);
    }
  }
}

function buildEmptyContext(initialUrl: string, robots: RobotsInfo | null): CheckContext {
  return {
    initialUrl,
    finalUrl: null,
    httpStatus: null,
    headers: {},
    redirectChain: [],
    html: null,
    $: null,
    robots,
    sitemap: null,
  };
}

function buildHtmlDetails(
  tool: InteractiveToolSlug,
  $: CheerioAPI,
  html: string,
  headers: Record<string, string>
): ToolRunResponse['details'] {
  if (tool === 'title-and-meta-description-checker') {
    const title = $('head > title').first().text().trim() || $('title').first().text().trim() || null;
    const desc =
      $('meta[name="description" i]').first().attr('content')?.trim() || null;
    return {
      titleMeta: {
        title,
        titleLength: title?.length ?? 0,
        metaDescription: desc,
        metaDescriptionLength: desc?.length ?? 0,
      },
    };
  }

  if (tool === 'heading-structure-checker') {
    const headings: ToolHeadingItem[] = [];
    $('h1, h2, h3, h4, h5, h6').each((_i, el) => {
      if (headings.length >= 100) return false;
      const tag = (el as { tagName?: string }).tagName?.toLowerCase() ?? '';
      const level = Number.parseInt(tag.slice(1), 10);
      if (level >= 1 && level <= 6) {
        const text = $(el).text().replace(/\s+/g, ' ').trim();
        headings.push({ level, text: text.slice(0, 200) || '(empty heading)' });
      }
      return undefined;
    });
    return { headings };
  }

  if (tool === 'image-alt-text-checker') {
    let total = 0;
    let missingAltCount = 0;
    let emptyAltCount = 0;
    const samples: ToolMissingAltItem[] = [];
    $('img').each((_i, el) => {
      total += 1;
      const alt = $(el).attr('alt');
      const src = ($(el).attr('src') || $(el).attr('data-src') || '(no src)').trim().slice(0, 300);
      if (alt === undefined) {
        missingAltCount += 1;
        if (samples.length < 50) samples.push({ src, reason: 'missing_alt' });
      } else if (alt.trim() === '') {
        emptyAltCount += 1;
        if (samples.length < 50) samples.push({ src, reason: 'empty_alt' });
      }
    });
    return {
      images: { total, missingAltCount, emptyAltCount, samples },
    };
  }

  if (tool === 'canonical-and-noindex-checker') {
    return {
      canonicalNoindex: {
        canonical: $('link[rel="canonical" i]').first().attr('href')?.trim() || null,
        metaRobots: $('meta[name="robots" i]').first().attr('content')?.trim() || null,
        xRobotsTag: headers['x-robots-tag']?.trim() || null,
      },
    };
  }

  if (tool === 'open-graph-preview') {
    const getMeta = (prop: string) =>
      $(`meta[property="${prop}" i]`).first().attr('content')?.trim() ||
      $(`meta[name="${prop}" i]`).first().attr('content')?.trim() ||
      null;
    return {
      openGraph: {
        title: getMeta('og:title'),
        description: getMeta('og:description'),
        image: getMeta('og:image'),
        url: getMeta('og:url'),
        siteName: getMeta('og:site_name'),
        type: getMeta('og:type'),
        fallbackTitle: $('title').first().text().trim() || null,
        fallbackDescription: $('meta[name="description" i]').first().attr('content')?.trim() || null,
      },
    };
  }

  if (tool === 'structured-data-checker') {
    const blocks: ToolStructuredDataBlock[] = [];
    $('script[type="application/ld+json" i]').each((idx, el) => {
      if (blocks.length >= 25) return false;
      const raw = $(el).text().trim();
      if (!raw) {
        blocks.push({ index: idx + 1, valid: false, types: [], error: 'Empty JSON-LD script block.' });
        return undefined;
      }
      try {
        const parsed: unknown = JSON.parse(raw);
        const typeSet = new Set<string>();
        collectJsonLdTypes(parsed, typeSet);
        blocks.push({
          index: idx + 1,
          valid: true,
          types: [...typeSet],
          error: null,
        });
      } catch (err) {
        blocks.push({
          index: idx + 1,
          valid: false,
          types: [],
          error: err instanceof Error ? err.message : 'Invalid JSON syntax.',
        });
      }
      return undefined;
    });
    return {
      structuredData: { blockCount: blocks.length, blocks },
    };
  }

  if (tool === 'mobile-viewport-checker') {
    const headVp = $('head meta[name="viewport" i]').first().attr('content')?.trim() || null;
    const anyVp = $('meta[name="viewport" i]').first().attr('content')?.trim() || null;
    const foundInRawHtml = /<meta[^>]*name=["']viewport["'][^>]*>/i.test(html);
    return {
      viewport: {
        content: headVp ?? anyVp,
        foundInHead: Boolean(headVp),
        foundInRawHtml,
      },
    };
  }

  return undefined;
}

/**
 * Executes a single focused SEO tool reusing the existing check modules,
 * `safeFetch` SSRF protection, `robots.txt` rules, and vitals services.
 * Never runs the full audit and never creates a scan record.
 */
export async function runFocusedTool(params: {
  tool: InteractiveToolSlug;
  normalizedUrl: string;
  maxBrokenLinkChecks?: number;
  deps?: ToolRunnerDeps;
}): Promise<ToolRunResponse> {
  const startedAt = Date.now();
  const env = getEnv();
  const { tool, normalizedUrl, deps } = params;

  const fetchRobots = deps?.fetchRobotsFn ?? fetchRobotsTxt;
  const fetchSitemap = deps?.fetchSitemapFn ?? fetchSitemapInfo;
  const fetchPage =
    deps?.fetchPageFn ??
    ((u: string) =>
      safeFetch(u, {
        maxBytes: env.FETCH_MAX_BYTES,
        timeoutMs: env.FETCH_TIMEOUT_MS,
        maxRedirects: env.MAX_REDIRECTS,
        userAgent: env.SCAN_USER_AGENT,
      }));

  // Tool 10: Core Web Vitals (CrUX field + PSI lab only; no HTML fetch).
  if (tool === 'core-web-vitals-checker') {
    const fetchCrux = deps?.fetchCruxFn ?? fetchCruxFieldVitals;
    const fetchPsi = deps?.fetchPsiFn ?? fetchPageSpeedLabVitals;
    const [field, lab] = await Promise.all([
      fetchCrux(normalizedUrl),
      fetchPsi(normalizedUrl),
    ]);

    return {
      tool,
      inputUrl: normalizedUrl,
      finalUrl: normalizedUrl,
      httpStatus: null,
      robotsBlocked: false,
      blockedMessage: null,
      checks: [],
      durationMs: Date.now() - startedAt,
      limitsApplied: { requiresSignIn: true },
      details: {
        coreWebVitals: {
          field: {
            ...field,
            fetchedAt: field.fetchedAt.toISOString(),
          },
          lab: {
            ...lab,
            fetchedAt: lab.fetchedAt.toISOString(),
          },
        },
      },
    };
  }

  // Tool 5: robots.txt & sitemap checker.
  // MUST NOT block inspecting robots.txt due to robots.txt disallow rules,
  // and NEVER fetches target page HTML.
  if (tool === 'robots-txt-and-sitemap-checker') {
    const robots = await fetchRobots(normalizedUrl);
    const sitemap = await fetchSitemap(normalizedUrl, robots.sitemapUrls);
    const ctx: CheckContext = {
      ...buildEmptyContext(normalizedUrl, robots),
      sitemap,
    };
    const [robotsResult, sitemapResult] = await Promise.all([
      Promise.resolve(checkRobotsTxt(ctx)),
      Promise.resolve(checkSitemap(ctx)),
    ]);

    return {
      tool,
      inputUrl: normalizedUrl,
      finalUrl: normalizedUrl,
      httpStatus: robots.status,
      robotsBlocked: false,
      blockedMessage: null,
      checks: [robotsResult, sitemapResult],
      durationMs: Date.now() - startedAt,
      details: {
        robotsSitemap: {
          robotsUrl: robots.url,
          robotsFound: robots.found,
          robotsStatus: robots.status,
          allowedForTarget: robots.allowedForTarget,
          crawlDelayMs: robots.crawlDelayMs,
          sitemapUrls: robots.sitemapUrls,
          robotsSnippet: robots.rawText ? robots.rawText.slice(0, 2000) : null,
          sitemap,
        },
      },
    };
  }

  // Tools 1–4 & 6–9: Always respect robots.txt before fetching target page HTML.
  const robots = await fetchRobots(normalizedUrl);
  if (robots.allowedForTarget === false) {
    return {
      tool,
      inputUrl: normalizedUrl,
      finalUrl: null,
      httpStatus: null,
      robotsBlocked: true,
      blockedMessage: `Crawling this URL is disallowed by ${robots.url}. SEO Doctor respects robots.txt and did not fetch page content.`,
      checks: [],
      durationMs: Date.now() - startedAt,
    };
  }

  let pageRes: SafeFetchResult;
  try {
    pageRes = await fetchPage(normalizedUrl);
  } catch (err) {
    const message =
      err instanceof SafeFetchError
        ? err.message
        : err instanceof Error
          ? err.message
          : 'Failed to fetch target page.';
    return {
      tool,
      inputUrl: normalizedUrl,
      finalUrl: null,
      httpStatus: null,
      robotsBlocked: false,
      blockedMessage: message,
      checks: [],
      durationMs: Date.now() - startedAt,
    };
  }

  const $ = cheerio.load(pageRes.text);
  const brokenCap = params.maxBrokenLinkChecks ?? env.MAX_BROKEN_LINK_CHECKS;
  const ctx: CheckContext = {
    initialUrl: normalizedUrl,
    finalUrl: pageRes.url,
    httpStatus: pageRes.status,
    headers: pageRes.headers,
    redirectChain: (pageRes.redirectChain ?? []) as RedirectHop[],
    html: pageRes.text,
    $,
    robots,
    sitemap: null,
    maxBrokenLinkChecks: brokenCap,
    linkChecker: deps?.linkChecker,
  };

  let checks: CheckResult[] = [];
  if (tool === 'title-and-meta-description-checker') {
    checks = [await checkTitle(ctx), await checkMetaDescription(ctx)];
  } else if (tool === 'heading-structure-checker') {
    checks = [await checkHeadings(ctx)];
  } else if (tool === 'image-alt-text-checker') {
    checks = [await checkImageAlt(ctx)];
  } else if (tool === 'broken-link-checker') {
    checks = [await checkBrokenLinks(ctx)];
  } else if (tool === 'canonical-and-noindex-checker') {
    checks = [await checkCanonical(ctx), await checkNoindex(ctx)];
  } else if (tool === 'open-graph-preview') {
    checks = [await checkOpenGraph(ctx)];
  } else if (tool === 'structured-data-checker') {
    checks = [await checkStructuredData(ctx)];
  } else if (tool === 'mobile-viewport-checker') {
    checks = [await checkViewport(ctx)];
  }

  return {
    tool,
    inputUrl: normalizedUrl,
    finalUrl: pageRes.url,
    httpStatus: pageRes.status,
    robotsBlocked: false,
    blockedMessage: null,
    checks,
    durationMs: Date.now() - startedAt,
    limitsApplied:
      tool === 'broken-link-checker' ? { maxBrokenLinkChecks: brokenCap } : undefined,
    details: buildHtmlDetails(tool, $, pageRes.text, pageRes.headers),
  };
}
