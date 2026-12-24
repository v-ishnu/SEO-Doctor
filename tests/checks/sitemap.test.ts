import { describe, expect, it } from 'vitest';
import { checkSitemap } from '@/lib/checks/sitemap';
import { makeContext } from './helpers';

describe('checkSitemap', () => {
  it('passes for valid XML sitemap, warns when missing, fails for invalid XML, not_checked when unchecked', () => {
    expect(
      checkSitemap(
        makeContext({
          sitemap: {
            checked: true,
            found: true,
            url: 'https://example.com/sitemap.xml',
            source: 'robots_txt',
            status: 200,
            urlCount: 12,
            isIndex: false,
            validXml: true,
            error: null,
          },
        })
      ).status
    ).toBe('pass');

    expect(
      checkSitemap(
        makeContext({
          sitemap: {
            checked: true,
            found: false,
            url: 'https://example.com/sitemap.xml',
            source: 'none',
            status: 404,
            urlCount: null,
            isIndex: false,
            validXml: false,
            error: null,
          },
        })
      ).status
    ).toBe('warn');

    expect(
      checkSitemap(
        makeContext({
          sitemap: {
            checked: true,
            found: true,
            url: 'https://example.com/sitemap.xml',
            source: 'default_path',
            status: 200,
            urlCount: 0,
            isIndex: false,
            validXml: false,
            error: null,
          },
        })
      ).status
    ).toBe('fail');

    expect(checkSitemap(makeContext({ sitemap: null })).status).toBe('not_checked');
  });
});
