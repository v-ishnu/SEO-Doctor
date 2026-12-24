import { buildCheckResult } from '@/lib/checks/metadata';
import type { CheckContext, CheckResult } from '@/lib/checks/types';

export function checkSitemap(context: CheckContext): CheckResult {
  const sitemap = context.sitemap;
  if (!sitemap || !sitemap.checked) {
    return buildCheckResult(
      'sitemap',
      'not_checked',
      sitemap?.error
        ? `Sitemap could not be checked: ${sitemap.error}.`
        : 'Sitemap was not checked for this scan.',
      'Ensure your XML sitemap is reachable and re-run the scan.'
    );
  }

  if (!sitemap.found) {
    return buildCheckResult(
      'sitemap',
      'warn',
      'No XML sitemap was found via robots.txt Sitemap directives or /sitemap.xml.',
      'Generate an XML sitemap listing canonical public URLs, host it at /sitemap.xml, and reference it in /robots.txt.'
    );
  }

  if (!sitemap.validXml) {
    return buildCheckResult(
      'sitemap',
      'fail',
      `A file was found at ${sitemap.url} (HTTP ${sitemap.status}), but it does not contain a valid <urlset> or <sitemapindex> root element.`,
      'Serve valid XML adhering to the sitemaps.org schema with Content-Type: application/xml.'
    );
  }

  const kind = sitemap.isIndex ? 'sitemap index' : 'XML sitemap';
  const sourceLabel = sitemap.source === 'robots_txt' ? 'declared in robots.txt' : 'at /sitemap.xml';
  return buildCheckResult(
    'sitemap',
    'pass',
    `Valid ${kind} found (${sourceLabel}): ${sitemap.url} with ${sitemap.urlCount ?? 0} <loc> entr${sitemap.urlCount === 1 ? 'y' : 'ies'}.`,
    'No action needed. Keep the sitemap updated automatically as pages change.'
  );
}
