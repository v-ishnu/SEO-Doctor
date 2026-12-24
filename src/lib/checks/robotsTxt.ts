import { buildCheckResult } from '@/lib/checks/metadata';
import type { CheckContext, CheckResult } from '@/lib/checks/types';

export function checkRobotsTxt(context: CheckContext): CheckResult {
  const robots = context.robots;
  if (!robots || !robots.checked) {
    return buildCheckResult(
      'robots-txt',
      'not_checked',
      robots?.error
        ? `robots.txt could not be checked: ${robots.error}.`
        : 'robots.txt was not fetched for this scan.',
      'Confirm /robots.txt is reachable over HTTP/HTTPS and re-run the scan.'
    );
  }

  if (!robots.found) {
    return buildCheckResult(
      'robots-txt',
      'warn',
      `No robots.txt file found at ${robots.url} (HTTP ${robots.status ?? 'unknown'}).`,
      'Publish a /robots.txt file (even a simple Allow rule with a Sitemap directive) to guide crawler access clearly.'
    );
  }

  if (robots.allowedForTarget === false) {
    return buildCheckResult(
      'robots-txt',
      'fail',
      `robots.txt at ${robots.url} disallows crawling this URL for the audit user agent.`,
      'Review Disallow rules in /robots.txt to make sure important public pages are not unintentionally blocked.'
    );
  }

  const sitemapNote =
    robots.sitemapUrls.length > 0
      ? ` Declares ${robots.sitemapUrls.length} sitemap URL(s).`
      : ' No Sitemap directive declared inside robots.txt.';

  return buildCheckResult(
    'robots-txt',
    'pass',
    `robots.txt found at ${robots.url} (HTTP ${robots.status}) and allows crawling this page.${sitemapNote}`,
    robots.sitemapUrls.length > 0
      ? 'No action needed.'
      : 'Consider adding a "Sitemap: https://yourdomain.com/sitemap.xml" line to robots.txt.'
  );
}
