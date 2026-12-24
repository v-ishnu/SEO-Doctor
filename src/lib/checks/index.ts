import { checkBrokenLinks } from '@/lib/checks/brokenLinks';
import { checkCanonical } from '@/lib/checks/canonical';
import { checkHeadings } from '@/lib/checks/headings';
import { checkHttps } from '@/lib/checks/https';
import { checkImageAlt } from '@/lib/checks/imageAlt';
import { checkMetaDescription } from '@/lib/checks/metaDescription';
import { buildCheckResult, SEVERITY_ORDER, STATUS_SORT_ORDER } from '@/lib/checks/metadata';
import { checkNoindex } from '@/lib/checks/noindex';
import { checkOpenGraph } from '@/lib/checks/openGraph';
import { checkRedirects } from '@/lib/checks/redirects';
import { checkRobotsTxt } from '@/lib/checks/robotsTxt';
import { checkSitemap } from '@/lib/checks/sitemap';
import { checkStatusCode } from '@/lib/checks/statusCode';
import { checkStructuredData } from '@/lib/checks/structuredData';
import { checkTitle } from '@/lib/checks/title';
import type { CheckContext, CheckModule, CheckResult } from '@/lib/checks/types';
import { checkViewport } from '@/lib/checks/viewport';

export const ALL_CHECKS: CheckModule[] = [
  checkHttps,
  checkStatusCode,
  checkRedirects,
  checkTitle,
  checkMetaDescription,
  checkHeadings,
  checkImageAlt,
  checkCanonical,
  checkNoindex,
  checkRobotsTxt,
  checkSitemap,
  checkOpenGraph,
  checkStructuredData,
  checkViewport,
  checkBrokenLinks,
];

const JS_DEPENDENT_CHECK_IDS = new Set([
  'title',
  'meta-description',
  'headings',
  'image-alt',
  'canonical',
  'open-graph',
  'structured-data',
  'viewport',
  'broken-links',
]);

export function sortChecksByPriority(checks: CheckResult[]): CheckResult[] {
  return [...checks].sort((a, b) => {
    const statusDiff = STATUS_SORT_ORDER[a.status] - STATUS_SORT_ORDER[b.status];
    if (statusDiff !== 0) return statusDiff;
    const severityDiff = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
    if (severityDiff !== 0) return severityDiff;
    return a.id.localeCompare(b.id);
  });
}

export async function runAllChecks(
  context: CheckContext,
  options: { jsRenderSkipped?: boolean } = {}
): Promise<CheckResult[]> {
  if (options.jsRenderSkipped) {
    // Do NOT run HTML content checks against an empty JS-shell when the
    // Playwright budget was exhausted; mark them not_checked cleanly.
    const results = await Promise.all(
      ALL_CHECKS.map(async (checkFn) => {
        const t0 = Date.now();
        // Run transport/header-only checks normally; skip DOM-dependent checks.
        const probe = await checkFn({ ...context, $: null, html: null });
        let result: CheckResult;
        if (probe.id === 'noindex') {
          const xRobots = context.headers['x-robots-tag'] ?? '';
          if (/\bnoindex\b|\bnone\b/i.test(xRobots)) {
            result = buildCheckResult(
              'noindex',
              'fail',
              `Indexing is blocked by HTTP header X-Robots-Tag: ${xRobots}.`,
              'Remove the "noindex" directive from the X-Robots-Tag header if this page should be indexed.'
            );
          } else {
            result = buildCheckResult(
              'noindex',
              'not_checked',
              'Page appears to require JavaScript rendering and the Playwright budget was exhausted, so meta robots tags could not be verified.',
              'Increase Playwright budget or rescan this page individually to inspect rendered meta robots tags.'
            );
          }
        } else if (JS_DEPENDENT_CHECK_IDS.has(probe.id)) {
          result = buildCheckResult(
            probe.id,
            'not_checked',
            'Skipped because this page appears to require JavaScript rendering and the Playwright budget was exhausted.',
            'Rescan this page individually or increase the Playwright page budget to audit the rendered DOM.'
          );
        } else {
          result = probe;
        }
        context.onCheckTiming?.(result.id, Date.now() - t0);
        return result;
      })
    );
    return sortChecksByPriority(results);
  }

  const results = await Promise.all(
    ALL_CHECKS.map(async (checkFn) => {
      const t0 = Date.now();
      const result = await checkFn(context);
      context.onCheckTiming?.(result.id, Date.now() - t0);
      return result;
    })
  );
  return sortChecksByPriority(results);
}
