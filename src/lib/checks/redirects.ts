import { buildCheckResult } from '@/lib/checks/metadata';
import type { CheckContext, CheckResult } from '@/lib/checks/types';

export function checkRedirects(context: CheckContext): CheckResult {
  if (context.httpStatus === null || context.finalUrl === null) {
    return buildCheckResult(
      'redirects',
      'not_checked',
      'Redirects could not be evaluated because the page fetch did not complete.',
      'Re-run the scan once the URL is reachable.'
    );
  }

  const hops = context.redirectChain;
  if (hops.length === 0) {
    return buildCheckResult(
      'redirects',
      'pass',
      'No redirects occurred before reaching the final URL.',
      'No action needed.'
    );
  }

  const summary = [...hops.map((h) => `${h.status} ${h.url}`), `final ${context.finalUrl}`].join(' → ');
  const hasTemporary = hops.some((h) => h.status === 302 || h.status === 307);

  if (hops.length === 1 && !hasTemporary) {
    return buildCheckResult(
      'redirects',
      'pass',
      `Single permanent redirect detected (${summary}).`,
      'Consider linking directly to the final destination URL where practical.'
    );
  }

  if (hops.length >= 3) {
    return buildCheckResult(
      'redirects',
      'fail',
      `Long redirect chain with ${hops.length} hops: ${summary}.`,
      'Collapse the redirect chain so the original URL points directly to the final URL with a single 301/308 redirect.'
    );
  }

  return buildCheckResult(
    'redirects',
    'warn',
    `${hops.length} redirect hop(s) detected${hasTemporary ? ' (including temporary 302/307)' : ''}: ${summary}.`,
    'Replace temporary redirects for permanent moves with 301/308 redirects and shorten chains to a single hop.'
  );
}
