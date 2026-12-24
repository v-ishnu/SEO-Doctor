import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import type { AuthenticatedUser } from '@/lib/auth';
import { runAllSiteChecks } from '@/lib/checks/site';
import { getEnv } from '@/lib/env';
import { getPlanLimits } from '@/lib/plans';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { hashOwnerToken } from '@/lib/security/ownerToken';
import {
  buildQuotaClientKey,
  canViewScan,
  checkOwnerManageAccess,
  checkSignedInPremiumAccess,
  generateShareToken,
  hashShareToken,
  redactShareTokenFromUrl,
} from '@/lib/security/scanAccess';
import {
  reserveMonthlyQuota,
  shouldRefundScanQuota,
  type UsageMetric,
  type UsageQuotaStore,
} from '@/lib/services/usageQuota';
import { assertCliInvocation } from '../../scripts/set-user-plan';

function makeUser(id: string, plan: 'free' | 'pro' | 'agency' = 'free'): AuthenticatedUser {
  return { id, email: `${id}@example.com`, name: id, image: null, plan };
}

function createAtomicMemoryQuotaStore(): UsageQuotaStore {
  const map = new Map<string, { siteScansUsed: number; aiSuggestionsUsed: number }>();
  const key = (userId: string, period: string) => `${userId}:${period}`;
  return {
    async reserve({ userId, period, metric, limit }) {
      const k = key(userId, period);
      const doc = map.get(k) ?? { siteScansUsed: 0, aiSuggestionsUsed: 0 };
      if (doc[metric] >= limit) {
        return { allowed: false, used: doc[metric] };
      }
      doc[metric] += 1;
      map.set(k, doc);
      return { allowed: true, used: doc[metric] };
    },
    async refund({ userId, period, metric }: { userId: string; period: string; metric: UsageMetric }) {
      const k = key(userId, period);
      const doc = map.get(k);
      if (doc && doc[metric] > 0) doc[metric] -= 1;
    },
    async getUsage(userId, period) {
      return map.get(key(userId, period)) ?? { siteScansUsed: 0, aiSuggestionsUsed: 0 };
    },
  };
}

