import type { AppEnv } from '@/lib/env';

export interface EffectiveCrawlLimits {
  /** null means unlimited pages (default when CRAWL_MAX_PAGES_LIMIT is 0 or unset). */
  pageLimit: number | null;
  /** Always null (no total crawl duration cap; per-request timeouts still apply). */
  maxDurationMs: null;
  /** Always null (no crawl depth cap; URL-trap protection stops endless loops). */
  maxDepth: null;
  /** Always null (all sitemap files fetched; cyclic indexes are skipped). */
  maxSitemapFiles: null;
  /** Always null (no sitemap index nesting depth cap; cycles are skipped). */
  maxSitemapDepth: null;
  /** Always null (all unique same-host sitemap URLs collected). */
  maxSitemapUrls: null;
  /** Always null (no Playwright page-count cap). */
  maxPlaywrightPages: null;
  /** Always null (each unique external link checked once and cached per scan). */
  maxExternalLinks: null;
}

/**
 * Resolves effective crawl limits.
 *
 * Site scans check ALL pages by default with no hidden caps on total duration,
 * crawl depth, sitemap files/depth/URLs, Playwright page count, or external
 * links. `CRAWL_MAX_PAGES_LIMIT` is kept solely as an optional server cap where
 * `0` or unset means unlimited. Per-request timeouts, response size limits,
 * robots.txt, per-host delay, SSRF protection, URL-trap detection, and Cancel
 * remain enforced unconditionally.
 */
export function resolveEffectiveCrawlLimits(
  requestedPageLimit: number | null | undefined,
  env: Pick<AppEnv, 'CRAWL_MAX_PAGES_LIMIT'>
): EffectiveCrawlLimits {
  const serverMax = env.CRAWL_MAX_PAGES_LIMIT ?? 0; // 0 = unlimited
  const wantsAll =
    requestedPageLimit === null || requestedPageLimit === undefined || requestedPageLimit <= 0;

  let pageLimit: number | null = null;
  if (wantsAll) {
    pageLimit = serverMax > 0 ? serverMax : null;
  } else {
    const floored = Math.max(1, Math.floor(requestedPageLimit));
    pageLimit = serverMax > 0 ? Math.min(floored, serverMax) : floored;
  }

  return {
    pageLimit,
    maxDurationMs: null,
    maxDepth: null,
    maxSitemapFiles: null,
    maxSitemapDepth: null,
    maxSitemapUrls: null,
    maxPlaywrightPages: null,
    maxExternalLinks: null,
  };
}

/** @deprecated Use `resolveEffectiveCrawlLimits` instead. */
export const computeScaledCrawlLimits = resolveEffectiveCrawlLimits;
export type ScaledCrawlLimits = EffectiveCrawlLimits;
