import { describe, expect, it } from 'vitest';
import { checkViewport } from '@/lib/checks/viewport';
import { makeContext } from './helpers';

describe('checkViewport', () => {
  it('passes for responsive viewport meta tag', () => {
    expect(
      checkViewport(
        makeContext({ html: '<html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head></html>' })
      ).status
    ).toBe('pass');
  });

  it('fails when missing and warns without device-width or when zoom is disabled', () => {
    expect(checkViewport(makeContext()).status).toBe('fail');
    expect(
      checkViewport(makeContext({ html: '<html><head><meta name="viewport" content="width=1024"></head></html>' }))
        .status
    ).toBe('warn');
    expect(
      checkViewport(
        makeContext({
          html: '<html><head><meta name="viewport" content="width=device-width, initial-scale=1, user-scalable=no"></head></html>',
        })
      ).status
    ).toBe('warn');
    expect(checkViewport(makeContext({ html: null })).status).toBe('not_checked');
  });

  it('warns (instead of false failing as missing) when a <header> inside <head> pushes viewport into <body>', () => {
    // Matches real HTML found on globalyonogames.com/101z-app/ and /money-rummy/
    // where a stray <header class="ddh"> appears before the viewport meta tag.
    const html = `<!DOCTYPE html>
<html lang="en-US">
<head>
  <meta charset="UTF-8">
  <title>101z App</title>
  <header class="ddh" id="ddh"><div class="ddh__bar"><span>Nav</span></div></header>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
</head>
<body><h1>101z App</h1></body>
</html>`;

    const res = checkViewport(makeContext({ html }));
    expect(res.status).toBe('warn');
    expect(res.evidence).toContain('outside <head>');
    expect(res.evidence).toContain('width=device-width, initial-scale=1.0, viewport-fit=cover');
    expect(res.evidence.toLowerCase()).not.toContain('missing <meta');
  });

  it('still ignores viewport meta tags inside <noscript> or <template>', () => {
    const html =
      '<html><head><noscript><meta name="viewport" content="width=device-width, initial-scale=1"></noscript></head><body></body></html>';
    expect(checkViewport(makeContext({ html })).status).toBe('fail');
  });
});
