import { buildCheckResult } from '@/lib/checks/metadata';
import type { CheckContext, CheckResult } from '@/lib/checks/types';

export function checkCanonical(context: CheckContext): CheckResult {
  const $ = context.$;
  if (!$) {
    return buildCheckResult(
      'canonical',
      'not_checked',
      'HTML was unavailable, so the canonical tag could not be inspected.',
      'Ensure the page returns readable HTML and re-run the scan.'
    );
  }

  const canonicals = $('head link').filter((_idx, el) => {
    const rel = ($(el).attr('rel') ?? '').toLowerCase().split(/\s+/);
    return rel.includes('canonical');
  });

  if (canonicals.length === 0) {
    return buildCheckResult(
      'canonical',
      'warn',
      'No <link rel="canonical"> tag found in <head>.',
      'Add a self-referencing <link rel="canonical" href="..."> pointing to the preferred URL of this page.'
    );
  }

  if (canonicals.length > 1) {
    return buildCheckResult(
      'canonical',
      'fail',
      `Found ${canonicals.length} canonical link tags in <head>; conflicting canonicals can confuse crawlers.`,
      'Keep exactly one <link rel="canonical"> tag specifying the single preferred URL.'
    );
  }

  const rawHref = (canonicals.first().attr('href') ?? '').trim();
  if (!rawHref) {
    return buildCheckResult(
      'canonical',
      'fail',
      '<link rel="canonical"> tag has an empty href attribute.',
      'Set href to the full absolute preferred URL (including https://).'
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(rawHref, context.finalUrl ?? context.initialUrl);
  } catch {
    return buildCheckResult(
      'canonical',
      'fail',
      `Canonical URL is malformed: "${rawHref}".`,
      'Replace the canonical href with a valid absolute URL.'
    );
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return buildCheckResult(
      'canonical',
      'fail',
      `Canonical URL uses invalid protocol: "${rawHref}".`,
      'Use an absolute https:// canonical URL.'
    );
  }

  const isAbsolute = /^https?:\/\//i.test(rawHref);
  if (!isAbsolute) {
    return buildCheckResult(
      'canonical',
      'warn',
      `Canonical URL is relative ("${rawHref}"); resolved to ${parsed.toString()}.`,
      'Prefer an absolute URL (including protocol and hostname) in <link rel="canonical">.'
    );
  }

  if (context.finalUrl) {
    try {
      const finalNorm = new URL(context.finalUrl);
      finalNorm.hash = '';
      parsed.hash = '';
      if (finalNorm.toString() !== parsed.toString()) {
        return buildCheckResult(
          'canonical',
          'warn',
          `Canonical points to a different URL (${parsed.toString()}) than the fetched page (${finalNorm.toString()}).`,
          'Confirm this cross-URL canonical is intentional; otherwise update it to match the preferred URL of this page.'
        );
      }
    } catch {
      // Ignore URL normalization errors on comparison
    }
  }

  return buildCheckResult(
    'canonical',
    'pass',
    `Valid absolute canonical URL found: ${parsed.toString()}.`,
    'No action needed.'
  );
}
