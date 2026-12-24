import { describe, expect, it } from 'vitest';
import { checkRateLimit, type RateLimitStore } from '@/lib/security/rateLimiter';

describe('rateLimiter', () => {
  it('allows requests up to the limit and blocks excess requests', async () => {
    const counts = new Map<string, number>();
    const store: RateLimitStore = {
      async increment(key) {
        const next = (counts.get(key) ?? 0) + 1;
        counts.set(key, next);
        return { count: next, ttlSeconds: 60 };
      },
    };

    const r1 = await checkRateLimit({
      bucket: 'scan',
      clientKey: 'abc',
      limit: 2,
      windowSeconds: 60,
      store,
    });
    const r2 = await checkRateLimit({
      bucket: 'scan',
      clientKey: 'abc',
      limit: 2,
      windowSeconds: 60,
      store,
    });
    const r3 = await checkRateLimit({
      bucket: 'scan',
      clientKey: 'abc',
      limit: 2,
      windowSeconds: 60,
      store,
    });

    expect(r1.allowed).toBe(true);
    expect(r1.remaining).toBe(1);
    expect(r2.allowed).toBe(true);
    expect(r2.remaining).toBe(0);
    expect(r3.allowed).toBe(false);
    expect(r3.retryAfterSeconds).toBe(60);
  });
});
