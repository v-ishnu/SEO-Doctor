import * as cheerio from 'cheerio';
import { sanitizeUntrustedText } from '@/lib/security/untrustedContent';
import { validateAndNormalizeUrl } from '@/lib/security/urlValidator';

export interface ExtractedPageContext {
  pageSnippet: string | null;
  imagesMissingAlt: string[];
}

/**
 * Extracts a compact, sanitized plain-text summary and up to 5 absolute
 * http(s) URLs of images lacking descriptive alt text. Stored during audit so
 * Phase 3 suggestions never need to re-fetch HTML on click.
 */
export function extractPageContextForLlm(
  html: string,
  pageUrl: string,
  maxChars = 1800
): ExtractedPageContext {
  const $ = cheerio.load(html);

  const imagesMissingAlt: string[] = [];
  const seenImages = new Set<string>();
  $('img').each((_idx, el) => {
    if (imagesMissingAlt.length >= 5) return false;
    const alt = $(el).attr('alt');
    const role = ($(el).attr('role') ?? '').toLowerCase();
    const ariaHidden = ($(el).attr('aria-hidden') ?? '').toLowerCase();
    const isDecorative = role === 'presentation' || role === 'none' || ariaHidden === 'true';
    const lacksAlt = alt === undefined || (alt.trim().length === 0 && !isDecorative);
    if (!lacksAlt) return undefined;

    const rawSrc = ($(el).attr('src') ?? '').trim();
    if (!rawSrc || rawSrc.startsWith('data:')) return undefined;
    try {
      const resolved = validateAndNormalizeUrl(new URL(rawSrc, pageUrl).toString()).toString();
      if (!seenImages.has(resolved)) {
        seenImages.add(resolved);
        imagesMissingAlt.push(resolved);
      }
    } catch {
      // Ignore malformed/blocked image URLs.
    }
    return undefined;
  });

  const parts: string[] = [];
  const title = sanitizeUntrustedText($('head title').first().text(), { maxLength: 160 });
  if (title) parts.push(`Title: ${title}`);

  const desc = sanitizeUntrustedText(
    $('head meta[name="description"]').first().attr('content') ?? '',
    { maxLength: 260 }
  );
  if (desc) parts.push(`Meta description: ${desc}`);

  const h1 = sanitizeUntrustedText($('h1').first().text(), { maxLength: 160 });
  if (h1) parts.push(`H1: ${h1}`);

  const h2s: string[] = [];
  $('h2').each((_idx, el) => {
    if (h2s.length >= 5) return false;
    const text = sanitizeUntrustedText($(el).text(), { maxLength: 80 });
    if (text) h2s.push(text);
    return undefined;
  });
  if (h2s.length > 0) parts.push(`H2: ${h2s.join(' | ')}`);

  $('script, style, noscript, svg, template').remove();
  const bodyExcerpt = sanitizeUntrustedText($('body').text(), {
    maxLength: Math.max(200, maxChars - parts.join('\n').length - 40),
  });
  if (bodyExcerpt) parts.push(`Body excerpt: ${bodyExcerpt}`);

  const combined = parts.join('\n').trim();
  const pageSnippet =
    combined.length > 0
      ? sanitizeUntrustedText(combined, { maxLength: maxChars, preserveNewlines: true })
      : null;

  return {
    pageSnippet,
    imagesMissingAlt,
  };
}
