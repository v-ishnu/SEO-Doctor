import { buildCheckResult } from '@/lib/checks/metadata';
import type { CheckContext, CheckResult } from '@/lib/checks/types';

export function checkHttps(context: CheckContext): CheckResult {
  const target = context.finalUrl;
  if (!target) {
    return buildCheckResult(
      'https',
      'not_checked',
      'Final URL could not be determined because the page fetch did not complete.',
      'Re-run the audit after confirming the site is reachable.'
    );
  }

  let protocol: string;
  try {
    protocol = new URL(target).protocol;
  } catch {
    return buildCheckResult(
      'https',
      'not_checked',
      `Could not parse final URL: ${target}`,
      'Ensure the site resolves to a valid http:// or https:// URL.'
    );
  }

  if (protocol === 'https:') {
    const upgradedFromHttp = context.initialUrl.startsWith('http://');
    if (upgradedFromHttp) {
      return buildCheckResult(
        'https',
        'pass',
        `Requested HTTP URL redirected to HTTPS (${target}).`,
        'HTTPS is active. Consider keeping an HSTS header and updating internal links to use https:// directly.'
      );
    }
    return buildCheckResult(
      'https',
      'pass',
      `Page is served over HTTPS (${target}).`,
      'No action needed. Keep TLS certificates valid and auto-renewing.'
    );
  }

  return buildCheckResult(
    'https',
    'fail',
    `Page was served over insecure HTTP (${target}).`,
    'Install a TLS certificate and configure a permanent (301) redirect from HTTP to HTTPS.'
  );
}
