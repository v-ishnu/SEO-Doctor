import { buildCheckResult } from '@/lib/checks/metadata';
import type { CheckContext, CheckResult } from '@/lib/checks/types';

function hasNoindexToken(value: string): boolean {
  const lower = value.toLowerCase();
  return /\bnoindex\b|\bnone\b/.test(lower);
}

export function checkNoindex(context: CheckContext): CheckResult {
  const $ = context.$;
  if (!$ && context.httpStatus === null) {
    return buildCheckResult(
      'noindex',
      'not_checked',
      'Neither HTML nor response headers were available to check indexing directives.',
      'Re-run the audit after confirming the page is reachable.'
    );
  }

  const hits: string[] = [];

  const xRobotsTag = context.headers['x-robots-tag'];
  if (xRobotsTag && hasNoindexToken(xRobotsTag)) {
    hits.push(`HTTP header X-Robots-Tag: ${xRobotsTag}`);
  }

  if ($) {
    $('head meta').each((_idx, el) => {
      const name = ($(el).attr('name') ?? '').trim().toLowerCase();
      if (name === 'robots' || name === 'googlebot' || name === 'bingbot') {
        const content = ($(el).attr('content') ?? '').trim();
        if (content && hasNoindexToken(content)) {
          hits.push(`<meta name="${name}" content="${content}">`);
        }
      }
    });
  }

  if (hits.length > 0) {
    return buildCheckResult(
      'noindex',
      'fail',
      `Indexing is blocked by: ${hits.join('; ')}.`,
      'If this page should appear in search results, remove the "noindex" (or "none") directive from the meta robots tag and/or X-Robots-Tag HTTP header.'
    );
  }

  return buildCheckResult(
    'noindex',
    'pass',
    'No noindex directive detected in meta robots tags or X-Robots-Tag headers.',
    'No action needed.'
  );
}
