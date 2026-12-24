import { describe, expect, it } from 'vitest';
import { checkHeadings } from '@/lib/checks/headings';
import { makeContext } from './helpers';

describe('checkHeadings', () => {
  it('passes for single H1 with valid sequential order', () => {
    const res = checkHeadings(
      makeContext({ html: '<html><body><h1>Main</h1><h2>Sub</h2><h3>Detail</h3></body></html>' })
    );
    expect(res.status).toBe('pass');
  });

  it('fails when H1 is missing', () => {
    const res = checkHeadings(makeContext({ html: '<html><body><h2>Sub only</h2></body></html>' }));
    expect(res.status).toBe('fail');
  });

  it('warns on multiple H1s, skipped heading levels, or non-H1 first heading', () => {
    expect(
      checkHeadings(makeContext({ html: '<html><body><h1>One</h1><h1>Two</h1></body></html>' })).status
    ).toBe('warn');
    expect(
      checkHeadings(makeContext({ html: '<html><body><h1>One</h1><h3>Skipped</h3></body></html>' })).status
    ).toBe('warn');
    expect(
      checkHeadings(makeContext({ html: '<html><body><h2>First</h2><h1>Main</h1></body></html>' })).status
    ).toBe('warn');
    expect(checkHeadings(makeContext({ html: null })).status).toBe('not_checked');
  });
});