describe('user accounts, ownership, share links, and server-side plan limits', () => {
  const ownerId = new mongoose.Types.ObjectId();
  const otherId = new mongoose.Types.ObjectId();
  const owner = makeUser(ownerId.toString(), 'free');
  const other = makeUser(otherId.toString(), 'free');

  it('loads free, pro, and agency limits from one configurable plan file', () => {
    const env = getEnv({ NODE_ENV: 'test' });
    expect(getPlanLimits('free', env)).toMatchObject({
      maxPagesPerScan: 50,
      siteScansLimit: 3,
      siteScansWindow: 'week',
      aiSuggestionsPerMonth: 5,
    });
    expect(getPlanLimits('pro', env).maxPagesPerScan).toBe(2000);
    expect(getPlanLimits('agency', env).maxPagesPerScan).toBe(10000);

    // Optional CRAWL_MAX_PAGES_LIMIT caps plan limit when > 0.
    const capped = getEnv({ NODE_ENV: 'test', CRAWL_MAX_PAGES_LIMIT: '120' });
    expect(getPlanLimits('pro', capped).maxPagesPerScan).toBe(120);
    expect(getPlanLimits('free', capped).maxPagesPerScan).toBe(50);
  });

  it('enforces ownership, legacy scan access, revocable share links, and guest AI/vitals blocking', () => {
    const rawShare = generateShareToken();
    const ownedScan = {
      userId: ownerId,
      ownerTokenHash: null,
      shareEnabled: true,
      shareTokenHash: hashShareToken(rawShare),
    };

    // Owner can view and manage without any owner token
    expect(
      canViewScan({ scan: ownedScan, user: owner, request: new Request('http://localhost/api/scans/1') })
    ).toMatchObject({ allowed: true, isOwner: true });
    expect(
      checkOwnerManageAccess({
        scan: ownedScan,
        user: owner,
        request: new Request('http://localhost/api/scans/1', { method: 'POST' }),
      }).allowed
    ).toBe(true);
    expect(
      checkSignedInPremiumAccess({
        scan: ownedScan,
        user: owner,
        request: new Request('http://localhost/api/scans/1', { method: 'POST' }),
      }).allowed
    ).toBe(true);

    // Other signed-in user without share link is denied read & write
    expect(
      canViewScan({ scan: ownedScan, user: other, request: new Request('http://localhost/api/scans/1') }).allowed
    ).toBe(false);
    expect(
      checkOwnerManageAccess({
        scan: ownedScan,
        user: other,
        request: new Request('http://localhost/api/scans/1', { method: 'POST' }),
      }).status
    ).toBe(403);

    // Active share link allows read-only view, denies cancel/rescan/vitals/AI
    const shareReq = new Request(`http://localhost/api/scans/1?share=${rawShare}`);
    expect(canViewScan({ scan: ownedScan, user: null, request: shareReq })).toMatchObject({
      allowed: true,
      isOwner: false,
      viaShareLink: true,
    });
    expect(checkOwnerManageAccess({ scan: ownedScan, user: other, request: shareReq }).status).toBe(403);
    expect(checkSignedInPremiumAccess({ scan: ownedScan, user: other, request: shareReq }).status).toBe(403);

    // Revoked share link immediately blocks view
    const revokedScan = { ...ownedScan, shareEnabled: false, shareTokenHash: null };
    expect(canViewScan({ scan: revokedScan, user: null, request: shareReq }).allowed).toBe(false);

    // Legacy scan stays viewable, but guests CANNOT use AI or vitals even with owner token (#1)
    const legacyToken = 'd'.repeat(64);
    const legacyScan = {
      userId: null,
      ownerTokenHash: hashOwnerToken(legacyToken),
      shareEnabled: false,
      shareTokenHash: null,
    };
    expect(
      canViewScan({ scan: legacyScan, user: null, request: new Request('http://localhost/api/scans/legacy') }).allowed
    ).toBe(true);
    expect(
      checkSignedInPremiumAccess({
        scan: legacyScan,
        user: null,
        request: new Request('http://localhost/api/scans/legacy', {
          method: 'POST',
          headers: { 'x-scan-owner-token': legacyToken },
        }),
      }).status
    ).toBe(401);
  });

  it('keys signed-in rate limits & daily AI caps by userId (#2)', () => {
    expect(buildQuotaClientKey(owner, 'hmac-ip-1')).toBe(`user:${owner.id}`);
    expect(buildQuotaClientKey(null, 'hmac-ip-1')).toBe('hmac-ip-1');
  });

  it('checks Origin header on every cookie-authenticated POST/DELETE (#3)', () => {
    const authUrl = 'http://127.0.0.1:3000';
    expect(
      isSameOriginRequest(
        new Request('http://127.0.0.1:3000/api/scans', {
          method: 'POST',
          headers: { origin: 'http://127.0.0.1:3000' },
        }),
        { authUrl }
      ).allowed
    ).toBe(true);

    // Missing Origin blocked
    expect(
      isSameOriginRequest(new Request('http://127.0.0.1:3000/api/scans', { method: 'POST' }), {
        authUrl,
      }).allowed
    ).toBe(false);

    // Cross-origin POST & DELETE blocked
    expect(
      isSameOriginRequest(
        new Request('http://127.0.0.1:3000/api/scans/1/share', {
          method: 'DELETE',
          headers: { origin: 'https://evil.example.com' },
        }),
        { authUrl }
      ).allowed
    ).toBe(false);
  });

  it('enforces monthly free-plan limits atomically under parallel requests (3 site scans, 5 AI)', async () => {
    const store = createAtomicMemoryQuotaStore();

    const scanResults = await Promise.all(
      Array.from({ length: 12 }, () =>
        reserveMonthlyQuota({ userId: owner.id, plan: 'free', metric: 'siteScansUsed', store })
      )
    );
    expect(scanResults.filter((r) => r.allowed)).toHaveLength(3);
    expect(scanResults.filter((r) => !r.allowed)).toHaveLength(9);

    const aiResults = await Promise.all(
      Array.from({ length: 15 }, () =>
        reserveMonthlyQuota({ userId: owner.id, plan: 'free', metric: 'aiSuggestionsUsed', store })
      )
    );
    expect(aiResults.filter((r) => r.allowed)).toHaveLength(5);
    expect(aiResults.filter((r) => !r.allowed)).toHaveLength(10);
  });

  it('refunds failed scans and scans where zero pages could actually be checked (#5)', () => {
    expect(shouldRefundScanQuota({ status: 'failed', pages: [{ status: 'ok' }] })).toBe(true);
    expect(shouldRefundScanQuota({ status: 'completed', pages: [] })).toBe(true);
    expect(
      shouldRefundScanQuota({
        status: 'completed',
        pages: [{ status: 'unverifiable' }, { status: 'unverifiable' }],
      })
    ).toBe(true);
    expect(
      shouldRefundScanQuota({
        status: 'completed',
        pages: [{ status: 'robots_blocked' }],
      })
    ).toBe(true);
    expect(
      shouldRefundScanQuota({
        status: 'completed',
        pages: [{ status: 'unverifiable' }, { status: 'ok' }],
      })
    ).toBe(false);
  });

  it('redacts share tokens from URLs before logging (#6)', () => {
    const redacted = redactShareTokenFromUrl('/api/scans/123?page=1&share=supersecrettokenvalue&foo=bar');
    expect(redacted).not.toContain('supersecrettokenvalue');
    expect(redacted).toContain('share=%5BREDACTED%5D');
  });

  it('blocks programmatic import execution of set-user-plan script (#7)', () => {
    expect(() =>
      assertCliInvocation('/some/other/server.ts', 'file:///project/scripts/set-user-plan.ts')
    ).toThrow(/command line/i);
    expect(() =>
      assertCliInvocation(undefined, 'file:///project/scripts/set-user-plan.ts')
    ).toThrow(/command line/i);
  });

  it('marks plan-limited scans partial and reports exact pagesLeftOut', () => {
    const { crawlSummary } = runAllSiteChecks({
      pages: Array.from({ length: 50 }, (_, i) => ({
        url: `https://example.com/p-${i}`,
        normalizedUrl: `https://example.com/p-${i}`,
        finalUrl: `https://example.com/p-${i}`,
        depth: 1,
        discoveredFrom: ['sitemap'],
        inboundLinks: [],
        status: 'ok',
        httpStatus: 200,
        redirectChain: [],
        inSitemap: true,
        jsRenderSkipped: false,
        title: `Title ${i}`,
        metaDescription: `Desc ${i}`,
        canonicalUrl: `https://example.com/p-${i}`,
        canonicalizedElsewhere: false,
        isNoindex: false,
        renderMode: 'static',
        responseTimeMs: 10,
        htmlSizeBytes: 500,
        error: null,
      })),
      pagesDiscovered: 101,
      sitemapUrlsFound: 101,
      sitemapUrlsChecked: 50,
      limitsHit: ['max_pages'],
    });
    expect(crawlSummary.isPartial).toBe(true);
    expect(crawlSummary.pagesLeftOut).toBe(51);
    expect(crawlSummary.partialReasons).toContain('max_pages');
  });
});
