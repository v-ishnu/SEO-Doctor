import * as cheerio from 'cheerio';
import {
  isSameCrawlHost,
  normalizeCrawlUrl,
  prepareFetchUrl,
} from '@/lib/crawler/urlNormalizer';
import { getEnv } from '@/lib/env';
import type { RobotsInfo } from '@/lib/fetcher/robots';
import type { CrawlLimitReason } from '@/lib/models/Scan';
import { safeFetch, SafeFetchError, type SafeFetchOptions, type SafeFetchResult } from '@/lib/security/safeFetch';
import { validateAndNormalizeUrl } from '@/lib/security/urlValidator';

export interface SitemapInfo {
  checked: boolean;
  found: boolean;
  url: string | null;
  source: 'robots_txt' | 'default_path' | 'none';
  status: number | null;
  urlCount: number | null;
  isIndex: boolean;
  validXml: boolean;
  error: string | null;
}

export interface DiscoveredSitemapUrl {
  /** Exact URL as listed in the sitemap (used when fetching). */
  url: string;
  /** Normalized dedupe key. */
  normalizedUrl: string;
  sitemapUrl: string;
}

export interface SitemapCollectionResult {
  sitemapInfo: SitemapInfo;
  /** Empty when streaming via `onUrlBatch` to keep memory flat. */
  urls: DiscoveredSitemapUrl[];
  totalUrlsFound: number;
  filesFetched: number;
  limitsHit: CrawlLimitReason[];
  errors: string[];
}

export type SitemapFetchFn = (url: string, options?: SafeFetchOptions) => Promise<SafeFetchResult>;

export function extractSitemapLocs(xmlText: string): {
  isIndex: boolean;
  isUrlSet: boolean;
  locs: string[];
} {
  const $ = cheerio.load(xmlText, { xmlMode: true });
  const isIndex = $('sitemapindex').length > 0;
  const isUrlSet = $('urlset').length > 0;
  const locs: string[] = [];

  if (isIndex) {
    $('sitemapindex > sitemap > loc').each((_idx, el) => {
      const value = $(el).text().trim();
      if (value) locs.push(value);
    });
  } else if (isUrlSet) {
    $('urlset > url > loc').each((_idx, el) => {
      const value = $(el).text().trim();
      if (value) locs.push(value);
    });
  }

  return { isIndex, isUrlSet, locs };
}

