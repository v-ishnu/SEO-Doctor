import { buildCheckResult } from '@/lib/checks/metadata';
import type { CheckContext, CheckResult } from '@/lib/checks/types';

const REQUIRED_OG_TAGS = ['og:title', 'og:description', 'og:image', 'og:url'] as const;

export function checkOpenGraph(context: CheckContext): CheckResult {
  const $ = context.$;
  if (!$) {
    return buildCheckResult(
      'open-graph',
      'not_checked',
      'HTML was unavailable, so Open Graph tags could not be inspected.',
      'Ensure the page returns readable HTML and re-run the scan.'
    );
  }

  const found = new Map<string, string>();
  $('head meta').each((_idx, el) => {
    const property = ($(el).attr('property') ?? $(el).attr('name') ?? '').trim().toLowerCase();
    const content = ($(el).attr('content') ?? '').trim();
    if (property.startsWith('og:') && content) {
      found.set(property, content);
    }
  });

  const missing = REQUIRED_OG_TAGS.filter((tag) => !found.has(tag));

  if (missing.length === REQUIRED_OG_TAGS.length) {
    return buildCheckResult(
      'open-graph',
      'fail',
      'No core Open Graph tags found (missing og:title, og:description, og:image, og:url).',
      'Add <meta property="og:title">, og:description, og:image, and og:url inside <head> for clean social sharing previews.'
    );
  }

  if (missing.length > 0) {
    return buildCheckResult(
      'open-graph',
      'warn',
      `Missing Open Graph tag(s): ${missing.join(', ')}. Present: ${[...found.keys()].join(', ')}.`,
      `Add the missing tag(s) (${missing.join(', ')}) inside <head> to improve link previews across social platforms.`
    );
  }

  return buildCheckResult(
    'open-graph',
    'pass',
    `All core Open Graph tags present (${REQUIRED_OG_TAGS.join(', ')}).`,
    'No action needed.'
  );
}
