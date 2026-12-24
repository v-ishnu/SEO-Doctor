import { describe, expect, it } from 'vitest';
import { checkOpenGraph } from '@/lib/checks/openGraph';
import { makeContext } from './helpers';

describe('checkOpenGraph', () => {
  it('passes when all four core OG tags are present', () => {
    const html = `<html><head>
      <meta property="og:title" content="Example">
      <meta property="og:description" content="Desc">
      <meta property="og:image" content="https://example.com/img.png">
      <meta property="og:url" content="https://example.com/">
    </head></html>`;
    expect(checkOpenGraph(makeContext({ html })).status).toBe('pass');
  });

  it('warns when partial and fails when all missing', () => {
    expect(
      checkOpenGraph(makeContext({ html: '<html><head><meta property="og:title" content="Only"></head></html>' }))
        .status
    ).toBe('warn');
    expect(checkOpenGraph(makeContext()).status).toBe('fail');
    expect(checkOpenGraph(makeContext({ html: null })).status).toBe('not_checked');
  });
});
