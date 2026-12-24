import type { LinkCheckOutcome } from '@/lib/checks/types';
import { normalizeCrawlUrl } from '@/lib/crawler/urlNormalizer';
import { safeFetch, SafeFetchError, type SafeFetchOptions, type SafeFetchResult } from '@/lib/security/safeFetch';

export function isUnverifiableHttpStatus(status: number | null): boolean {
  if (status === null || status === 0) return true;
  return status === 403 || status === 429 || status >= 500;
}

export function isUnverifiableFetchError(error: unknown): boolean {
  if (error instanceof SafeFetchError) {
    return (
      error.code === 'TIMEOUT' ||
      error.code === 'NETWORK_ERROR' ||
      error.code === 'DNS_ERROR'
    );
  }
  return error instanceof Error;
}

export interface ExternalLinkCacheStats {
  checked: number;
  unchecked: number;
  broken: number;
  couldNotVerify: number;
  cacheHits: number;
}

/**
 * Per-scan cache that probes each unique external http(s) URL at most once,
 * capped by `maxUniqueLinks`. Reuses `safeFetch` for SSRF protection.
 * 403, 429, 5xx, timeouts, and network errors are classified as
 * `could_not_verify` (never broken, never lowering any score).
 */
export class ExternalLinkCache {
  private readonly maxUniqueLinks: number | null;
  private readonly fetchFn: (url: string, options?: SafeFetchOptions) => Promise<SafeFetchResult>;
  private readonly timeoutMs: number;
  private readonly maxRedirects: number;
  private readonly userAgent: string;
  private readonly results = new Map<string, LinkCheckOutcome>();
  private readonly uncheckedKeys = new Set<string>();
  private cacheHits = 0;

  constructor(options: {
    /** null means unlimited unique external links (each still probed once and cached). */
    maxUniqueLinks: number | null;
    fetchFn?: (url: string, options?: SafeFetchOptions) => Promise<SafeFetchResult>;
    timeoutMs?: number;
    maxRedirects?: number;
    userAgent?: string;
  }) {
    this.maxUniqueLinks =
      options.maxUniqueLinks === null ? null : Math.max(0, options.maxUniqueLinks);
    this.fetchFn = options.fetchFn ?? safeFetch;
    this.timeoutMs = options.timeoutMs ?? 6000;
    this.maxRedirects = options.maxRedirects ?? 5;
    this.userAgent = options.userAgent ?? 'SEODoctorBot/1.0';
  }

  public async check(url: string): Promise<LinkCheckOutcome> {
    const key = normalizeCrawlUrl(url) ?? url;

    const cached = this.results.get(key);
    if (cached) {
      this.cacheHits += 1;
      return { ...cached, url };
    }

    if (this.uncheckedKeys.has(key)) {
      this.cacheHits += 1;
      return {
        url,
        status: null,
        ok: false,
        outcome: 'unchecked',
        error: 'External link check limit reached for this scan',
      };
    }

    if (this.maxUniqueLinks !== null && this.results.size >= this.maxUniqueLinks) {
      this.uncheckedKeys.add(key);
      return {
        url,
        status: null,
        ok: false,
        outcome: 'unchecked',
        error: `External link check cap (${this.maxUniqueLinks}) reached for this scan`,
      };
    }

    let result: LinkCheckOutcome;
    try {
      let res = await this.fetchFn(url, {
        method: 'HEAD',
        timeoutMs: this.timeoutMs,
        maxBytes: 1024,
        maxRedirects: this.maxRedirects,
        userAgent: this.userAgent,
      });

      if (res.status === 405 || res.status === 501) {
        res = await this.fetchFn(url, {
          method: 'GET',
          timeoutMs: this.timeoutMs,
          maxBytes: 16 * 1024,
          maxRedirects: this.maxRedirects,
          userAgent: this.userAgent,
        });
      }

      if (res.status >= 200 && res.status < 400) {
        result = { url, status: res.status, ok: true, outcome: 'ok' };
      } else if (isUnverifiableHttpStatus(res.status)) {
        result = {
          url,
          status: res.status,
          ok: false,
          outcome: 'could_not_verify',
          error: `Could not verify (HTTP ${res.status})`,
        };
      } else {
        result = { url, status: res.status, ok: false, outcome: 'broken' };
      }
    } catch (error) {
      if (error instanceof SafeFetchError && error.code === 'RESPONSE_TOO_LARGE') {
        result = { url, status: 200, ok: true, outcome: 'ok' };
      } else if (isUnverifiableFetchError(error)) {
        result = {
          url,
          status: null,
          ok: false,
          outcome: 'could_not_verify',
          error: error instanceof Error ? `Could not verify (${error.message})` : 'Could not verify',
        };
      } else {
        result = {
          url,
          status: null,
          ok: false,
          outcome: 'broken',
          error: error instanceof Error ? error.message : 'Request failed',
        };
      }
    }

    this.results.set(key, result);
    return result;
  }

  public getStats(): ExternalLinkCacheStats {
    let broken = 0;
    let couldNotVerify = 0;
    for (const item of this.results.values()) {
      if (item.outcome === 'broken') broken += 1;
      else if (item.outcome === 'could_not_verify') couldNotVerify += 1;
    }
    return {
      checked: this.results.size,
      unchecked: this.uncheckedKeys.size,
      broken,
      couldNotVerify,
      cacheHits: this.cacheHits,
    };
  }
}
