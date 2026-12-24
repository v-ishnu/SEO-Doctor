import { buildCheckResult } from '@/lib/checks/metadata';
import type { CheckContext, CheckResult } from '@/lib/checks/types';
import { sanitizeUntrustedText } from '@/lib/security/untrustedContent';

const MIN_DESC_LENGTH = 70;
const MAX_DESC_LENGTH = 160;

export function checkMetaDescription(context: CheckContext): CheckResult {
  if (!context.$) {
    return buildCheckResult(
      'meta-description',
      'not_checked',
      'HTML was unavailable, so meta description could not be inspected.',
      'Ensure the page returns readable HTML and re-run the scan.'
    );
  }

  const metas = context.$('head meta').filter((_idx, el) => {
    const name = context.$?.(el).attr('name');
    return name?.trim().toLowerCase() === 'description';
  });

  if (metas.length === 0) {
    return buildCheckResult(
      'meta-description',
      'fail',
      'No <meta name="description"> tag found in <head>.',
      `Add a concise, accurate <meta name="description" content="..."> summarizing the page (about ${MIN_DESC_LENGTH}–${MAX_DESC_LENGTH} characters).`
    );
  }

  const rawContent = metas.first().attr('content') ?? '';
  const description = sanitizeUntrustedText(rawContent, { maxLength: 240 });

  if (!description) {
    return buildCheckResult(
      'meta-description',
      'fail',
      'Meta description tag exists but its content attribute is empty.',
      `Populate the content attribute with a helpful summary (${MIN_DESC_LENGTH}–${MAX_DESC_LENGTH} characters).`
    );
  }

  if (metas.length > 1) {
    return buildCheckResult(
      'meta-description',
      'warn',
      `Found ${metas.length} meta description tags; first is ${description.length} chars.`,
      'Remove duplicate <meta name="description"> tags so only one clear summary remains.'
    );
  }

  if (description.length < MIN_DESC_LENGTH) {
    return buildCheckResult(
      'meta-description',
      'warn',
      `Meta description is short (${description.length} chars): "${description}".`,
      `Consider expanding it to around ${MIN_DESC_LENGTH}–${MAX_DESC_LENGTH} characters to better describe the page.`
    );
  }

  if (description.length > MAX_DESC_LENGTH) {
    return buildCheckResult(
      'meta-description',
      'warn',
      `Meta description may be truncated in search snippets (${description.length} chars).`,
      `Trim the meta description to around ${MAX_DESC_LENGTH} characters while keeping the key summary intact.`
    );
  }

  return buildCheckResult(
    'meta-description',
    'pass',
    `Meta description is present and well-sized (${description.length} chars).`,
    'No action needed.'
  );
}
