import robotsParser from 'robots-parser';
import { getEnv } from '@/lib/env';
import { safeFetch, SafeFetchError } from '@/lib/security/safeFetch';
import { validateAndNormalizeUrl } from '@/lib/security/urlValidator';

export interface RobotsInfo {
  checked: boolean;
  url: string;
  found: boolean;
  status: number | null;
  allowedForTarget: boolean | null;
  crawlDelayMs: number | null;
  sitemapUrls: string[];
  rawText: string | null;
  error: string | null;
  isAllowed: (url: string) => boolean;
}

export async function fetchRobotsTxt(targetUrl: string): Promise<RobotsInfo> {
  const env = getEnv();
  const parsedTarget = validateAndNormalizeUrl(targetUrl);
  const robotsUrl = `${parsedTarget.origin}/robots.txt`;

  try {
    const res = await safeFetch(robotsUrl, {
      maxBytes: env.AUX_FETCH_MAX_BYTES,
      timeoutMs: env.FETCH_TIMEOUT_MS,
      userAgent: env.SCAN_USER_AGENT,
    });

    if (res.status >= 200 && res.status < 300) {
      const parser = robotsParser(robotsUrl, res.text);
      const allowedForTarget = parser.isAllowed(targetUrl, env.SCAN_USER_AGENT) ?? true;
      const rawCrawlDelay = parser.getCrawlDelay(env.SCAN_USER_AGENT);
      const crawlDelayMs =
        typeof rawCrawlDelay === 'number' && Number.isFinite(rawCrawlDelay) && rawCrawlDelay > 0
          ? Math.round(rawCrawlDelay * 1000)
          : null;
      const sitemapUrls = parser
        .getSitemaps()
        .map((candidate) => {
          try {
            return validateAndNormalizeUrl(candidate).toString();
          } catch {
            return null;
          }
        })
        .filter((u): u is string => u !== null);

      return {
        checked: true,
        url: robotsUrl,
        found: true,
        status: res.status,
        allowedForTarget,
        crawlDelayMs,
        sitemapUrls,
        rawText: res.text,
        error: null,
        isAllowed: (url: string) => parser.isAllowed(url, env.SCAN_USER_AGENT) ?? true,
      };
    }

    if (res.status === 404 || res.status === 410) {
      return {
        checked: true,
        url: robotsUrl,
        found: false,
        status: res.status,
        allowedForTarget: true,
        crawlDelayMs: null,
        sitemapUrls: [],
        rawText: null,
        error: null,
        isAllowed: () => true,
      };
    }

    // Per RFC 9309, temporary 5xx errors mean treat conservatively as disallowed for automated crawlers
    const allowedOnError = res.status < 500;
    return {
      checked: true,
      url: robotsUrl,
      found: false,
      status: res.status,
      allowedForTarget: allowedOnError,
      crawlDelayMs: null,
      sitemapUrls: [],
      rawText: null,
      error: `robots.txt returned HTTP ${res.status}`,
      isAllowed: () => allowedOnError,
    };
  } catch (error) {
    const message =
      error instanceof SafeFetchError
        ? error.message
        : error instanceof Error
          ? error.message
          : 'Failed to fetch robots.txt';
    return {
      checked: false,
      url: robotsUrl,
      found: false,
      status: null,
      allowedForTarget: null,
      crawlDelayMs: null,
      sitemapUrls: [],
      rawText: null,
      error: message,
      isAllowed: () => true,
    };
  }
}
