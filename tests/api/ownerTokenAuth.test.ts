import { describe, expect, it, vi } from 'vitest';
import { hashOwnerToken } from '@/lib/security/ownerToken';

const STORED_HASH = hashOwnerToken('a'.repeat(64));

vi.mock('@/lib/auth', () => ({
  getSessionUser: vi.fn(async () => null),
}));

vi.mock('@/lib/db/mongoose', () => ({
  connectToDatabase: vi.fn(async () => undefined),
}));

vi.mock('@/lib/models/Scan', () => ({
  ScanModel: {
    findById: () => ({
      userId: null,
      ownerTokenHash: STORED_HASH,
      status: 'running',
      cancelRequested: false,
      select: () => ({
        lean: async () => ({ userId: null, ownerTokenHash: STORED_HASH }),
      }),
    }),
  },
}));

vi.mock('@/lib/security/clientIp', async () => {
  const actual = await vi.importActual<typeof import('@/lib/security/clientIp')>(
    '@/lib/security/clientIp'
  );
  return {
    ...actual,
    getHashedClientKey: () => 'hashed-client',
  };
});

describe('legacy scan protection & guest blocking for vitals', () => {
  const scanId = '507f1f77bcf86cd799439011';
  const pageId = '507f1f77bcf86cd799439012';

  it('rejects cancel/rescan without valid owner token (403) and blocks guests from vitals (401)', async () => {
    const { POST: cancelPost } = await import('@/app/api/scans/[id]/cancel/route');
    const { POST: rescanPost } = await import(
      '@/app/api/scans/[id]/pages/[pageId]/rescan/route'
    );
    const { POST: vitalsPost } = await import(
      '@/app/api/scans/[id]/pages/[pageId]/vitals/route'
    );

    const cancelRes = await cancelPost(
      new Request(`http://127.0.0.1:3000/api/scans/${scanId}/cancel`, { method: 'POST' }),
      { params: Promise.resolve({ id: scanId }) }
    );
    expect(cancelRes.status).toBe(403);

    const rescanRes = await rescanPost(
      new Request(`http://127.0.0.1:3000/api/scans/${scanId}/pages/${pageId}/rescan`, {
        method: 'POST',
        headers: { 'x-scan-owner-token': 'b'.repeat(64) },
      }),
      { params: Promise.resolve({ id: scanId, pageId }) }
    );
    expect(rescanRes.status).toBe(403);

    // Requirement #1: Guests cannot use vitals even on legacy scans (401).
    const vitalsRes = await vitalsPost(
      new Request(`http://127.0.0.1:3000/api/scans/${scanId}/pages/${pageId}/vitals`, {
        method: 'POST',
        headers: { 'x-scan-owner-token': 'a'.repeat(64) },
      }),
      { params: Promise.resolve({ id: scanId, pageId }) }
    );
    expect(vitalsRes.status).toBe(401);
  });
});
