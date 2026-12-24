import { describe, expect, it } from 'vitest';
import { createInMemoryHostLimiter } from '@/lib/crawler/hostLimiter';

describe('hostLimiter across concurrent scans and workers (requirement #3)', () => {
  it('enforces shared per-host concurrency, delay, and backoff across two independent workers', async () => {
    let fakeNow = 1000;
    const sleeps: number[] = [];
    const limiter = createInMemoryHostLimiter({
      nowFn: () => fakeNow,
      sleepFn: async (ms) => {
        sleeps.push(ms);
        fakeNow += ms;
      },
    });

    // Worker 1 acquires the single concurrency slot and sets a 300ms min delay.
    const w1First = await limiter.tryAcquire('example.com', {
      maxConcurrency: 1,
      minDelayMs: 300,
    });
    expect(w1First.lease).not.toBeNull();

    // Worker 2 (separate scan) cannot acquire while Worker 1 holds the slot.
    const w2Blocked = await limiter.tryAcquire('example.com', {
      maxConcurrency: 1,
      minDelayMs: 300,
    });
    expect(w2Blocked.lease).toBeNull();

    // Worker 1 releases the slot, but the 300ms host delay still applies to Worker 2.
    await w1First.lease?.release();
    const w2DelayBlocked = await limiter.tryAcquire('example.com', {
      maxConcurrency: 1,
      minDelayMs: 300,
    });
    expect(w2DelayBlocked.lease).toBeNull();
    expect(w2DelayBlocked.waitMs).toBeGreaterThanOrEqual(290);

    // Worker 1 reports a 429/503 Retry-After backoff of 2000ms -> Worker 2 must wait >= 2000ms.
    await limiter.reportBackoff('example.com', 2000);
    const w2Backoff = await limiter.tryAcquire('example.com', {
      maxConcurrency: 1,
      minDelayMs: 300,
    });
    expect(w2Backoff.lease).toBeNull();
    expect(w2Backoff.waitMs).toBeGreaterThanOrEqual(1990);

    // After backoff elapses, Worker 2 acquires cleanly.
    fakeNow += 2000;
    const w2Acquired = await limiter.tryAcquire('example.com', {
      maxConcurrency: 1,
      minDelayMs: 300,
    });
    expect(w2Acquired.lease).not.toBeNull();
    await w2Acquired.lease?.release();
  });

  it('expires stale leases so a crashed worker cannot deadlock a host', async () => {
    let fakeNow = 5000;
    const limiter = createInMemoryHostLimiter({
      nowFn: () => fakeNow,
      sleepFn: async () => undefined,
    });

    const first = await limiter.tryAcquire('stuck.example.com', {
      maxConcurrency: 1,
      minDelayMs: 0,
      leaseTtlMs: 1000,
    });
    expect(first.lease).not.toBeNull();

    // Still locked before lease expiry.
    const blocked = await limiter.tryAcquire('stuck.example.com', {
      maxConcurrency: 1,
      minDelayMs: 0,
    });
    expect(blocked.lease).toBeNull();

    // Lease expires after crash -> another worker can proceed.
    fakeNow += 1500;
    const recovered = await limiter.tryAcquire('stuck.example.com', {
      maxConcurrency: 1,
      minDelayMs: 0,
    });
    expect(recovered.lease).not.toBeNull();
    await recovered.lease?.release();
  });
});
