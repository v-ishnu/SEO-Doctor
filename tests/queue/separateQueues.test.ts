import { describe, expect, it, vi } from 'vitest';
import {
  getQueueNameForMode,
  SCAN_QUEUE_NAME,
  SITE_SCAN_QUEUE_NAME,
} from '@/lib/queue/scanQueue';

const addSingleMock = vi.fn(async () => ({ id: 'single-job-1' }));
const addSiteMock = vi.fn(async () => ({ id: 'site-job-1' }));
const createScanMock = vi.fn(async (data: { mode: string }) => ({
  _id: { toString: () => `scan-${data.mode}` },
  mode: data.mode,
  status: 'queued',
  normalizedUrl: 'https://example.com/',
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  jobId: null as string | null,
  save: vi.fn(async () => undefined),
}));

const rateLimitCalls: Array<{ bucket: string; limit: number }> = [];

vi.mock('@/lib/auth', () => ({
  getSessionUser: vi.fn(async () => ({
    id: '507f1f77bcf86cd799439099',
    email: 'tester@example.com',
    name: 'Tester',
    image: null,
    plan: 'free',
  })),
}));

vi.mock('@/lib/services/quotaAllocations', () => ({
  resolveUserQuotaContext: vi.fn(async () => ({
    plan: 'free',
    planLabel: 'Free',
    scanPeriod: '2026-W52',
    scanResetAt: '2026-12-28T00:00:00.000Z',
    aiPeriod: '2026-12',
    aiResetAt: '2027-01-01T00:00:00.000Z',
    siteScansLimit: 3,
    aiSuggestionsLimit: 5,
    maxPagesPerScan: 50,
    siteScansWindow: 'week',
    cycleIndex: null,
    cycleStart: null,
    cycleEnd: null,
    totalAllocatedMonths: 0,
    totalSiteScansEntitled: 3,
    totalAiSuggestionsEntitled: 5,
    upcomingCyclesCount: 0,
    cycles: [],
  })),
}));

vi.mock('@/lib/services/usageQuota', () => ({
  reserveMonthlyQuota: vi.fn(async () => ({
    allowed: true,
    used: 1,
    limit: 3,
    remaining: 2,
    period: '2026-12',
    resetAt: '2027-01-01T00:00:00.000Z',
  })),
  mongoUsageQuotaStore: {
    refund: vi.fn(async () => undefined),
  },
}));

vi.mock('@/lib/db/mongoose', () => ({
  connectToDatabase: vi.fn(async () => undefined),
}));

vi.mock('@/lib/models/Scan', () => ({
  ScanModel: {
    create: (data: { mode: string }) => createScanMock(data),
    updateOne: vi.fn(async () => ({ modifiedCount: 1 })),
    findById: () => ({ lean: async () => null }),
  },
}));

vi.mock('@/lib/models/ScanExecution', () => ({
  ScanExecutionModel: {
    findOne: () => ({ lean: async () => null }),
  },
}));

vi.mock('@/lib/services/scanIdentity', () => ({
  generateExecutionId: () => 'exec_test_123456',
  upsertOwnedScanRecord: vi.fn(async (params: { mode: string; normalizedUrl: string }) => {
    if (params.mode === 'site') {
      await createScanMock(params);
    } else {
      await createScanMock(params);
    }
    return {
      scan: {
        _id: { toString: () => `scan-${params.mode}` },
        mode: params.mode,
        crawlStrategy: 'sitemap',
        pageLimit: null,
        planAtScan: 'free',
        status: 'queued',
        normalizedUrl: params.normalizedUrl,
        executionCount: 1,
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        lastScannedAt: new Date('2026-01-01T00:00:00.000Z'),
      },
      execution: null,
      isRescan: false,
      duplicateRetry: false,
    };
  }),
}));

vi.mock('@/lib/queue/scanQueue', async () => {
  const actual = await vi.importActual<typeof import('@/lib/queue/scanQueue')>(
    '@/lib/queue/scanQueue'
  );
  return {
    ...actual,
    getQueueForMode: (mode: 'single' | 'site') =>
      mode === 'site' ? { add: addSiteMock } : { add: addSingleMock },
  };
});

vi.mock('@/lib/security/clientIp', async () => {
  const actual = await vi.importActual<typeof import('@/lib/security/clientIp')>(
    '@/lib/security/clientIp'
  );
  return {
    ...actual,
    getHashedClientKey: () => 'hashed-test-client',
  };
});

vi.mock('@/lib/security/rateLimiter', () => ({
  checkRateLimit: async (params: { bucket: string; limit: number }) => {
    rateLimitCalls.push({ bucket: params.bucket, limit: params.limit });
    return {
      allowed: true,
      limit: params.limit,
      remaining: params.limit - 1,
      resetAt: Date.now() + 60_000,
      retryAfterSeconds: 0,
    };
  },
}));

vi.mock('@/lib/security/urlValidator', async () => {
  const actual = await vi.importActual<typeof import('@/lib/security/urlValidator')>(
    '@/lib/security/urlValidator'
  );
  return {
    ...actual,
    resolveAndValidateHost: async () => ({
      pinned: { address: '93.184.216.34', family: 4 as const },
      allAddresses: [{ address: '93.184.216.34', family: 4 as const }],
    }),
  };
});

describe('separate queues & stricter site-crawl rate limits (requirement #4)', () => {
  it('routes single-page and site crawls to distinct queues and distinct rate limit buckets', async () => {
    expect(SCAN_QUEUE_NAME).not.toBe(SITE_SCAN_QUEUE_NAME);
    expect(getQueueNameForMode('single')).toBe(SCAN_QUEUE_NAME);
    expect(getQueueNameForMode('site')).toBe(SITE_SCAN_QUEUE_NAME);

    const { POST } = await import('@/app/api/scans/route');

    const singleRes = await POST(
      new Request('http://127.0.0.1:3000/api/scans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', origin: 'http://127.0.0.1:3000' },
        body: JSON.stringify({ url: 'https://example.com', mode: 'single' }),
      })
    );
    expect(singleRes.status).toBe(202);
    expect(addSingleMock).toHaveBeenCalledTimes(1);
    expect(addSiteMock).toHaveBeenCalledTimes(0);

    const siteRes = await POST(
      new Request('http://127.0.0.1:3000/api/scans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', origin: 'http://127.0.0.1:3000' },
        body: JSON.stringify({ url: 'https://example.com', mode: 'site' }),
      })
    );
    expect(siteRes.status).toBe(202);
    expect(addSiteMock).toHaveBeenCalledTimes(1);

    const singleRl = rateLimitCalls.find((c) => c.bucket === 'create-scan');
    const siteRl = rateLimitCalls.find((c) => c.bucket === 'create-site-scan');
    expect(singleRl).toBeDefined();
    expect(siteRl).toBeDefined();
    expect(siteRl!.limit).toBeLessThan(singleRl!.limit);
  });
});
