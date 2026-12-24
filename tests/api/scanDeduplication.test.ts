import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MonthlyQuotaCycleModel } from '@/lib/models/MonthlyQuotaCycle';
import { ScanModel } from '@/lib/models/Scan';
import { ScanExecutionModel } from '@/lib/models/ScanExecution';
import { UserModel } from '@/lib/models/User';
import { deleteOwnedScan } from '@/lib/services/scanDeletion';
import {
  computeCanonicalUrlIdentity,
  generateExecutionId,
  upsertOwnedScanRecord,
} from '@/lib/services/scanIdentity';
import { reservePlanQuota } from '@/lib/services/usageQuota';

describe('Canonical URL Identity Normalization', () => {
  it('treats host casing, default ports, fragments, trailing slashes, and tracking params as the same identity', () => {
    const base = computeCanonicalUrlIdentity('https://example.com/about');
    expect(computeCanonicalUrlIdentity('HTTPS://EXAMPLE.COM:443/about/#team')).toEqual(base);
    expect(computeCanonicalUrlIdentity('https://example.com/about?utm_source=x&fbclid=y')).toEqual(base);
  });

  it('preserves meaningful query parameters and ref as distinct identities', () => {
    const p1 = computeCanonicalUrlIdentity('https://example.com/products?page=1');
    const p2 = computeCanonicalUrlIdentity('https://example.com/products?page=2');
    const r1 = computeCanonicalUrlIdentity('https://example.com/products?ref=partner');
    expect(p1.normalizedUrlHash).not.toBe(p2.normalizedUrlHash);
    expect(p1.normalizedUrlHash).not.toBe(r1.normalizedUrlHash);
  });
});

const mongoUri = process.env.MONGODB_URI;
const describeWithMongo = mongoUri ? describe : describe.skip;

