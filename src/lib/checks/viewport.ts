import { buildCheckResult } from '@/lib/checks/metadata';
import type { CheckContext, CheckResult } from '@/lib/checks/types';

export function checkViewport(context: CheckContext): CheckResult {
  const $ = context.$;
  if (!$) {
    return buildCheckResult(
      'viewport',
      'not_checked',
      'HTML was unavailable, so the viewport meta tag could not be inspected.',
      'Ensure the page returns readable HTML and re-run the scan.'
    );
  }

  const headViewport = $('head meta').filter((_idx, el) => {
    return ($(el).attr('name') ?? '').trim().toLowerCase() === 'viewport';
  });

  // Fallback: detect viewport tags placed outside <head> (for example when an
  // earlier <header>/<div> inside <head> causes HTML5 parsers to close <head> early).
  const bodyViewport =
    headViewport.length > 0
      ? headViewport
      : $('meta').filter((_idx, el) => {
          if ($(el).parents('noscript, template').length > 0) return false;
          return ($(el).attr('name') ?? '').trim().toLowerCase() === 'viewport';
        });

  if (bodyViewport.length === 0) {
    return buildCheckResult(
      'viewport',
      'fail',
      'Missing <meta name="viewport"> tag in <head>.',
      'Add <meta name="viewport" content="width=device-width, initial-scale=1"> inside <head> for proper mobile scaling.'
    );
  }

  const placedOutsideHead = headViewport.length === 0;
  const content = (bodyViewport.first().attr('content') ?? '').trim();
  const lower = content.toLowerCase();
  const hasDeviceWidth = /width\s*=\s*device-width/.test(lower);
  const blocksZoom = /user-scalable\s*=\s*(no|0)/.test(lower);

  if (placedOutsideHead) {
    const notes: string[] = [];
    if (!hasDeviceWidth) notes.push('it is also missing width=device-width');
    if (blocksZoom) notes.push('it also disables pinch-to-zoom');
    const extra = notes.length > 0 ? ` Additionally, ${notes.join(' and ')}.` : '';
    return buildCheckResult(
      'viewport',
      'warn',
      `Viewport tag found outside <head> (parsed in <body>): "${content}". This commonly happens when a <header>, <div>, or other body element appears before </head> and forces HTML5 parsers to close <head> early.${extra}`,
      'Move <meta name="viewport" content="width=device-width, initial-scale=1"> near the top of <head> and remove any HTML body elements (like <header> or <div>) placed inside <head>.'
    );
  }

  if (!hasDeviceWidth) {
    return buildCheckResult(
      'viewport',
      'warn',
      `Viewport tag is present ("${content}") but does not include width=device-width.`,
      'Update the tag to <meta name="viewport" content="width=device-width, initial-scale=1">.'
    );
  }

  if (blocksZoom) {
    return buildCheckResult(
      'viewport',
      'warn',
      `Viewport tag disables pinch-to-zoom ("${content}"), which hurts mobile accessibility.`,
      'Remove user-scalable=no / user-scalable=0 so users can zoom comfortably on mobile devices.'
    );
  }

  return buildCheckResult(
    'viewport',
    'pass',
    `Responsive viewport tag configured: "${content}".`,
    'No action needed.'
  );
}
