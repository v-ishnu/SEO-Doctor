import { buildCheckResult } from '@/lib/checks/metadata';
import type { CheckContext, CheckResult } from '@/lib/checks/types';
import { sanitizeUntrustedText } from '@/lib/security/untrustedContent';

const MIN_TITLE_LENGTH = 20;
const MAX_TITLE_LENGTH = 60;

export function checkTitle(context: CheckContext): CheckResult {
  if (!context.$) {
    return buildCheckResult(
      'title',
      'not_checked',
      'HTML was unavailable, so the <title> tag could not be inspected.',
      'Ensure the page returns readable HTML and re-run the scan.'
    );
  }

  const titles = context.$('head title');
  const count = titles.length;
  const rawTitle = titles.first().text();
  const title = sanitizeUntrustedText(rawTitle, { maxLength: 160 });

  if (count === 0 || title.length === 0) {
    return buildCheckResult(
      'title',
      'fail',
      'Missing or empty <title> tag.',
      'Add a unique, descriptive <title> inside <head> (roughly 30–60 characters) summarizing the page topic.'
    );
  }

  if (count > 1) {
    return buildCheckResult(
      'title',
      'warn',
      `Found ${count} <title> tags in <head>; first title is "${title}" (${title.length} chars).`,
      'Keep only one <title> tag per HTML document to avoid ambiguous title signals.'
    );
  }

  if (title.length < MIN_TITLE_LENGTH) {
    return buildCheckResult(
      'title',
      'warn',
      `Title tag is short (${title.length} chars): "${title}".`,
      `Expand the title to roughly ${MIN_TITLE_LENGTH}–${MAX_TITLE_LENGTH} characters with clear, relevant wording.`
    );
  }

  if (title.length > MAX_TITLE_LENGTH) {
    return buildCheckResult(
      'title',
      'warn',
      `Title tag may be truncated in search results (${title.length} chars): "${title}".`,
      `Consider tightening the title to roughly ${MAX_TITLE_LENGTH} characters or fewer, keeping the main topic near the start.`
    );
  }

  return buildCheckResult(
    'title',
    'pass',
    `Title tag is present and well-sized (${title.length} chars): "${title}".`,
    'No action needed.'
  );
}
