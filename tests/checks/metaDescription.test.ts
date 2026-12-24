import { describe, expect, it } from 'vitest';
import { checkMetaDescription } from '@/lib/checks/metaDescription';
import { makeContext } from './helpers';

describe('checkMetaDescription', () => {
  it('passes for optimal length description', () => {
    const desc = 'Audit your website for technical SEO issues with clear evidence and practical fix recommendations.';
    const res = checkMetaDescription(
      makeContext({ html: `<html><head><meta name="description" content="${desc}"></head></html>` })
    );
    expect(res.status).toBe('pass');
  });

  it('fails when missing/empty and warns when short/long/duplicate', () => {
    expect(checkMetaDescription(makeContext()).status).toBe('fail');
    expect(
      checkMetaDescription(makeContext({ html: '<html><head><meta name="description" content="  "></head></html>' }))
        .status
    ).toBe('fail');
    expect(
      checkMetaDescription(makeContext({ html: '<html><head><meta name="description" content="Too short"></head></html>' }))
        .status
    ).toBe('warn');
    expect(
      checkMetaDescription(
        makeContext({ html: `<html><head><meta name="description" content="${'x'.repeat(180)}"></head></html>` })
      ).status
    ).toBe('warn');
    expect(
      checkMetaDescription(
        makeContext({
          html: `<html><head><meta name="description" content="${'a'.repeat(90)}"><meta name="description" content="dup"></head></html>`,
        })
      ).status
    ).toBe('warn');
    expect(checkMetaDescription(makeContext({ html: null })).status).toBe('not_checked');
  });
});
