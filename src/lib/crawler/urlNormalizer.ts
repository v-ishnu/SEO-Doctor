import { validateAndNormalizeUrl } from '@/lib/security/urlValidator';

/**
 * Pure marketing/analytics query parameters stripped ONLY when computing the
 * deduplication key. `ref` is intentionally preserved because it can alter
 * rendered page content on many sites.
 */
const TRACKING_PARAM_NAMES = new Set([
  'gclid',
  'fbclid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  'igshid',
  '_ga',
  '_gl',
  'dclid',
  'yclid',
]);

const NON_HTML_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.gif',
  '.webp',
  '.avif',
  '.svg',
  '.ico',
  '.bmp',
  '.tiff',
  '.pdf',
  '.zip',
  '.tar',
  '.gz',
  '.rar',
  '.7z',
  '.css',
  '.js',
  '.mjs',
  '.cjs',
  '.map',
  '.json',
  '.xml',
  '.rss',
  '.atom',
  '.woff',
  '.woff2',
  '.ttf',
  '.eot',
  '.otf',
  '.mp3',
  '.mp4',
  '.webm',
  '.ogg',
  '.wav',
  '.mov',
  '.avi',
  '.csv',
  '.xls',
  '.xlsx',
  '.doc',
  '.docx',
  '.ppt',
  '.pptx',
]);

function isTrackingParam(key: string): boolean {
  const lower = key.toLowerCase();
  if (lower.startsWith('utm_')) return true;
  return TRACKING_PARAM_NAMES.has(lower);
}

/**
 * Resolves a discovered href/loc against an optional base URL and validates that
 * it is a safe http/https URL, preserving its exact path, casing, trailing slash,
 * and query string as discovered (only `#fragment` is removed since HTTP never
 * sends fragments).
 */
export function prepareFetchUrl(rawUrl: string, baseUrl?: string): string | null {
  const trimmed = rawUrl.trim();
  if (
    !trimmed ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('mailto:') ||
    trimmed.startsWith('tel:') ||
    trimmed.startsWith('javascript:') ||
    trimmed.startsWith('data:')
  ) {
    return null;
  }

  let resolved: string;
  try {
    resolved = baseUrl ? new URL(trimmed, baseUrl).toString() : trimmed;
    const validated = validateAndNormalizeUrl(resolved);
    return validated.toString();
  } catch {
    return null;
  }
}

/**
 * Computes a canonical deduplication key for crawling and link comparisons.
 * IMPORTANT: Use this return value strictly as a dedupe/comparison key—always
 * fetch the original URL returned by `prepareFetchUrl()`.
 */
export function normalizeCrawlUrl(rawUrl: string, baseUrl?: string): string | null {
  const prepared = prepareFetchUrl(rawUrl, baseUrl);
  if (!prepared) return null;

  let parsed: URL;
  try {
    parsed = new URL(prepared);
  } catch {
    return null;
  }

  parsed.protocol = parsed.protocol.toLowerCase();
  parsed.hostname = parsed.hostname.toLowerCase();
  parsed.hash = '';

  if (
    (parsed.protocol === 'http:' && parsed.port === '80') ||
    (parsed.protocol === 'https:' && parsed.port === '443')
  ) {
    parsed.port = '';
  }

  // Collapse duplicate slashes and normalize trailing slash (keep "/" for root).
  let pathname = parsed.pathname.replace(/\/{2,}/g, '/');
  if (pathname.length > 1 && pathname.endsWith('/')) {
    pathname = pathname.slice(0, -1);
  }
  parsed.pathname = pathname || '/';

  // Remove known pure tracking parameters (do NOT remove `ref`) and sort the rest.
  const kept: Array<[string, string]> = [];
  for (const [key, value] of parsed.searchParams.entries()) {
    if (isTrackingParam(key)) continue;
    kept.push([key, value]);
  }
  kept.sort((a, b) => {
    const keyDiff = a[0].localeCompare(b[0]);
    if (keyDiff !== 0) return keyDiff;
    return a[1].localeCompare(b[1]);
  });

  parsed.search = '';
  for (const [key, value] of kept) {
    parsed.searchParams.append(key, value);
  }

  return parsed.toString();
}

export function isSameCrawlHost(rawUrl: string, allowedHostname: string): boolean {
  try {
    return new URL(rawUrl).hostname.toLowerCase() === allowedHostname.toLowerCase();
  } catch {
    return false;
  }
}

export function isLikelyHtmlUrl(rawUrl: string): boolean {
  try {
    const pathname = new URL(rawUrl).pathname.toLowerCase();
    const lastDot = pathname.lastIndexOf('.');
    const lastSlash = pathname.lastIndexOf('/');
    if (lastDot === -1 || lastDot < lastSlash) return true;
    const ext = pathname.slice(lastDot);
    return !NON_HTML_EXTENSIONS.has(ext);
  } catch {
    return false;
  }
}
