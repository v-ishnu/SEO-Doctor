import { buildCheckResult } from '@/lib/checks/metadata';
import type { CheckContext, CheckResult } from '@/lib/checks/types';
import { isUnverifiableHttpStatus } from '@/lib/crawler/externalLinkCache';

export function checkStatusCode(context: CheckContext): CheckResult {
  const status = context.httpStatus;
  if (status === null || status === 0) {
    return buildCheckResult(
      'status-code',
      'not_checked',
      'Could not verify HTTP status code because the request did not complete (timeout or network error).',
      'Confirm the server responds reliably over HTTP/HTTPS and re-run the scan.'
    );
  }

  // 403, 429, and 5xx stay "could not verify" (not_checked) and do not lower any score.
  if (isUnverifiableHttpStatus(status)) {
    return buildCheckResult(
      'status-code',
      'not_checked',
      `Could not verify page status (server returned HTTP ${status}, which may reflect rate limiting, bot filtering, or a temporary outage).`,
      'Re-check the URL directly or try again later. HTTP 403, 429, and 5xx responses are excluded from scores.'
    );
  }

  if (status >= 200 && status < 300) {
    return buildCheckResult(
      'status-code',
      'pass',
      `Final response returned HTTP ${status}.`,
      'No action needed.'
    );
  }

  if (status >= 300 && status < 400) {
    return buildCheckResult(
      'status-code',
      'warn',
      `Final response stopped on a redirect status (HTTP ${status}).`,
      'Ensure the URL resolves cleanly to a 200 OK destination without broken or looping redirects.'
    );
  }

  return buildCheckResult(
    'status-code',
    'fail',
    `Page returned error status HTTP ${status}.`,
    'Verify the URL is correct and returns HTTP 200, or add a 301 redirect if it moved.'
  );
}
