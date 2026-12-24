import { describe, expect, it } from 'vitest';
import { checkTitle } from '@/lib/checks/title';
import { makeContext } from './helpers';

describe('checkTitle', () => {
  it('passes for well-sized single title', () => {
    const res = checkTitle(
      makeContext({ html: '<html><head><title>SEO Doctor Technical Audit Guide</title></head><body></body></html>' })
    );
    expect(res.status).toBe('pass');
    expect(res.severity).toBe('high');
  });

  it('fails when missing or empty, warns when short/long/duplicate', () => {
    expect(checkTitle(makeContext({ html: '<html><head></head></html>' })).status).toBe('fail');
    expect(checkTitle(makeContext({ html: '<html><head><title>   </title></head></html>' })).status).toBe('fail');
    expect(checkTitle(makeContext({ html: '<html><head><title>Short</title></head></html>' })).status).toBe('warn');
    expect(
      checkTitle(makeContext({ html: `<html><head><title>${'A'.repeat(70)}</title></head></html>` })).status
    ).toBe('warn');
    expect(
      checkTitle(
        makeContext({
          html: '<html><head><title>First Title Here Right</title><title>Second</title></head></html>',
        })
      ).status
    ).toBe('warn');
    expect(checkTitle(makeContext({ html: null })).status).toBe('not_checked');
  });
});
