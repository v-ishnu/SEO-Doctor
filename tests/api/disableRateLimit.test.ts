import { afterEach, describe, expect, it, vi } from 'vitest';

const checkRateLimitMock = vi.fn(async () => ({
  allowed: false,
  limit: 2,
  remaining: 0,
  resetAt: Date.now() + 60_000,
  retryAfterSeconds: 60,
}));

vi.mock('@/lib/auth', () => ({
  getSessionUser: vi.fn(async () => null),
}));

vi.mock('@/lib/db/mongoose', () => ({
  connectToDatabase: vi.fn(async () => undefined),
}));

vi.mock('@/lib/models/Scan', () => ({
  ScanModel: {
    create: vi.fn(async () => ({
      _id: { toString: () => 'scan-dev-test' },
      mode: 'single',
      status: 'queued',
      normalizedUrl: 'https://example.com/',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      lastScannedAt: new Date('2026-01-01T00:00:00.000Z'),
      jobId: null as string | null,
      save: vi.fn(async () => undefined),
    })),
    updateOne: vi.fn(async () => ({ modifiedCount: 1 })),
  },
}));

vi.mock('@/lib/queue/scanQueue', async () => {
  const actual = await vi.importActual<typeof import('@/lib/queue/scanQueue')>(
    '@/lib/queue/scanQueue'
  );
  return {
    ...actual,
    getQueueForMode: () => ({ add: vi.fn(async () => ({ id: 'job-1' })) }),
  };
});

vi.mock('@/lib/security/clientIp', async () => {
  const actual = await vi.importActual<typeof import('@/lib/security/clientIp')>(
    '@/lib/security/clientIp'
  );
  return {
    ...actual,
    getHashedClientKey: () => 'hashed-client-key',
  };
});

vi.mock('@/lib/security/rateLimiter', () => ({
  checkRateLimit: () => checkRateLimitMock(),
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

describe('POST /api/scans DISABLE_RATE_LIMIT behavior', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalDisable = process.env.DISABLE_RATE_LIMIT;

  afterEach(() => {
    vi.restoreAllMocks();
    checkRateLimitMock.mockClear();
    if (originalNodeEnv === undefined) {
      delete (process.env as Record<string, string | undefined>).NODE_ENV;
    } else {
      Object.assign(process.env, { NODE_ENV: originalNodeEnv });
    }
    if (originalDisable === undefined) {
      delete process.env.DISABLE_RATE_LIMIT;
    } else {
      process.env.DISABLE_RATE_LIMIT = originalDisable;
    }
  });

  it('skips rate limiting in explicit NODE_ENV=development when DISABLE_RATE_LIMIT=true', async () => {
    Object.assign(process.env, { NODE_ENV: 'development', DISABLE_RATE_LIMIT: 'true' });
    const { resetEnvCache, resetRateLimitWarningFlag } = await import('@/lib/env');
    resetEnvCache();
    resetRateLimitWarningFlag();

    const { POST } = await import('@/app/api/scans/route');
    const res = await POST(
      new Request('https://public.example.com/api/scans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Host: 'public.example.com' },
        body: JSON.stringify({ url: 'https://example.com', mode: 'single' }),
      })
    );

    expect(res.status).toBe(202);
    expect(checkRateLimitMock).not.toHaveBeenCalled();
  });

  it('keeps rate limiting ON and logs a warning in production even with localhost Host header', async () => {
    Object.assign(process.env, {
      NODE_ENV: 'production',
      DISABLE_RATE_LIMIT: 'true',
      IP_HASH_SECRET: 'production-secret-at-least-16-chars',
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { resetEnvCache, resetRateLimitWarningFlag } = await import('@/lib/env');
    resetEnvCache();
    resetRateLimitWarningFlag();

    const { POST } = await import('@/app/api/scans/route');
    const res = await POST(
      new Request('http://127.0.0.1:3000/api/scans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Host: 'localhost:3000' },
        body: JSON.stringify({ url: 'https://example.com', mode: 'single' }),
      })
    );

    expect(res.status).toBe(429);
    expect(checkRateLimitMock).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalled();
    expect(warnSpy.mock.calls[0]?.[0]).toMatch(/remains ENABLED/i);
  });
});
