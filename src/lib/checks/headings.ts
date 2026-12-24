import { buildCheckResult } from '@/lib/checks/metadata';
import type { CheckContext, CheckResult } from '@/lib/checks/types';
import { sanitizeUntrustedText } from '@/lib/security/untrustedContent';

export function checkHeadings(context: CheckContext): CheckResult {
  const $ = context.$;
  if (!$) {
    return buildCheckResult(
      'headings',
      'not_checked',
      'HTML was unavailable, so headings could not be inspected.',
      'Ensure the page returns readable HTML and re-run the scan.'
    );
  }

  const headings: Array<{ level: number; text: string }> = [];
  $('h1, h2, h3, h4, h5, h6').each((_idx, el) => {
    const tag = 'tagName' in el ? String(el.tagName).toLowerCase() : '';
    const level = Number(tag.slice(1));
    if (level >= 1 && level <= 6) {
      headings.push({
        level,
        text: sanitizeUntrustedText($(el).text(), { maxLength: 80 }),
      });
    }
  });

  const h1s = headings.filter((h) => h.level === 1);
  const skips: string[] = [];
  for (let i = 1; i < headings.length; i += 1) {
    const prev = headings[i - 1];
    const curr = headings[i];
    if (prev && curr && curr.level > prev.level + 1) {
      skips.push(`H${prev.level} → H${curr.level}`);
    }
  }

  if (h1s.length === 0) {
    return buildCheckResult(
      'headings',
      'fail',
      `No <h1> heading found (${headings.length} total headings detected).`,
      'Add a single descriptive <h1> heading representing the main topic of the page.'
    );
  }

  const issues: string[] = [];
  if (h1s.length > 1) {
    issues.push(`found ${h1s.length} <h1> tags (typically best to use one primary <h1>)`);
  }
  const firstHeading = headings[0];
  if (firstHeading && firstHeading.level !== 1) {
    issues.push(`first heading is <h${firstHeading.level}> instead of <h1>`);
  }
  if (skips.length > 0) {
    issues.push(`skipped heading level(s): ${skips.slice(0, 5).join(', ')}`);
  }

  if (issues.length > 0) {
    return buildCheckResult(
      'headings',
      'warn',
      `Heading issues found: ${issues.join('; ')}. Primary H1: "${h1s[0]?.text ?? ''}".`,
      'Use one main <h1> at the top of the content hierarchy and step down sequentially (H1 → H2 → H3) without skipping levels.'
    );
  }

  return buildCheckResult(
    'headings',
    'pass',
    `Single H1 present ("${h1s[0]?.text ?? ''}") with logical heading order across ${headings.length} heading(s).`,
    'No action needed.'
  );
}
