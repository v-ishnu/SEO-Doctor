import * as cheerio from 'cheerio';
import type { CheckContext } from '@/lib/checks/types';

export function makeContext(overrides: Partial<CheckContext> = {}): CheckContext {
  const html = overrides.html === undefined ? '<html><head></head><body></body></html>' : overrides.html;
  return {
    initialUrl: 'https://example.com/',
    finalUrl: 'https://example.com/',
    httpStatus: 200,
    headers: {},
    redirectChain: [],
    html,
    $: html === null ? null : cheerio.load(html),
    robots: null,
    sitemap: null,
    ...overrides,
  };
}
