import { describe, expect, it } from 'vitest';
import { checkRedirects } from '@/lib/checks/redirects';
import { makeContext } from './helpers';

describe('checkRedirects', () => {
  it('passes with no redirects or single permanent redirect', () => {
    expect(checkRedirects(makeContext({ redirectChain: [] })).status).toBe('pass');
    expect(
      checkRedirects(makeContext({ redirectChain: [{ url: 'http://example.com/', status: 301 }] })).status
    ).toBe('pass');
  });

  it('warns on temporary redirect or 2 hops, fails on 3+ hops', () => {
    expect(
      checkRedirects(makeContext({ redirectChain: [{ url: 'http://example.com/', status: 302 }] })).status
    ).toBe('warn');
    expect(
      checkRedirects(
        makeContext({
          redirectChain: [
            { url: 'http://a.example/', status: 301 },
            { url: 'https://a.example/', status: 301 },
          ],
        })
      ).status
    ).toBe('warn');
    expect(
      checkRedirects(
        makeContext({
          redirectChain: [
            { url: 'http://a.example/', status: 301 },
            { url: 'https://a.example/', status: 301 },
            { url: 'https://www.a.example/', status: 302 },
          ],
        })
      ).status
    ).toBe('fail');
  });

  it('returns not_checked when fetch failed', () => {
    expect(checkRedirects(makeContext({ httpStatus: null, finalUrl: null })).status).toBe('not_checked');
  });
});
