import { describe, expect, it } from 'vitest';
import { checkHttps } from '@/lib/checks/https';
import { makeContext } from './helpers';

describe('checkHttps', () => {
  it('passes for https URLs and http-to-https upgrades', () => {
    expect(checkHttps(makeContext({ finalUrl: 'https://example.com/' })).status).toBe('pass');
    expect(
      checkHttps(makeContext({ initialUrl: 'http://example.com/', finalUrl: 'https://example.com/' })).status
    ).toBe('pass');
  });

  it('fails for insecure http final URLs with fixed critical severity', () => {
    const res = checkHttps(makeContext({ initialUrl: 'http://example.com/', finalUrl: 'http://example.com/' }));
    expect(res.status).toBe('fail');
    expect(res.severity).toBe('critical');
  });

  it('returns not_checked when finalUrl is missing', () => {
    const res = checkHttps(makeContext({ finalUrl: null }));
    expect(res.status).toBe('not_checked');
    expect(res.severity).toBe('critical');
  });
});
