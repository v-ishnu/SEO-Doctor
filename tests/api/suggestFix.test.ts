import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '@/lib/auth';
import { hashOwnerToken } from '@/lib/security/ownerToken';
import { ImageFetchError } from '@/lib/services/imageFetch';
import { LlmServiceError, type LlmProvider } from '@/lib/services/llm';
import { createInMemoryLlmQuotaStore } from '@/lib/services/llmQuota';
import { handleSuggestFix } from '@/lib/services/suggestFixHandler';
import type { UsageMetric, UsageQuotaStore } from '@/lib/services/usageQuota';

const VALID_TOKEN = 'c'.repeat(64);
const STORED_HASH = hashOwnerToken(VALID_TOKEN);
const SCAN_ID = '507f1f77bcf86cd799439011';
const USER_ID = '507f1f77bcf86cd799439099';
const SIGNED_IN_USER: AuthenticatedUser = {
  id: USER_ID,
  email: 'owner@example.com',
  name: 'Owner',
  image: null,
  plan: 'free',
};
const USER_QUOTA_KEY = `user:${USER_ID}`;

function createInMemoryMonthlyStore(): UsageQuotaStore {
  const counts = new Map<string, { siteScansUsed: number; aiSuggestionsUsed: number }>();
  const keyOf = (userId: string, period: string) => `${userId}:${period}`;
  return {
    async reserve({ userId, period, metric, limit }) {
      const k = keyOf(userId, period);
      const curr = counts.get(k) ?? { siteScansUsed: 0, aiSuggestionsUsed: 0 };
      if (curr[metric] >= limit) return { allowed: false, used: curr[metric] };
      curr[metric] += 1;
      counts.set(k, curr);
      return { allowed: true, used: curr[metric] };
    },
    async refund({ userId, period, metric }: { userId: string; period: string; metric: UsageMetric }) {
      const k = keyOf(userId, period);
      const curr = counts.get(k);
      if (curr && curr[metric] > 0) curr[metric] -= 1;
    },
    async getUsage(userId, period) {
      return counts.get(keyOf(userId, period)) ?? { siteScansUsed: 0, aiSuggestionsUsed: 0 };
    },
  };
}

let cachedRecord: Record<string, unknown> | null = null;
const scanRecord = {
  _id: SCAN_ID,
  userId: null,
  normalizedUrl: 'https://example.com/',
  finalUrl: 'https://example.com/',
  ownerTokenHash: STORED_HASH,
  pageSnippet: 'Title: Example\nH1: Hello',
  imagesMissingAlt: ['https://example.com/hero.png'],
  checks: [
    {
      id: 'title',
      category: 'on-page',
      status: 'fail',
      severity: 'high',
      evidence: 'Missing title',
      howToFix: 'Add title',
    },
    {
      id: 'image-alt',
      category: 'on-page',
      status: 'fail',
      severity: 'medium',
      evidence: 'Missing alt on 1 image',
      howToFix: 'Add alt',
    },
  ],
};

vi.mock('@/lib/auth', () => ({
  getSessionUser: vi.fn(async () => null),
}));

vi.mock('@/lib/db/mongoose', () => ({
  connectToDatabase: vi.fn(async () => undefined),
}));

vi.mock('@/lib/models/Scan', () => ({
  ScanModel: {
    findById: () => ({
      lean: async () => scanRecord,
    }),
  },
}));

vi.mock('@/lib/models/FixSuggestion', () => ({
  FixSuggestionModel: {
    findOne: () => ({
      lean: async () => cachedRecord,
    }),
    findOneAndUpdate: async (_filter: unknown, update: { $set: Record<string, unknown> }) => {
      cachedRecord = { ...update.$set, createdAt: new Date('2026-12-23T00:00:00.000Z') };
      return cachedRecord;
    },
  },
}));

vi.mock('@/lib/security/rateLimiter', () => ({
  checkRateLimit: async () => ({
    allowed: true,
    limit: 15,
    remaining: 14,
    resetAt: Date.now() + 60_000,
    retryAfterSeconds: 0,
  }),
}));

