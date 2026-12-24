import { buildCheckResult } from '@/lib/checks/metadata';
import type { CheckContext, CheckResult, LinkCheckOutcome } from '@/lib/checks/types';
import {
  isUnverifiableFetchError,
  isUnverifiableHttpStatus,
} from '@/lib/crawler/externalLinkCache';
import { getEnv } from '@/lib/env';
import { safeFetch, SafeFetchError } from '@/lib/security/safeFetch';
import { validateAndNormalizeUrl } from '@/lib/security/urlValidator';

async function defaultLinkChecker(url: string): Promise<LinkCheckOutcome> {
  const env = getEnv();
  try {
    let res = await safeFetch(url, {
      method: 'HEAD',
      timeoutMs: Math.min(env.FETCH_TIMEOUT_MS, 6000),
      maxBytes: 1024,
      maxRedirects: env.MAX_REDIRECTS,
      userAgent: env.SCAN_USER_AGENT,
    });

    // Some origins reject HEAD requests; fall back to a capped GET on 405/501 only.
    if (res.status === 405 || res.status === 501) {
      res = await safeFetch(url, {
        method: 'GET',
        timeoutMs: Math.min(env.FETCH_TIMEOUT_MS, 6000),
        maxBytes: 16 * 1024,
        maxRedirects: env.MAX_REDIRECTS,
        userAgent: env.SCAN_USER_AGENT,
      });
    }

    if (res.status >= 200 && res.status < 400) {
      return { url, status: res.status, ok: true, outcome: 'ok' };
    }

    if (isUnverifiableHttpStatus(res.status)) {
      return {
        url,
        status: res.status,
        ok: false,
        outcome: 'could_not_verify',
        error: `Could not verify (HTTP ${res.status})`,
      };
    }

    return { url, status: res.status, ok: false, outcome: 'broken' };
  } catch (error) {
    if (error instanceof SafeFetchError && error.code === 'RESPONSE_TOO_LARGE') {
      return { url, status: 200, ok: true, outcome: 'ok' };
    }
    if (isUnverifiableFetchError(error)) {
      return {
        url,
        status: null,
        ok: false,
        outcome: 'could_not_verify',
        error: error instanceof Error ? `Could not verify (${error.message})` : 'Could not verify',
      };
    }
    return {
      url,
      status: null,
      ok: false,
      outcome: 'broken',
      error: error instanceof Error ? error.message : 'Request failed',
    };
  }
}

function classifyOutcome(outcome: LinkCheckOutcome): 'ok' | 'broken' | 'could_not_verify' | 'unchecked' {
  if (outcome.outcome) return outcome.outcome;
  if (outcome.ok) return 'ok';
  if (outcome.status !== null && isUnverifiableHttpStatus(outcome.status)) {
    return 'could_not_verify';
  }
  return 'broken';
}