describeWithMongo('Live MongoDB scan deduplication, quota consumption, retries & concurrency', () => {
  let userA: mongoose.Types.ObjectId;
  let userB: mongoose.Types.ObjectId;
  const userIds: mongoose.Types.ObjectId[] = [];

  beforeAll(async () => {
    await mongoose.connect(mongoUri!);
    await Promise.all([ScanModel.init(), ScanExecutionModel.init()]);
    const a = await UserModel.create({
      name: 'Dedup User A',
      email: `dedup-a-${Date.now()}@example.invalid`,
      plan: 'pro',
    });
    const b = await UserModel.create({
      name: 'Dedup User B',
      email: `dedup-b-${Date.now()}@example.invalid`,
      plan: 'pro',
    });
    userA = a._id;
    userB = b._id;
    userIds.push(userA, userB);
  });

  afterAll(async () => {
    await ScanModel.deleteMany({ userId: { $in: userIds } });
    await ScanExecutionModel.deleteMany({ userId: { $in: userIds } });
    await MonthlyQuotaCycleModel.deleteMany({ userId: { $in: userIds } });
    await UserModel.deleteMany({ _id: { $in: userIds } });
    await mongoose.disconnect();
  });

  it('keeps 1 visible Scan across 10 scans of same URL while consuming 10 quota units, isolates users, handles retries & concurrency, and preserves ledger on delete', async () => {
    const cycleId = `CYC:SUB-DEDUP-${Date.now()}:site_scans:2026-12-25`;
    await MonthlyQuotaCycleModel.create({
      cycleId,
      userId: userA,
      subscriptionId: `SUB-DEDUP-${Date.now()}`,
      planId: 'pro',
      quotaType: 'site_scans',
      billingPeriodStart: new Date('2026-12-25T00:00:00.000Z'),
      billingPeriodEnd: new Date('2027-01-25T00:00:00.000Z'),
      allocatedQuota: 30,
      bonusQuota: 0,
      consumedQuota: 0,
      remainingQuota: 30,
      status: 'ACTIVE',
    });

    const quotaCtx = {
      plan: 'pro' as const,
      planLabel: 'Pro',
      scanPeriod: cycleId,
      scanResetAt: '2027-01-25T00:00:00.000Z',
      aiPeriod: cycleId,
      aiResetAt: '2027-01-25T00:00:00.000Z',
      siteScansLimit: 30,
      aiSuggestionsLimit: 100,
      maxPagesPerScan: 2000,
      siteScansWindow: 'month' as const,
      cycleIndex: 1,
      cycleStart: '2026-12-25T00:00:00.000Z',
      cycleEnd: '2027-01-25T00:00:00.000Z',
      totalAllocatedMonths: 1,
      totalSiteScansEntitled: 30,
      totalAiSuggestionsEntitled: 100,
      upcomingCyclesCount: 0,
      cycles: [],
    };

    const url = 'https://repeat.example.com/';
    let firstScanId = '';
    let firstCreatedAt = '';
    const retryExecId = generateExecutionId();

    // Run 10 deliberate scans (with variants like #frag / trailing slash / uppercase host)
    const variants = [
      'https://repeat.example.com/',
      'https://REPEAT.example.com',
      'https://repeat.example.com/#top',
      'https://repeat.example.com:443/?utm_source=test',
      'https://repeat.example.com/',
      'https://repeat.example.com/',
      'https://repeat.example.com/',
      'https://repeat.example.com/',
      'https://repeat.example.com/',
      'https://repeat.example.com/',
    ];

    for (let i = 0; i < variants.length; i++) {
      const q = await reservePlanQuota({
        userId: userA.toString(),
        plan: 'pro',
        metric: 'siteScansUsed',
        quotaContext: quotaCtx,
      });
      expect(q.allowed).toBe(true);

      const execId = i === 0 ? retryExecId : generateExecutionId();
      const res = await upsertOwnedScanRecord({
        userId: userA.toString(),
        executionId: execId,
        inputUrl: variants[i]!,
        inputUrls: [],
        normalizedUrl: variants[i]!,
        mode: 'site',
        crawlStrategy: 'sitemap',
        pageLimit: 50,
        planAtScan: 'pro',
        quotaPeriod: cycleId,
        quotaCharged: true,
        crawlProgress: null,
        clientKey: `user:${userA.toString()}`,
        now: new Date(Date.now() + i * 1000),
      });

      expect(res.duplicateRetry).toBe(false);
      if (i === 0) {
        firstScanId = res.scan._id.toString();
        firstCreatedAt = res.scan.createdAt.toISOString();
        expect(res.isRescan).toBe(false);
      } else {
        expect(res.scan._id.toString()).toBe(firstScanId);
        expect(res.scan.createdAt.toISOString()).toBe(firstCreatedAt);
        expect(res.isRescan).toBe(true);
      }
    }

    // Strictly 1 visible scan record, executionCount = 10, 10 execution rows, 10 quota consumed!
    expect(await ScanModel.countDocuments({ userId: userA })).toBe(1);
    const saved = await ScanModel.findById(firstScanId).lean();
    expect(saved?.executionCount).toBe(10);
    expect(await ScanExecutionModel.countDocuments({ userId: userA })).toBe(10);
    const cycleAfter10 = await MonthlyQuotaCycleModel.findOne({ cycleId }).lean();
    expect(cycleAfter10?.consumedQuota).toBe(10);
    expect(cycleAfter10?.remainingQuota).toBe(20);

    // Network retry with same executionId must NOT increment executionCount or create duplicate execution
    const retry = await upsertOwnedScanRecord({
      userId: userA.toString(),
      executionId: retryExecId,
      inputUrl: url,
      inputUrls: [],
      normalizedUrl: url,
      mode: 'site',
      crawlStrategy: 'sitemap',
      pageLimit: 50,
      planAtScan: 'pro',
      quotaPeriod: cycleId,
      quotaCharged: true,
      crawlProgress: null,
      clientKey: `user:${userA.toString()}`,
    });
    expect(retry.duplicateRetry).toBe(true);
    expect(await ScanExecutionModel.countDocuments({ userId: userA })).toBe(10);

    // Same URL by User B creates a SEPARATE record
    const bRes = await upsertOwnedScanRecord({
      userId: userB.toString(),
      executionId: generateExecutionId(),
      inputUrl: url,
      inputUrls: [],
      normalizedUrl: url,
      mode: 'site',
      crawlStrategy: 'sitemap',
      pageLimit: 50,
      planAtScan: 'pro',
      quotaPeriod: null,
      quotaCharged: false,
      crawlProgress: null,
      clientKey: `user:${userB.toString()}`,
    });
    expect(bRes.scan._id.toString()).not.toBe(firstScanId);
    expect(await ScanModel.countDocuments({ userId: userB })).toBe(1);

    // Concurrent burst of 5 scans of a NEW URL -> strictly 1 Scan record, 5 executions!
    const burstUrl = 'https://concurrent.example.com/page';
    const burst = await Promise.all(
      Array.from({ length: 5 }, () =>
        upsertOwnedScanRecord({
          userId: userA.toString(),
          executionId: generateExecutionId(),
          inputUrl: burstUrl,
          inputUrls: [],
          normalizedUrl: burstUrl,
          mode: 'site',
          crawlStrategy: 'sitemap',
          pageLimit: 50,
          planAtScan: 'pro',
          quotaPeriod: cycleId,
          quotaCharged: false,
          crawlProgress: null,
          clientKey: `user:${userA.toString()}`,
        })
      )
    );
    const uniqueScanIds = new Set(burst.map((r) => r.scan._id.toString()));
    expect(uniqueScanIds.size).toBe(1);
    const burstHash = computeCanonicalUrlIdentity(burstUrl).normalizedUrlHash;
    expect(
      await ScanExecutionModel.countDocuments({ userId: userA, normalizedUrlHash: burstHash })
    ).toBe(5);

    // Delete visible scan -> execution ledger & consumed quota MUST remain preserved!
    await deleteOwnedScan({ scanId: firstScanId, userId: userA.toString() });
    expect(await ScanModel.exists({ _id: firstScanId })).toBeNull();
    expect(await ScanExecutionModel.countDocuments({ scanId: new mongoose.Types.ObjectId(firstScanId) })).toBe(10);
    const cycleAfterDel = await MonthlyQuotaCycleModel.findOne({ cycleId }).lean();
    expect(cycleAfterDel?.consumedQuota).toBe(10);

    // Rescanning after deletion creates a fresh visible record cleanly!
    const afterDelRescan = await upsertOwnedScanRecord({
      userId: userA.toString(),
      executionId: generateExecutionId(),
      inputUrl: url,
      inputUrls: [],
      normalizedUrl: url,
      mode: 'site',
      crawlStrategy: 'sitemap',
      pageLimit: 50,
      planAtScan: 'pro',
      quotaPeriod: cycleId,
      quotaCharged: true,
      crawlProgress: null,
      clientKey: `user:${userA.toString()}`,
    });
    expect(afterDelRescan.scan._id.toString()).not.toBe(firstScanId);
    expect(afterDelRescan.scan.executionCount).toBe(1);
  });
});