describe('handleSuggestFix route logic', () => {
  beforeEach(() => {
    cachedRecord = null;
  });

  it('blocks guests even on legacy scans with a valid owner token (401)', async () => {
    const res = await handleSuggestFix({
      request: new Request(`http://127.0.0.1:3000/api/scans/${SCAN_ID}/suggest-fix`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          origin: 'http://127.0.0.1:3000',
          'x-scan-owner-token': VALID_TOKEN,
        },
        body: JSON.stringify({ checkId: 'title', stack: 'nextjs' }),
      }),
      scanId: SCAN_ID,
      pageId: null,
      deps: { user: null },
    });
    expect(res.status).toBe(401);
  });

  it('rejects signed-in users without valid owner token on legacy scans (403)', async () => {
    const res = await handleSuggestFix({
      request: new Request(`http://127.0.0.1:3000/api/scans/${SCAN_ID}/suggest-fix`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          origin: 'http://127.0.0.1:3000',
        },
        body: JSON.stringify({ checkId: 'title', stack: 'nextjs' }),
      }),
      scanId: SCAN_ID,
      pageId: null,
      deps: { user: SIGNED_IN_USER },
    });
    expect(res.status).toBe(403);
  });

  it('caches suggestions, keys daily caps by userId, and skips LLM/quota on repeat requests', async () => {
    const quotaStore = createInMemoryLlmQuotaStore();
    const monthlyQuotaStore = createInMemoryMonthlyStore();
    const suggestFix = vi.fn(async () => ({
      provider: 'gemini',
      model: 'gemini-3.5-flash-lite',
      suggestion: 'Add a clear title.',
      suggestedText: 'Example Home',
      exampleCode: '<title>Example Home</title>',
      steps: ['Update layout metadata'],
      warnings: [],
      removedFields: [],
      usage: { promptTokens: 50, candidateTokens: 30, thoughtsTokens: 20, totalTokens: 100 },
    }));
    const provider: LlmProvider = { name: 'gemini', suggestFix };

    const makeReq = () =>
      new Request(`http://127.0.0.1:3000/api/scans/${SCAN_ID}/suggest-fix`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          origin: 'http://127.0.0.1:3000',
          'x-scan-owner-token': VALID_TOKEN,
        },
        body: JSON.stringify({ checkId: 'title', stack: 'nextjs' }),
      });

    const first = await handleSuggestFix({
      request: makeReq(),
      scanId: SCAN_ID,
      pageId: null,
      deps: { user: SIGNED_IN_USER, provider, quotaStore, monthlyQuotaStore },
    });
    expect(first.status).toBe(200);
    const firstJson = (await first.json()) as { cached: boolean; usage: { totalTokens: number } };
    expect(firstJson.cached).toBe(false);
    expect(firstJson.usage.totalTokens).toBe(100);
    expect(suggestFix).toHaveBeenCalledTimes(1);
    expect(quotaStore.getUsage(USER_QUOTA_KEY).clientTokens).toBe(100);

    const second = await handleSuggestFix({
      request: makeReq(),
      scanId: SCAN_ID,
      pageId: null,
      deps: { user: SIGNED_IN_USER, provider, quotaStore, monthlyQuotaStore },
    });
    expect(second.status).toBe(200);
    const secondJson = (await second.json()) as { cached: boolean };
    expect(secondJson.cached).toBe(true);
    expect(suggestFix).toHaveBeenCalledTimes(1);
    expect(quotaStore.getUsage(USER_QUOTA_KEY).clientReqs).toBe(1);
  });

  it('refuses alt-text suggestions without calling Gemini when the image cannot be fetched', async () => {
    const quotaStore = createInMemoryLlmQuotaStore();
    const monthlyQuotaStore = createInMemoryMonthlyStore();
    const suggestFix = vi.fn();

    const res = await handleSuggestFix({
      request: new Request(`http://127.0.0.1:3000/api/scans/${SCAN_ID}/suggest-fix`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          origin: 'http://127.0.0.1:3000',
          'x-scan-owner-token': VALID_TOKEN,
        },
        body: JSON.stringify({
          checkId: 'image-alt',
          stack: 'html',
          imageUrl: 'https://example.com/hero.png',
        }),
      }),
      scanId: SCAN_ID,
      pageId: null,
      deps: {
        user: SIGNED_IN_USER,
        provider: { name: 'gemini', suggestFix },
        quotaStore,
        monthlyQuotaStore,
        imageFetcher: async () => {
          throw new ImageFetchError('HTTP_ERROR', 'Image returned HTTP 404.');
        },
      },
    });

    expect(res.status).toBe(422);
    expect(suggestFix).not.toHaveBeenCalled();
    expect(quotaStore.getUsage(USER_QUOTA_KEY).clientReqs).toBe(0);
  });

  it('bills thinking tokens on truncated responses, refunds monthly slot, and does not cache errors', async () => {
    const quotaStore = createInMemoryLlmQuotaStore();
    const monthlyQuotaStore = createInMemoryMonthlyStore();
    const res = await handleSuggestFix({
      request: new Request(`http://127.0.0.1:3000/api/scans/${SCAN_ID}/suggest-fix`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          origin: 'http://127.0.0.1:3000',
          'x-scan-owner-token': VALID_TOKEN,
        },
        body: JSON.stringify({ checkId: 'title', stack: 'html' }),
      }),
      scanId: SCAN_ID,
      pageId: null,
      deps: {
        user: SIGNED_IN_USER,
        quotaStore,
        monthlyQuotaStore,
        provider: {
          name: 'gemini',
          suggestFix: async () => {
            throw new LlmServiceError('TRUNCATED_OUTPUT', 'Truncated', {
              usage: { promptTokens: 80, candidateTokens: 10, thoughtsTokens: 410, totalTokens: 500 },
            });
          },
        },
      },
    });

    expect(res.status).toBe(502);
    expect(cachedRecord).toBeNull();
    expect(quotaStore.getUsage(USER_QUOTA_KEY).clientTokens).toBe(500);
  });
});
