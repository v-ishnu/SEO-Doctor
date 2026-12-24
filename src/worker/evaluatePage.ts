import * as cheerio from 'cheerio';
import { runAllChecks } from '@/lib/checks';
import type { CheckResult, LinkCheckOutcome } from '@/lib/checks/types';
import {
  isUnverifiableHttpStatus,
  type ExternalLinkCache,
} from '@/lib/crawler/externalLinkCache';
import type { CrawledPageRecord } from '@/lib/crawler/siteCrawler';
import { isSameCrawlHost, normalizeCrawlUrl } from '@/lib/crawler/urlNormalizer';
import type { RobotsInfo } from '@/lib/fetcher/robots';
import type { SitemapInfo } from '@/lib/fetcher/sitemap';
import type { PageIssueCountsDoc } from '@/lib/models/CrawlPage';
import type { CategoryScoreDoc } from '@/lib/models/Scan';
import { calculateScores } from '@/lib/scoring/calculateScore';

export interface EvaluatedPageChecks {
  checks: CheckResult[];
  categoryScores: CategoryScoreDoc[];
  pageScore: number | null;
  issueCounts: PageIssueCountsDoc;
}

export function computeIssueCounts(checks: CheckResult[]): PageIssueCountsDoc {
  let fail = 0;
  let warn = 0;
  let notChecked = 0;
  for (const check of checks) {
    if (check.status === 'fail') fail += 1;
    else if (check.status === 'warn') warn += 1;
    else if (check.status === 'not_checked') notChecked += 1;
  }
  return {
    fail,
    warn,
    notChecked,
    total: fail + warn,
  };
}

/**
 * Evaluates all 15 page-level SEO checks for one crawled page.
 * - Reuses crawled same-host statuses so internal links aren't re-fetched.
 * - Routes external links through the per-scan `ExternalLinkCache` (each unique
 *   external URL probed once, capped).
 * - Never marks unchecked/unverifiable links as passing.
 * - Skips DOM content checks when `jsRenderSkipped` is true.
 */
export async function evaluateCrawledPage(params: {
  record: CrawledPageRecord;
  html: string | null;
  headers: Record<string, string>;
  robots: RobotsInfo | null;
  sitemap: SitemapInfo | null;
  allowedHostname: string;
  crawledMap: Map<string, CrawledPageRecord>;
  externalLinkCache: ExternalLinkCache;
  onCheckTiming?: (checkId: string, durationMs: number) => void;
}): Promise<EvaluatedPageChecks> {
  const { record, html, headers, robots, sitemap, allowedHostname, crawledMap, externalLinkCache } =
    params;

  const $ = html && !record.jsRenderSkipped ? cheerio.load(html) : null;

  const linkChecker = async (linkUrl: string): Promise<LinkCheckOutcome> => {
    if (isSameCrawlHost(linkUrl, allowedHostname)) {
      const key = normalizeCrawlUrl(linkUrl);
      const target = key ? crawledMap.get(key) : undefined;
      if (!target) {
        return {
          url: linkUrl,
          status: null,
          ok: false,
          outcome: 'unchecked',
          error: 'Internal target was not crawled within the scan limits',
        };
      }
      if (target.status === 'robots_blocked') {
        return {
          url: linkUrl,
          status: null,
          ok: false,
          outcome: 'unchecked',
          error: 'Disallowed by robots.txt',
        };
      }
      if (target.status === 'unverifiable' || isUnverifiableHttpStatus(target.httpStatus)) {
        return {
          url: linkUrl,
          status: target.httpStatus,
          ok: false,
          outcome: 'could_not_verify',
          error: target.error ?? 'Could not verify',
        };
      }
      if (target.status === 'failed' || (target.httpStatus !== null && target.httpStatus >= 400)) {
        return {
          url: linkUrl,
          status: target.httpStatus,
          ok: false,
          outcome: 'broken',
          error: target.error ?? undefined,
        };
      }
      return { url: linkUrl, status: target.httpStatus, ok: true, outcome: 'ok' };
    }

    return externalLinkCache.check(linkUrl);
  };

  const checks = await runAllChecks(
    {
      initialUrl: record.url,
      finalUrl: record.finalUrl,
      httpStatus: record.httpStatus,
      headers,
      redirectChain: record.redirectChain,
      html: record.jsRenderSkipped ? null : html,
      $,
      robots,
      sitemap,
      linkChecker,
      onCheckTiming: params.onCheckTiming,
    },
    { jsRenderSkipped: record.jsRenderSkipped }
  );

  const { overallScore, categoryScores } = calculateScores(checks);
  const issueCounts = computeIssueCounts(checks);

  return {
    checks,
    categoryScores,
    pageScore: overallScore,
    issueCounts,
  };
}
