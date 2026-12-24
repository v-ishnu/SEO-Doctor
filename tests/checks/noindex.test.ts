import { describe, expect, it } from 'vitest';
import { checkNoindex } from '@/lib/checks/noindex';
import { makeContext } from './helpers';

describe('checkNoindex', () => {
  it('passes when no noindex directive is present', () => {
    const res = checkNoindex(
      makeContext({ html: '<html><head><meta name="robots" content="index, follow"></head></html>' })
    );
    expect(res.status).toBe('pass');
  });

  it('fails on meta robots noindex/none and X-Robots-Tag noindex', () => {
    expect(
      checkNoindex(makeContext({ html: '<html><head><meta name="robots" content="noindex, follow"></head></html>' }))
        .status
    ).toBe('fail');
    expect(
      checkNoindex(makeContext({ html: '<html><head><meta name="googlebot" content="none"></head></html>' })).status
    ).toBe('fail');
    expect(checkNoindex(makeContext({ headers: { 'x-robots-tag': 'noindex' } })).status).toBe('fail');
    expect(checkNoindex(makeContext({ html: null, httpStatus: null })).status).toBe('not_checked');
  });
});
