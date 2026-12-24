import { describe, expect, it } from 'vitest';
import { checkBrokenLinks } from '@/lib/checks/brokenLinks';
import { makeContext } from './helpers';

describe('checkBrokenLinks', () => {
  it('passes when all checked links respond healthy', async () => {
    const res = await checkBrokenLinks(
      makeContext({
        html: '<html><body><a href="/about">About</a><a href="https://docs.example.org">Docs</a><a href="mailto:a@b.com">Mail</a></body></html>',
        linkChecker: async (url) => ({ url, status: 200, ok: true }),
      })
    );
    expect(res.status).toBe('pass');
  });

  it('fails when any checked link returns an error', async () => {
    const res = await checkBrokenLinks(
      makeContext({
        html: '<html><body><a href="/ok">OK</a><a href="/missing">Missing</a></body></html>',
        linkChecker: async (url) =>
          url.endsWith('/missing') ? { url, status: 404, ok: false } : { url, status: 200, ok: true },
      })
    );
    expect(res.status).toBe('fail');
    expect(res.evidence).toContain('/missing');
  });

  it('skips same-origin links disallowed by robots.txt and returns not_checked if none left', async () => {
    const res = await checkBrokenLinks(
      makeContext({
        html: '<html><body><a href="/private">Private</a></body></html>',
        robots: {
          checked: true,
          url: 'https://example.com/robots.txt',
          found: true,
          status: 200,
          allowedForTarget: true,
          crawlDelayMs: null,
          sitemapUrls: [],
          rawText: 'User-agent: *\nDisallow: /private',
          error: null,
          isAllowed: () => false,
        },
        linkChecker: async (url) => {
          throw new Error(`Should not have checked disallowed URL: ${url}`);
        },
      })
    );
    expect(res.status).toBe('not_checked');
  });
});
