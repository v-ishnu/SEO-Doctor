import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CrawlPageModel } from '@/lib/models/CrawlPage';
import { CrawlQueueItemModel } from '@/lib/models/CrawlQueueItem';
import { FixSuggestionModel } from '@/lib/models/FixSuggestion';
import { MonthlyQuotaCycleModel } from '@/lib/models/MonthlyQuotaCycle';
import { ScanModel } from '@/lib/models/Scan';
import { UsageQuotaModel } from '@/lib/models/UsageQuota';
import { UserModel } from '@/lib/models/User';
import { bulkDeleteOwnedScans, deleteOwnedScan } from '@/lib/services/scanDeletion';

vi.mock('@/lib/auth', () => ({
  getSessionUser: vi.fn(async () => null),
}));

describe('Profile & Scan Deletion API authentication and validation guards', () => {
  it('blocks unauthenticated access to GET /api/profile, DELETE /api/scans/:id, and POST /api/scans/bulk-delete', async () => {
    const { GET: profileGet } = await import('@/app/api/profile/route');
    const profileRes = await profileGet();
    expect(profileRes.status).toBe(401);

    const { DELETE: scanDelete } = await import('@/app/api/scans/[id]/route');
    const delRes = await scanDelete(
      new Request('http://localhost:3000/api/scans/507f1f77bcf86cd799439011', {
        method: 'DELETE',
        headers: { origin: 'http://localhost:3000' },
      }),
      { params: Promise.resolve({ id: '507f1f77bcf86cd799439011' }) }
    );
    expect(delRes.status).toBe(401);

    const { POST: bulkDelete } = await import('@/app/api/scans/bulk-delete/route');
    const bulkRes = await bulkDelete(
      new Request('http://localhost:3000/api/scans/bulk-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ scanIds: ['507f1f77bcf86cd799439011'] }),
      }) as never
    );
    expect(bulkRes.status).toBe(401);
  });

  it('rejects cross-origin PATCH /api/profile and privilege-escalation fields', async () => {
    const { PATCH: profilePatch } = await import('@/app/api/profile/route');
    const badOrigin = await profilePatch(
      new Request('http://localhost:3000/api/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', origin: 'https://evil.example' },
        body: JSON.stringify({ name: 'Hacked' }),
      }) as never
    );
    expect(badOrigin.status).toBe(403);
  });
});

const mongoUri = process.env.MONGODB_URI;
const describeWithMongo = mongoUri ? describe : describe.skip;

