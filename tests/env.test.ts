import { describe, expect, it, vi } from 'vitest';
import {
  getEnv,
  getIpHashSecret,
  getTrustedProxyList,
  isRateLimitDisabled,
} from '@/lib/env';

describe('env configuration', () => {
  it('parses defaults and trusted proxy list', () => {
    const env = getEnv({ NODE_ENV: 'test' });
    expect(env.DISABLE_RATE_LIMIT).toBe(false);
    expect(env.RATE_LIMIT_MAX_SCANS).toBe(10);
    expect(env.MAX_REDIRECTS).toBe(5);
    expect(env.PLAYWRIGHT_ENABLED).toBe(true);
    expect(env.LLM_PROVIDER).toBe('mock');
    expect(getTrustedProxyList('10.0.0.1, 172.16.0.0/12 ,')).toEqual(['10.0.0.1', '172.16.0.0/12']);
  });

  it('requires a strong IP_HASH_SECRET in production', () => {
    const prodEnv = getEnv({ NODE_ENV: 'production' });
    expect(() => getIpHashSecret(prodEnv)).toThrow(/IP_HASH_SECRET/);

    const strongProdEnv = getEnv({
      NODE_ENV: 'production',
      IP_HASH_SECRET: 'a-very-long-random-production-secret-1234',
    });
    expect(getIpHashSecret(strongProdEnv)).toBe('a-very-long-random-production-secret-1234');
  });

  it('disables rate limiting only when NODE_ENV is explicitly "development" and logs startup warning', () => {
    const warn = vi.fn();

    expect(
      isRateLimitDisabled(
        { NODE_ENV: 'development', DISABLE_RATE_LIMIT: 'true' },
        { warn, alwaysLog: true }
      )
    ).toBe(true);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toMatch(/DISABLED/i);

    warn.mockClear();
    expect(
      isRateLimitDisabled(
        { NODE_ENV: 'development', DISABLE_RATE_LIMIT: 'false' },
        { warn, alwaysLog: true }
      )
    ).toBe(false);
    expect(warn).not.toHaveBeenCalled();
  });

  it('keeps rate limiting ON and logs a warning in production, test, or when NODE_ENV is unset', () => {
    for (const nodeEnv of ['production', 'test', undefined] as const) {
      const warn = vi.fn();
      const rawEnv: Record<string, string | undefined> = { DISABLE_RATE_LIMIT: 'true' };
      if (nodeEnv !== undefined) {
        rawEnv.NODE_ENV = nodeEnv;
      }

      expect(isRateLimitDisabled(rawEnv, { warn, alwaysLog: true })).toBe(false);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0]?.[0]).toMatch(/ignored/i);
      expect(warn.mock.calls[0]?.[0]).toMatch(/remains ENABLED/i);
    }
  });
});