export async function collectSitemapUrls(params: {
  targetUrl: string;
  allowedHostname: string;
  robotsSitemapUrls: string[];
  robots: RobotsInfo | null;
  /** null means unlimited sitemap files (cyclic indexes are still guarded). */
  maxFiles?: number | null;
  /** null means unlimited sitemap index nesting depth. */
  maxDepth?: number | null;
  /** null means unlimited sitemap URLs. */
  maxUrls?: number | null;
  timeoutMs?: number;
  maxBytes?: number;
  userAgent?: string;
  fetchFn?: SitemapFetchFn;
  /** When provided, URLs are flushed in batches instead of held in RAM. */
  onUrlBatch?: (batch: DiscoveredSitemapUrl[]) => Promise<void> | void;
  batchSize?: number;
}): Promise<SitemapCollectionResult> {
  const env = getEnv();
  const resolveCap = (explicit: number | null | undefined): number | null => {
    if (explicit === undefined || explicit === null || explicit <= 0) return null;
    return explicit;
  };
  const maxFiles = resolveCap(params.maxFiles);
  const maxDepth = resolveCap(params.maxDepth);
  const maxUrls = resolveCap(params.maxUrls);
  const timeoutMs = params.timeoutMs ?? env.FETCH_TIMEOUT_MS;
  const maxBytes = params.maxBytes ?? env.AUX_FETCH_MAX_BYTES;
  const userAgent = params.userAgent ?? env.SCAN_USER_AGENT;
  const fetchFn = params.fetchFn ?? safeFetch;
  const onUrlBatch = params.onUrlBatch;
  const batchSize = Math.max(1, params.batchSize ?? 100);

  const parsedTarget = validateAndNormalizeUrl(params.targetUrl);
  const queue: Array<{ url: string; depth: number; source: 'robots_txt' | 'default_path' }> = [];
  const seenFiles = new Set<string>();
  const seenUrlKeys = new Set<string>();
  const collectedUrls: DiscoveredSitemapUrl[] = [];
  let pendingBatch: DiscoveredSitemapUrl[] = [];
  const limitsHit = new Set<CrawlLimitReason>();
  const errors: string[] = [];

  const flushBatch = async () => {
    if (!onUrlBatch || pendingBatch.length === 0) return;
    const toFlush = pendingBatch;
    pendingBatch = [];
    await onUrlBatch(toFlush);
  };

  for (const raw of params.robotsSitemapUrls) {
    const fetchUrl = prepareFetchUrl(raw);
    const dedupeKey = fetchUrl ? normalizeCrawlUrl(fetchUrl) : null;
    if (fetchUrl && dedupeKey && !seenFiles.has(dedupeKey)) {
      seenFiles.add(dedupeKey);
      queue.push({ url: fetchUrl, depth: 0, source: 'robots_txt' });
    }
  }

  for (const candidatePath of ['/sitemap.xml', '/sitemap_index.xml']) {
    const defaultUrl = `${parsedTarget.origin}${candidatePath}`;
    const defaultKey = normalizeCrawlUrl(defaultUrl);
    if (defaultKey && !seenFiles.has(defaultKey)) {
      seenFiles.add(defaultKey);
      queue.push({ url: defaultUrl, depth: 0, source: 'default_path' });
    }
  }

  let filesFetched = 0;
  let firstValidInfo: SitemapInfo | null = null;
  let anyChecked = false;
  let lastStatus: number | null = null;
  let lastUrl: string | null = null;

  while (queue.length > 0) {
    if (maxFiles !== null && filesFetched >= maxFiles) {
      limitsHit.add('max_sitemaps');
      break;
    }

    const item = queue.shift();
    if (!item) break;
    // Skip probing fallback default paths once a valid sitemap has already been found.
    // Child sitemaps discovered from a sitemapindex (depth > 0) must ALWAYS be fetched.
    if (item.source === 'default_path' && item.depth === 0 && firstValidInfo !== null) {
      continue;
    }
    lastUrl = item.url;

    if (params.robots && isSameCrawlHost(item.url, params.allowedHostname)) {
      if (!params.robots.isAllowed(item.url)) {
        limitsHit.add('robots_disallowed');
        errors.push(`Sitemap disallowed by robots.txt: ${item.url}`);
        continue;
      }
    }

    try {
      const res = await fetchFn(item.url, {
        maxBytes,
        timeoutMs,
        userAgent,
      });
      anyChecked = true;
      lastStatus = res.status;

      if (res.status < 200 || res.status >= 300) {
        if (item.source === 'robots_txt') {
          errors.push(`Sitemap returned HTTP ${res.status}: ${item.url}`);
          limitsHit.add('page_errors');
        }
        continue;
      }

      const { isIndex, isUrlSet, locs } = extractSitemapLocs(res.text);
      const validXml = isIndex || isUrlSet;

      if (!firstValidInfo) {
        firstValidInfo = {
          checked: true,
          found: true,
          url: res.url,
          source: item.source,
          status: res.status,
          urlCount: locs.length,
          isIndex,
          validXml,
          error: null,
        };
      }

      if (!validXml) {
        errors.push(`Invalid XML sitemap at ${res.url}`);
        limitsHit.add('page_errors');
        continue;
      }

      // Count only successfully fetched, valid (2xx) sitemap XML files.
      filesFetched += 1;

      if (isIndex) {
        if (maxDepth !== null && item.depth >= maxDepth) {
          limitsHit.add('max_sitemaps');
          continue;
        }
        for (const loc of locs) {
          const childFetchUrl = prepareFetchUrl(loc, res.url);
          const childKey = childFetchUrl ? normalizeCrawlUrl(childFetchUrl) : null;
          if (!childFetchUrl || !childKey) continue;
          if (!isSameCrawlHost(childFetchUrl, params.allowedHostname)) continue;
          if (seenFiles.has(childKey)) continue;
          if (maxFiles !== null && filesFetched + queue.length >= maxFiles) {
            limitsHit.add('max_sitemaps');
            break;
          }
          seenFiles.add(childKey);
          queue.push({ url: childFetchUrl, depth: item.depth + 1, source: item.source });
        }
      } else {
        for (const loc of locs) {
          const entryFetchUrl = prepareFetchUrl(loc, res.url);
          const entryKey = entryFetchUrl ? normalizeCrawlUrl(entryFetchUrl) : null;
          if (!entryFetchUrl || !entryKey) continue;
          if (!isSameCrawlHost(entryFetchUrl, params.allowedHostname)) continue;
          if (seenUrlKeys.has(entryKey)) continue;
          if (maxUrls !== null && seenUrlKeys.size >= maxUrls) {
            limitsHit.add('max_sitemap_urls');
            break;
          }
          seenUrlKeys.add(entryKey);
          const discovered: DiscoveredSitemapUrl = {
            url: entryFetchUrl,
            normalizedUrl: entryKey,
            sitemapUrl: res.url,
          };
          if (onUrlBatch) {
            pendingBatch.push(discovered);
            if (pendingBatch.length >= batchSize) {
              await flushBatch();
            }
          } else {
            collectedUrls.push(discovered);
          }
        }
      }
    } catch (error) {
      const message =
        error instanceof SafeFetchError
          ? error.message
          : error instanceof Error
            ? error.message
            : 'Failed to fetch sitemap';
      errors.push(`${item.url}: ${message}`);
      if (item.source === 'robots_txt') {
        limitsHit.add('page_errors');
      }
    }
  }

  await flushBatch();
  const totalUrlsFound = seenUrlKeys.size;

  if (firstValidInfo) {
    return {
      sitemapInfo: {
        ...firstValidInfo,
        urlCount: totalUrlsFound > 0 ? totalUrlsFound : firstValidInfo.urlCount,
      },
      urls: collectedUrls,
      totalUrlsFound,
      filesFetched,
      limitsHit: [...limitsHit],
      errors,
    };
  }

  if (!anyChecked && errors.length > 0) {
    return {
      sitemapInfo: {
        checked: false,
        found: false,
        url: lastUrl,
        source: 'none',
        status: null,
        urlCount: null,
        isIndex: false,
        validXml: false,
        error: errors[0] ?? 'Failed to fetch sitemap',
      },
      urls: collectedUrls,
      totalUrlsFound,
      filesFetched,
      limitsHit: [...limitsHit],
      errors,
    };
  }

  return {
    sitemapInfo: {
      checked: true,
      found: false,
      url: lastUrl,
      source: 'none',
      status: lastStatus,
      urlCount: null,
      isIndex: false,
      validXml: false,
      error: errors[0] ?? null,
    },
    urls: collectedUrls,
    totalUrlsFound,
    filesFetched,
    limitsHit: [...limitsHit],
    errors,
  };
}

