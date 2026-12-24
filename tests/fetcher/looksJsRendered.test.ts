import { describe, expect, it } from 'vitest';
import { looksJsRendered } from '@/lib/fetcher/fetchPage';

describe('looksJsRendered', () => {
  it('detects empty SPA shells with script bundles', () => {
    const spa = '<html><body><div id="root"></div><script src="/app.js"></script></body></html>';
    expect(looksJsRendered(spa)).toBe(true);
  });

  it('does not trigger Playwright for normal static HTML', () => {
    const staticHtml = `<html><body><h1>SEO Doctor Guide</h1><p>${'Readable content. '.repeat(20)}</p></body></html>`;
    expect(looksJsRendered(staticHtml)).toBe(false);
  });
});
