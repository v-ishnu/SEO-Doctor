import { buildCheckResult } from '@/lib/checks/metadata';
import type { CheckContext, CheckResult } from '@/lib/checks/types';

export function checkImageAlt(context: CheckContext): CheckResult {
  const $ = context.$;
  if (!$) {
    return buildCheckResult(
      'image-alt',
      'not_checked',
      'HTML was unavailable, so image alt attributes could not be inspected.',
      'Ensure the page returns readable HTML and re-run the scan.'
    );
  }

  const images = $('img');
  if (images.length === 0) {
    return buildCheckResult(
      'image-alt',
      'pass',
      'No <img> elements found on the page.',
      'No action needed. When adding meaningful images, include descriptive alt attributes.'
    );
  }

  let missingAlt = 0;
  let emptyAlt = 0;
  let decorativeSkipped = 0;

  images.each((_idx, el) => {
    const alt = $(el).attr('alt');
    const role = $(el).attr('role')?.toLowerCase();
    const ariaHidden = $(el).attr('aria-hidden')?.toLowerCase();

    if (alt === undefined) {
      missingAlt += 1;
    } else if (alt.trim().length === 0) {
      if (role === 'presentation' || role === 'none' || ariaHidden === 'true') {
        decorativeSkipped += 1;
      } else {
        emptyAlt += 1;
      }
    }
  });

  const total = images.length;
  const issueCount = missingAlt + emptyAlt;

  if (issueCount === 0) {
    return buildCheckResult(
      'image-alt',
      'pass',
      `All ${total} image(s) have alt attributes${decorativeSkipped > 0 ? ` (${decorativeSkipped} marked decorative)` : ''}.`,
      'No action needed.'
    );
  }

  const ratio = issueCount / total;
  const status = missingAlt > 0 && ratio >= 0.5 ? 'fail' : 'warn';

  return buildCheckResult(
    'image-alt',
    status,
    `${issueCount} of ${total} image(s) lack descriptive alt text (${missingAlt} missing alt attribute, ${emptyAlt} empty alt without decorative role/aria-hidden).`,
    'Add concise, descriptive alt text to informative images. For purely decorative images, use alt="" alongside role="presentation" or aria-hidden="true".'
  );
}
