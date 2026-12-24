import { describe, expect, it } from 'vitest';
import { checkImageAlt } from '@/lib/checks/imageAlt';
import { makeContext } from './helpers';

describe('checkImageAlt', () => {
  it('passes with no images, descriptive alt text, or decorative role', () => {
    expect(checkImageAlt(makeContext({ html: '<html><body><p>Text</p></body></html>' })).status).toBe('pass');
    expect(
      checkImageAlt(
        makeContext({
          html: '<html><body><img src="a.png" alt="Chart"><img src="d.png" alt="" role="presentation"></body></html>',
        })
      ).status
    ).toBe('pass');
  });

  it('warns or fails when alt text is missing', () => {
    expect(
      checkImageAlt(
        makeContext({
          html: '<html><body><img src="a.png" alt="Ok"><img src="b.png" alt="Ok"><img src="c.png"></body></html>',
        })
      ).status
    ).toBe('warn');
    expect(
      checkImageAlt(makeContext({ html: '<html><body><img src="a.png"><img src="b.png"></body></html>' })).status
    ).toBe('fail');
    expect(checkImageAlt(makeContext({ html: null })).status).toBe('not_checked');
  });
});
