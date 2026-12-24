import crypto from 'node:crypto';
import IORedis from 'ioredis';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createRedisHostLimiter, type HostLimiter } from '@/lib/crawler/hostLimiter';
import { crawlSite } from '@/lib/crawler/siteCrawler';
import type { SafeFetchResult } from '@/lib/security/safeFetch';

const REDIS_URL = process.env.REDIS_URL ?? 'redis://127.0.0.1:6379';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('createRedisHostLimiter (integration against real Redis)', () => {
  let redisA: IORedis;
  let redisB: IORedis;
  let limiterA: HostLimiter;
  let limiterB: HostLimiter;
  const createdHosts: string[] = [];

  function uniqueHost(label: string): string {
    const host = `test-${label}-${crypto.randomUUID()}.example.com`;
    createdHosts.push(host);
    return host;
  }

  beforeAll(async () => {
    redisA = new IORedis(REDIS_URL, { maxRetriesPerRequest: null, enableReadyCheck: false });
    redisB = new IORedis(REDIS_URL, { maxRetriesPerRequest: null, enableReadyCheck: false });

    const [pingA, pingB] = await Promise.all([redisA.ping(), redisB.ping()]);
    expect(pingA).toBe('PONG');
    expect(pingB).toBe('PONG');

    limiterA = createRedisHostLimiter(redisA);
    limiterB = createRedisHostLimiter(redisB);
  });

  afterEach(async () => {
    const keys: string[] = [];
    for (const host of createdHosts.splice(0)) {
      keys.push(`seodoctor:host:${host}:inflight`, `seodoctor:host:${host}:next`);
    }
    if (keys.length > 0) {
      await redisA.del(...keys);
    }
  });

  afterAll(async () => {
    await Promise.all([redisA.quit(), redisB.quit()]);
  });

  it('enforces shared concurrency across two separate limiter instances', async () => {
    const host = uniqueHost('concurrency');

    const a1 = await limiterA.tryAcquire(host, { maxConcurrency: 2, minDelayMs: 0 });
    const b1 = await limiterB.tryAcquire(host, { maxConcurrency: 2, minDelayMs: 0 });
    expect(a1.lease).not.toBeNull();
    expect(b1.lease).not.toBeNull();

    // Both instances must observe the host at maxConcurrency (2).
    const aBlocked = await limiterA.tryAcquire(host, { maxConcurrency: 2, minDelayMs: 0 });
    const bBlocked = await limiterB.tryAcquire(host, { maxConcurrency: 2, minDelayMs: 0 });
    expect(aBlocked.lease).toBeNull();
    expect(bBlocked.lease).toBeNull();

    // Releasing one slot on limiterA opens a slot for limiterB.
    await a1.lease?.release();
    const b2 = await limiterB.tryAcquire(host, { maxConcurrency: 2, minDelayMs: 0 });
    expect(b2.lease).not.toBeNull();

    // Double-releasing a1 must NOT release b1 or b2.
    await a1.lease?.release();
    const stillFull = await limiterA.tryAcquire(host, { maxConcurrency: 2, minDelayMs: 0 });
    expect(stillFull.lease).toBeNull();

    await b1.lease?.release();
    await b2.lease?.release();

    // Stress check: 10 parallel acquires split across limiterA and limiterB never exceed 2 inflight.
    let inflight = 0;
    let maxObserved = 0;
    await Promise.all(
      Array.from({ length: 10 }, async (_item, idx) => {
        const limiter = idx % 2 === 0 ? limiterA : limiterB;
        const lease = await limiter.acquire(host, { maxConcurrency: 2, minDelayMs: 0 });
        expect(lease).not.toBeNull();
        inflight += 1;
        maxObserved = Math.max(maxObserved, inflight);
        await sleep(30);
        inflight -= 1;
        await lease?.release();
      })
    );

    expect(maxObserved).toBeLessThanOrEqual(2);
    expect(inflight).toBe(0);
  });

  it('enforces shared per-host delay across two limiter instances', async () => {
    const host = uniqueHost('delay');

    const start = Date.now();
    const leaseA = await limiterA.tryAcquire(host, { maxConcurrency: 5, minDelayMs: 300 });
    expect(leaseA.lease).not.toBeNull();
    await leaseA.lease?.release();

    // limiterB must immediately see the remaining delay even though concurrency allows 5.
    const blockedB = await limiterB.tryAcquire(host, { maxConcurrency: 5, minDelayMs: 300 });
    expect(blockedB.lease).toBeNull();
    expect(blockedB.waitMs).toBeGreaterThan(0);

    // Waiting via acquire() on limiterB must respect limiterA's delay window.
    const leaseB = await limiterB.acquire(host, {
      maxConcurrency: 5,
      minDelayMs: 300,
      deadlineMs: Date.now() + 2000,
    });
    const elapsed = Date.now() - start;

    expect(leaseB).not.toBeNull();
    expect(elapsed).toBeGreaterThanOrEqual(260);
    await leaseB?.release();
  });

  it('shares 429 backoff across two limiter instances and does not shorten longer backoff', async () => {
    const host = uniqueHost('backoff');

    // Part 1: shorter backoff must NOT overwrite a longer active backoff in Redis.
    await limiterA.reportBackoff(host, 800);
    await limiterA.reportBackoff(host, 50);

    const blockedByLong = await limiterB.tryAcquire(host, { maxConcurrency: 2, minDelayMs: 0 });
    expect(blockedByLong.lease).toBeNull();
    expect(blockedByLong.waitMs).toBeGreaterThanOrEqual(600);

    const afterLong = await limiterB.acquire(host, {
      maxConcurrency: 2,
      minDelayMs: 0,
      deadlineMs: Date.now() + 2500,
    });
    expect(afterLong).not.toBeNull();
    await afterLong?.release();

    // Part 2: end-to-end crawlSite hitting HTTP 429 (Retry-After: 1) on limiterA
    // blocks limiterB immediately through shared Redis state.
    const crawlHost = uniqueHost('backoff-crawl');
    let hits = 0;
    let observedByB: { lease: unknown; waitMs: number } | null = null;
    const startedAt = Date.now();

    await crawlSite({
      seedUrl: `https://${crawlHost}/`,
      robots: null,
      sitemapUrls: [],
      hostLimiter: limiterA,
      limits: {
        maxPages: 1,
        maxDepth: 0,
        maxDurationMs: 5000,
        concurrency: 1,
        hostDelayMs: 0,
        maxRetries: 1,
        maxPlaywrightPages: 0,
        playwrightEnabled: false,
        fetchTimeoutMs: 2000,
        fetchMaxBytes: 1024 * 1024,
        maxRedirects: 2,
        playwrightTimeoutMs: 2000,
        userAgent: 'SEODoctorBot/1.0',
      },
      fetchFn: async (url): Promise<SafeFetchResult> => {
        hits += 1;
        if (hits === 1) {
          return {
            url,
            status: 429,
            headers: { 'content-type': 'text/plain', 'retry-after': '1' },
            body: Buffer.from('Too Many Requests'),
            text: 'Too Many Requests',
            redirectChain: [],
            responseTimeMs: 5,
            pinnedIp: '93.184.216.34',
          };
        }
        return {
          url,
          status: 200,
          headers: { 'content-type': 'text/html' },
          body: Buffer.from('<html><head><title>OK</title></head><body>OK</body></html>'),
          text: '<html><head><title>OK</title></head><body>OK</body></html>',
          redirectChain: [],
          responseTimeMs: 5,
          pinnedIp: '93.184.216.34',
        };
      },
      sleepFn: async () => {
        // At the moment crawlSite calls sleepFn after 429, reportBackoff has already updated Redis.
        observedByB = await limiterB.tryAcquire(crawlHost, { maxConcurrency: 2, minDelayMs: 0 });
      },
    });

    const elapsed = Date.now() - startedAt;
    expect(hits).toBe(2);
    expect(observedByB).not.toBeNull();
    expect(observedByB!.lease).toBeNull();
    expect(observedByB!.waitMs).toBeGreaterThanOrEqual(700);
    // Even though crawlSite's sleepFn was a no-op, Redis enforced the 1s wait on limiterA's retry.
    expect(elapsed).toBeGreaterThanOrEqual(900);
  });

  it('expires stale leases and protects a new holder from a stale release or shorter key TTL', async () => {
    const host = uniqueHost('lease-expiry');

    // Simulate a crashed worker holding a 250ms lease that never releases.
    const crashed = await limiterA.tryAcquire(host, {
      maxConcurrency: 1,
      minDelayMs: 0,
      leaseTtlMs: 250,
    });
    expect(crashed.lease).not.toBeNull();

    // Immediately blocked for limiterB.
    const blocked = await limiterB.tryAcquire(host, {
      maxConcurrency: 1,
      minDelayMs: 0,
      leaseTtlMs: 250,
    });
    expect(blocked.lease).toBeNull();

    // Wait past lease expiry -> limiterB prunes the expired lease and takes over.
    await sleep(350);
    const recovered = await limiterB.tryAcquire(host, {
      maxConcurrency: 1,
      minDelayMs: 0,
      leaseTtlMs: 30_000,
    });
    expect(recovered.lease).not.toBeNull();

    // Crashed worker wakes up and calls release() -> must NOT release limiterB's lease.
    await crashed.lease?.release();
    const stillHeld = await limiterA.tryAcquire(host, {
      maxConcurrency: 1,
      minDelayMs: 0,
      leaseTtlMs: 250,
    });
    expect(stillHeld.lease).toBeNull();

    // Cleanly verify a shorter lease TTL does NOT shorten the Redis key TTL of recovered's 30s lease.
    const multiHost = uniqueHost('ttl-safety');
    const longLease = await limiterA.tryAcquire(multiHost, {
      maxConcurrency: 2,
      minDelayMs: 0,
      leaseTtlMs: 30_000,
    });
    const shortLease = await limiterB.tryAcquire(multiHost, {
      maxConcurrency: 2,
      minDelayMs: 0,
      leaseTtlMs: 200,
    });
    expect(longLease.lease).not.toBeNull();
    expect(shortLease.lease).not.toBeNull();

    const pttl = await redisA.pttl(`seodoctor:host:${multiHost}:inflight`);
    expect(pttl).toBeGreaterThan(20_000);

    await longLease.lease?.release();
    await shortLease.lease?.release();
    await recovered.lease?.release();
  });
});
