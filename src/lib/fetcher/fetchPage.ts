import * as cheerio from 'cheerio';
import { getEnv } from '@/lib/env';
import { fetchWithPlaywright } from '@/lib/fetcher/playwrightFetch';
import type { RedirectHop } from '@/lib/security/safeFetch';
import { safeFetch } from '@/lib/security/safeFetch';

export interface FetchedPageResult {
  initialUrl: string;
  finalUrl: string;
  status: number;
  headers: Record<string, string>;
  html: string;
  htmlSizeBytes: number;
  redirectChain: RedirectHop[];
  responseTimeMs: number;
  renderMode: 'static' | 'playwright';
  playwrightNote: string | null;
}

/**
 * Heuristic check to avoid launching Playwright unless the static HTML looks
 * like a client-side rendered shell with minimal readable content.
 */
export function looksJsRendered(html: string): boolean {
  const $ = cheerio.load(html);
  $('script, style, noscript, svg').remove();
  const bodyText = $('body').text().replace(/\s+/g, ' ').trim();
  const hasSpaRoot =
    $('#root, #app, #__next, #__nuxt, app-root').length > 0 ||
    /enable javascript|you need to enable javascript/i.test(html);
  const scriptCount = cheerio.load(html)('script').length;

  return hasSpaRoot && bodyText.length < 180 && scriptCount > 0;
}

export async function fetchPage(
  normalizedUrl: string,
  options: { robotsAllowed: boolean | null }
): Promise<FetchedPageResult> {
  const env = getEnv();
  const staticRes = await safeFetch(normalizedUrl, {
    timeoutMs: env.FETCH_TIMEOUT_MS,
    maxBytes: env.FETCH_MAX_BYTES,
    maxRedirects: env.MAX_REDIRECTS,
    userAgent: env.SCAN_USER_AGENT,
  });

  const contentType = staticRes.headers['content-type'] ?? '';
  const isHtml = contentType.includes('text/html') || contentType.includes('application/xhtml+xml') || /<html/i.test(staticRes.text);

  if (
    isHtml &&
    staticRes.status >= 200 &&
    staticRes.status < 300 &&
    env.PLAYWRIGHT_ENABLED &&
    options.robotsAllowed !== false &&
    looksJsRendered(staticRes.text)
  ) {
    try {
      const rendered = await fetchWithPlaywright(staticRes.url, {
        timeoutMs: env.PLAYWRIGHT_TIMEOUT_MS,
        userAgent: env.SCAN_USER_AGENT,
      });

      return {
        initialUrl: normalizedUrl,
        finalUrl: rendered.url,
        status: rendered.status || staticRes.status,
        headers: { ...staticRes.headers, ...rendered.headers },
        html: rendered.html,
        htmlSizeBytes: Buffer.byteLength(rendered.html, 'utf8'),
        redirectChain: staticRes.redirectChain,
        responseTimeMs: rendered.responseTimeMs,
        renderMode: 'playwright',
        playwrightNote: null,
      };
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Playwright rendering failed';
      return {
        initialUrl: normalizedUrl,
        finalUrl: staticRes.url,
        status: staticRes.status,
        headers: staticRes.headers,
        html: staticRes.text,
        htmlSizeBytes: staticRes.body.byteLength,
        redirectChain: staticRes.redirectChain,
        responseTimeMs: staticRes.responseTimeMs,
        renderMode: 'static',
        playwrightNote: `JS rendering fallback failed; analyzed static HTML instead (${reason}).`,
      };
    }
  }

  return {
    initialUrl: normalizedUrl,
    finalUrl: staticRes.url,
    status: staticRes.status,
    headers: staticRes.headers,
    html: staticRes.text,
    htmlSizeBytes: staticRes.body.byteLength,
    redirectChain: staticRes.redirectChain,
    responseTimeMs: staticRes.responseTimeMs,
    renderMode: 'static',
    playwrightNote: null,
  };
}