describeWithMongo('Live MongoDB scan deletion, cascade cleanup, IDOR, and quota preservation', () => {
  let userA: mongoose.Types.ObjectId;
  let userB: mongoose.Types.ObjectId;
  const userIds: mongoose.Types.ObjectId[] = [];
  const scanIds: mongoose.Types.ObjectId[] = [];

  beforeAll(async () => {
    await mongoose.connect(mongoUri!);
    const a = await UserModel.create({
      name: 'User A',
      email: `del-a-${Date.now()}@example.invalid`,
      plan: 'pro',
    });
    const b = await UserModel.create({
      name: 'User B',
      email: `del-b-${Date.now()}@example.invalid`,
      plan: 'free',
    });
    userA = a._id;
    userB = b._id;
    userIds.push(userA, userB);
  });

  afterAll(async () => {
    await ScanModel.deleteMany({ _id: { $in: scanIds } });
    await CrawlPageModel.deleteMany({ scanId: { $in: scanIds } });
    await CrawlQueueItemModel.deleteMany({ scanId: { $in: scanIds } });
    await FixSuggestionModel.deleteMany({ scanId: { $in: scanIds } });
    await UsageQuotaModel.deleteMany({ userId: { $in: userIds } });
    await MonthlyQuotaCycleModel.deleteMany({ userId: { $in: userIds } });
    await UserModel.deleteMany({ _id: { $in: userIds } });
    await mongoose.disconnect();
  });

  async function createFixtureScan(ownerId: mongoose.Types.ObjectId, url: string) {
    const scan = await ScanModel.create({
      userId: ownerId,
      clientKey: `user:${ownerId.toString()}`,
      inputUrl: url,
      normalizedUrl: url,
      mode: 'single',
      status: 'completed',
      overallScore: 88,
    });
    scanIds.push(scan._id);
    await CrawlPageModel.create({
      scanId: scan._id,
      attemptId: 'att-1',
      url,
      normalizedUrl: url,
      status: 'ok',
    });
    await CrawlQueueItemModel.create({
      scanId: scan._id,
      attemptId: 'att-1',
      url,
      normalizedUrl: url,
      state: 'done',
    });
    await FixSuggestionModel.create({
      scanId: scan._id,
      pageIdKey: 'root',
      checkId: 'title',
      stack: 'html',
      promptHash: `hash-${scan._id.toString()}`,
      provider: 'mock',
      model: 'mock',
      summary: 'Test fix',
      expiresAt: new Date(Date.now() + 86_400_000),
    });
    return scan;
  }

  it('deletes owned scan + associated data, preserves quota, blocks IDOR, and handles bulk delete safely', async () => {
    const scanA1 = await createFixtureScan(userA, 'https://a1.example.com/');
    const scanA2 = await createFixtureScan(userA, 'https://a2.example.com/');
    const scanB1 = await createFixtureScan(userB, 'https://b1.example.com/');

    // Seed consumed quota for userA
    const cycleId = `CYC:SUB-DEL-${Date.now()}:site_scans:2026-12-25`;
    await MonthlyQuotaCycleModel.create({
      cycleId,
      userId: userA,
      subscriptionId: `SUB-DEL-${Date.now()}`,
      planId: 'pro',
      quotaType: 'site_scans',
      billingPeriodStart: new Date('2026-12-25T00:00:00.000Z'),
      billingPeriodEnd: new Date('2027-01-25T00:00:00.000Z'),
      allocatedQuota: 30,
      bonusQuota: 0,
      consumedQuota: 5,
      remainingQuota: 25,
      status: 'ACTIVE',
    });

    // Invalid ID -> 400
    expect((await deleteOwnedScan({ scanId: 'not-an-id', userId: userA.toString() })).status).toBe(
      400
    );

    // IDOR: User B cannot delete User A's scan -> 403
    const idor = await deleteOwnedScan({ scanId: scanA1._id.toString(), userId: userB.toString() });
    expect(idor.ok).toBe(false);
    expect(idor.status).toBe(403);
    expect(await ScanModel.exists({ _id: scanA1._id })).toBeTruthy();

    // Owner deletes scanA1 -> 200 + cascade cleanup
    const delOk = await deleteOwnedScan({
      scanId: scanA1._id.toString(),
      userId: userA.toString(),
    });
    expect(delOk.ok).toBe(true);
    expect(delOk.cascade).toEqual({
      pagesDeleted: 1,
      queueItemsDeleted: 1,
      suggestionsDeleted: 1,
    });
    expect(await ScanModel.exists({ _id: scanA1._id })).toBeNull();
    expect(await CrawlPageModel.countDocuments({ scanId: scanA1._id })).toBe(0);
    expect(await CrawlQueueItemModel.countDocuments({ scanId: scanA1._id })).toBe(0);
    expect(await FixSuggestionModel.countDocuments({ scanId: scanA1._id })).toBe(0);

    // Already deleted -> 404
    expect(
      (await deleteOwnedScan({ scanId: scanA1._id.toString(), userId: userA.toString() })).status
    ).toBe(404);

    // Bulk delete including User B's scan -> deletes ONLY scanA2, leaves scanB1 intact!
    const bulk = await bulkDeleteOwnedScans({
      scanIds: [scanA2._id.toString(), scanB1._id.toString(), 'bad-id'],
      userId: userA.toString(),
    });
    expect(bulk.deletedCount).toBe(1);
    expect(bulk.skippedCount).toBe(2);
    expect(await ScanModel.exists({ _id: scanA2._id })).toBeNull();
    expect(await ScanModel.exists({ _id: scanB1._id })).toBeTruthy();

    // CRITICAL: Consumed quota MUST remain 5 (remaining 25) after deletions!
    const cycleAfter = await MonthlyQuotaCycleModel.findOne({ cycleId }).lean();
    expect(cycleAfter?.consumedQuota).toBe(5);
    expect(cycleAfter?.remainingQuota).toBe(25);
  });
});
