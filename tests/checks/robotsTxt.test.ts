import { describe, expect, it } from 'vitest';
import { checkRobotsTxt } from '@/lib/checks/robotsTxt';
import { makeContext } from './helpers';

describe('checkRobotsTxt', () => {
  it('passes when found and allowed, warns when missing, fails when disallowed', () => {
    expect(
      checkRobotsTxt(
        makeContext({
          robots: {
            checked: true,
            url: 'https://example.com/robots.txt',
            found: true,
            status: 200,
            allowedForTarget: true,
            crawlDelayMs: null,
            sitemapUrls: ['https://example.com/sitemap.xml'],
            rawText: 'User-agent: *\nAllow: /',
            error: null,
            isAllowed: () => true,
          },
        })
      ).status
    ).toBe('pass');

    expect(
      checkRobotsTxt(
        makeContext({
          robots: {
            checked: true,
            url: 'https://example.com/robots.txt',
            found: false,
            status: 404,
            allowedForTarget: true,
            crawlDelayMs: null,
            sitemapUrls: [],
            rawText: null,
            error: null,
            isAllowed: () => true,
          },
        })
      ).status
    ).toBe('warn');

    expect(
      checkRobotsTxt(
        makeContext({
          robots: {
            checked: true,
            url: 'https://example.com/robots.txt',
            found: true,
            status: 200,
            allowedForTarget: false,
            crawlDelayMs: null,
            sitemapUrls: [],
            rawText: 'User-agent: *\nDisallow: /',
            error: null,
            isAllowed: () => false,
          },
        })
      ).status
    ).toBe('fail');

    expect(checkRobotsTxt(makeContext({ robots: null })).status).toBe('not_checked');
  });
});