/**
 * Phase 1 single-sitemap lookup (kept intact for backward compatibility).
 */
export async function fetchSitemapInfo(
  targetUrl: string,
  robotsSitemapUrls: string[]
): Promise<SitemapInfo> {
  const env = getEnv();
  const parsedTarget = validateAndNormalizeUrl(targetUrl);
  const candidates: Array<{ url: string; source: 'robots_txt' | 'default_path' }> = [];

  for (const raw of robotsSitemapUrls.slice(0, 3)) {
    candidates.push({ url: raw, source: 'robots_txt' });
  }

  const defaultUrl = `${parsedTarget.origin}/sitemap.xml`;
  if (!candidates.some((c) => c.url === defaultUrl)) {
    candidates.push({ url: defaultUrl, source: 'default_path' });
  }

  let lastError: string | null = null;
  let lastStatus: number | null = null;
  let lastUrl: string | null = null;
  let anyChecked = false;

  for (const candidate of candidates) {
    lastUrl = candidate.url;
    try {
      const res = await safeFetch(candidate.url, {
        maxBytes: env.AUX_FETCH_MAX_BYTES,
        timeoutMs: env.FETCH_TIMEOUT_MS,
        userAgent: env.SCAN_USER_AGENT,
      });
      anyChecked = true;
      lastStatus = res.status;

      if (res.status >= 200 && res.status < 300) {
        const text = res.text;
        const isUrlSet = /<urlset[\s>]/i.test(text);
        const isIndex = /<sitemapindex[\s>]/i.test(text);
        const validXml = isUrlSet || isIndex;
        const locMatches = text.match(/<loc[\s>]/gi);

        return {
          checked: true,
          found: true,
          url: res.url,
          source: candidate.source,
          status: res.status,
          urlCount: locMatches ? locMatches.length : 0,
          isIndex,
          validXml,
          error: null,
        };
      }
    } catch (error) {
      lastError =
        error instanceof SafeFetchError
          ? error.message
          : error instanceof Error
            ? error.message
            : 'Failed to fetch sitemap';
    }
  }

  if (!anyChecked && lastError) {
    return {
      checked: false,
      found: false,
      url: lastUrl,
      source: 'none',
      status: null,
      urlCount: null,
      isIndex: false,
      validXml: false,
      error: lastError,
    };
  }

  return {
    checked: true,
    found: false,
    url: lastUrl,
    source: 'none',
    status: lastStatus,
    urlCount: null,
    isIndex: false,
    validXml: false,
    error: lastError,
  };
}