export async function checkBrokenLinks(context: CheckContext): Promise<CheckResult> {
  const $ = context.$;
  if (!$ || !context.finalUrl) {
    return buildCheckResult(
      'broken-links',
      'not_checked',
      'HTML was unavailable, so page links could not be tested.',
      'Ensure the page returns readable HTML and re-run the scan.'
    );
  }

  const maxChecks = context.maxBrokenLinkChecks ?? getEnv().MAX_BROKEN_LINK_CHECKS;
  const linkChecker = context.linkChecker ?? defaultLinkChecker;
  const pageOrigin = (() => {
    try {
      return new URL(context.finalUrl).origin;
    } catch {
      return null;
    }
  })();

  const candidates = new Set<string>();
  let skippedByRobots = 0;
  let skippedByCap = 0;

  $('a[href]').each((_idx, el) => {
    const rawHref = ($(el).attr('href') ?? '').trim();
    if (
      !rawHref ||
      rawHref.startsWith('#') ||
      rawHref.startsWith('mailto:') ||
      rawHref.startsWith('tel:') ||
      rawHref.startsWith('javascript:')
    ) {
      return;
    }

    let normalized: string;
    try {
      const resolved = new URL(rawHref, context.finalUrl ?? context.initialUrl);
      normalized = validateAndNormalizeUrl(resolved.toString()).toString();
    } catch {
      return;
    }

    if (candidates.has(normalized)) return;

    // Respect same-origin robots.txt rules before probing internal links.
    if (pageOrigin && context.robots && normalized.startsWith(pageOrigin)) {
      if (!context.robots.isAllowed(normalized)) {
        skippedByRobots += 1;
        return;
      }
    }

    if (candidates.size >= maxChecks) {
      skippedByCap += 1;
      return;
    }

    candidates.add(normalized);
  });

  const totalDiscovered = candidates.size + skippedByRobots + skippedByCap;
  if (totalDiscovered === 0) {
    return buildCheckResult(
      'broken-links',
      'pass',
      'No testable http(s) links found on the page.',
      'No action needed.'
    );
  }

  const urls = [...candidates];
  const broken: LinkCheckOutcome[] = [];
  const couldNotVerify: LinkCheckOutcome[] = [];
  const unchecked: LinkCheckOutcome[] = [];
  const concurrency = 5;

  for (let i = 0; i < urls.length; i += concurrency) {
    const batch = urls.slice(i, i + concurrency);
    const outcomes = await Promise.all(batch.map((url) => linkChecker(url)));
    for (const outcome of outcomes) {
      const kind = classifyOutcome(outcome);
      if (kind === 'broken') broken.push(outcome);
      else if (kind === 'could_not_verify') couldNotVerify.push(outcome);
      else if (kind === 'unchecked') unchecked.push(outcome);
    }
  }

  const totalUnchecked = skippedByRobots + skippedByCap + unchecked.length;
  const checkedOk = urls.length - broken.length - couldNotVerify.length - unchecked.length;
  const gapParts: string[] = [];
  if (couldNotVerify.length > 0) gapParts.push(`${couldNotVerify.length} could not be verified (403/429/5xx/timeout)`);
  if (unchecked.length > 0) gapParts.push(`${unchecked.length} unchecked`);
  if (skippedByRobots > 0) gapParts.push(`${skippedByRobots} skipped per robots.txt`);
  if (skippedByCap > 0) gapParts.push(`${skippedByCap} beyond per-page check cap`);
  const gapSummary = gapParts.length > 0 ? ` (${gapParts.join('; ')})` : '';

  // Confirmed broken links are ALWAYS reported, even when other links could not be checked.
  if (broken.length > 0) {
    const sample = broken
      .slice(0, 5)
      .map((b) => (b.status !== null ? `${b.url} (HTTP ${b.status})` : `${b.url} (${b.error ?? 'error'})`))
      .join(', ');

    return buildCheckResult(
      'broken-links',
      'fail',
      `Found ${broken.length} confirmed broken link(s) out of ${urls.length - unchecked.length} checked: ${sample}${broken.length > 5 ? ', …' : ''}.${gapSummary}`,
      'Update broken URLs to valid destinations, fix typos, or remove obsolete links so visitors and crawlers avoid dead ends.'
    );
  }

  // Never return pass if any target was unchecked or could not be verified.
  if (totalUnchecked > 0 || couldNotVerify.length > 0) {
    return buildCheckResult(
      'broken-links',
      'not_checked',
      `No confirmed broken links among ${checkedOk} verified link(s), but the check is incomplete${gapSummary}. Unchecked or unverifiable links are excluded from scores and never treated as passing.`,
      'Review links manually if needed; HTTP 403, 429, 5xx, timeouts, robots-disallowed, and over-cap links are marked not checked.'
    );
  }

  return buildCheckResult(
    'broken-links',
    'pass',
    `Checked all ${urls.length} link(s); all returned healthy responses.`,
    'No action needed.'
  );
}
