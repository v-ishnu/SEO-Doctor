import { describe, expect, it } from 'vitest';
import { createInMemoryLlmQuotaStore } from '@/lib/services/llmQuota';

describe('llmQuota atomic reservation & adjustment', () => {
  it('prevents parallel clicks from exceeding daily request or token caps', async () => {
    const store = createInMemoryLlmQuotaStore();

    // 5 parallel calls against maxClientRequests = 2 -> exactly 2 succeed.
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        store.reserve({
          clientKey: 'client-a',
          reservedTokens: 1000,
          maxClientRequests: 2,
          maxClientTokens: 10_000,
          maxGlobalTokens: 10_000,
          dayKey: '2026-12-23',
        })
      )
    );

    const allowed = results.filter((r) => r.allowed);
    const rejected = results.filter((r) => !r.allowed);
    expect(allowed).toHaveLength(2);
    expect(rejected).toHaveLength(3);
    expect(store.getUsage('client-a', '2026-12-23')).toEqual({
      clientReqs: 2,
      clientTokens: 2000,
      globalTokens: 2000,
    });

    // Adjust first reservation to actual usage including thinking tokens (350).
    if (allowed[0]?.allowed) {
      await allowed[0].adjust(350);
    }
    // Refund second reservation on pre-billing failure (429/not configured).
    if (allowed[1]?.allowed) {
      await allowed[1].refund();
    }

    expect(store.getUsage('client-a', '2026-12-23')).toEqual({
      clientReqs: 1,
      clientTokens: 350,
      globalTokens: 350,
    });
  });

  it('enforces global daily token cap across different clients', async () => {
    const store = createInMemoryLlmQuotaStore();

    const r1 = await store.reserve({
      clientKey: 'client-1',
      reservedTokens: 600,
      maxClientRequests: 10,
      maxClientTokens: 1000,
      maxGlobalTokens: 1000,
      dayKey: '2026-12-23',
    });
    expect(r1.allowed).toBe(true);

    const r2 = await store.reserve({
      clientKey: 'client-2',
      reservedTokens: 600,
      maxClientRequests: 10,
      maxClientTokens: 1000,
      maxGlobalTokens: 1000,
      dayKey: '2026-12-23',
    });
    expect(r2).toEqual({ allowed: false, reason: 'global_daily_tokens' });
  });
});
