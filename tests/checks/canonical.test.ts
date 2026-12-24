import { describe, expect, it } from 'vitest';
import { checkCanonical } from '@/lib/checks/canonical';
import { makeContext } from './helpers';

describe('checkCanonical', () => {
  it('passes for matching absolute canonical URL', () => {
    const res = checkCanonical(
      makeContext({
        finalUrl: 'https://example.com/page',
        html: '<html><head><link rel="canonical" href="https://example.com/page"></head></html>',
      })
    );
    expect(res.status).toBe('pass');
  });

  it('warns when missing, relative, or pointing to another URL; fails when duplicate/empty/invalid', () => {
    expect(checkCanonical(makeContext()).status).toBe('warn');
    expect(
      checkCanonical(makeContext({ html: '<html><head><link rel="canonical" href="/page"></head></html>' })).status
    ).toBe('warn');
    expect(
      checkCanonical(
        makeContext({
          finalUrl: 'https://example.com/page',
          html: '<html><head><link rel="canonical" href="https://example.com/other"></head></html>',
        })
      ).status
    ).toBe('warn');
    expect(
      checkCanonical(
        makeContext({
          html: '<html><head><link rel="canonical" href="https://example.com/a"><link rel="canonical" href="https://example.com/b"></head></html>',
        })
      ).status
    ).toBe('fail');
    expect(
      checkCanonical(makeContext({ html: '<html><head><link rel="canonical" href="   "></head></html>' })).status
    ).toBe('fail');
    expect(checkCanonical(makeContext({ html: null })).status).toBe('not_checked');
  });
});
