import { describe, expect, it } from 'vitest';
import type { CrawledPageRecord } from '@/lib/crawler/siteCrawler';
import type { ScanDocument } from '@/lib/models/Scan';
import {
  executeIdempotentSiteAttempt,
  type AttemptPersistenceStore,
} from '@/worker/crawlPersistence';

function makePage(normalizedUrl: string, title: string): CrawledPageRecord {
  return {
    url: normalizedUrl,
    normalizedUrl,
    finalUrl: normalizedUrl,
    depth: 0,
    discoveredFrom: ['seed'],
    inboundLinks: [],
    status: 'ok',
    httpStatus: 200,
    redirectChain: [],
    inSitemap: false,
    jsRenderSkipped: false,
    title,
    metaDescription: null,
    canonicalUrl: normalizedUrl,
    canonicalizedElsewhere: false,
    isNoindex: false,
    renderMode: 'static',
    responseTimeMs: 10,
    htmlSizeBytes: 200,
    error: null,
  };
}

function createInMemoryAttemptStore(): {
  store: AttemptPersistenceStore;
  getPages: () => Array<{ scanId: string; attemptId: string; normalizedUrl: string; title: string | null }>;
  getScanState: () => { activeAttemptId: string | null; error: string | null; status: string };
} {
  // Emulates the MongoDB unique index { scanId, attemptId, normalizedUrl }.
  const rows = new Map<string, { scanId: string; attemptId: string; normalizedUrl: string; title: string | null }>();
  let activeAttemptId: string | null = null;
  let error: string | null = null;
  let status = 'queued';

  const store: AttemptPersistenceStore = {
    async claimAttempt(_scanId, attemptId) {
      activeAttemptId = attemptId;
      status = 'running';
      error = null;
      return true;
    },
    async upsertPages(scanId, attemptId, pages) {
      for (const page of pages) {
        const key = `${scanId}::${attemptId}::${page.normalizedUrl}`;
        rows.set(key, { scanId, attemptId, normalizedUrl: page.normalizedUrl, title: page.title });
      }
    },
    async commitIfActive(_scanId, attemptId, update: Partial<ScanDocument>) {
      if (activeAttemptId !== attemptId) {
        return false;
      }
      if (update.status) status = update.status;
      if (update.error !== undefined) error = update.error;
      return true;
    },
    async deleteOtherAttempts(scanId, keepAttemptId) {
      for (const [key, row] of rows.entries()) {
        if (row.scanId === scanId && row.attemptId !== keepAttemptId) {
          rows.delete(key);
        }
      }
    },
  };

  return {
    store,
    getPages: () => [...rows.values()],
    getScanState: () => ({ activeAttemptId, error, status }),
  };
}

describe('idempotent retried/stalled crawl persistence (requirement #5)', () => {
  it('prevents unique-index collisions and never mixes old and new results across retry + stalled overlap', async () => {
    const { store, getPages, getScanState } = createInMemoryAttemptStore();
    const scanId = 'scan-123';

    // Attempt 1 starts and writes stale pages, then stalls.
    await store.claimAttempt(scanId, 'attempt-1');
    await store.upsertPages(scanId, 'attempt-1', [
      makePage('https://example.com/', 'Stale Home'),
      makePage('https://example.com/old-only', 'Old Page'),
    ]);

    // BullMQ retries the job as Attempt 2 before Attempt 1 finishes.
    await store.claimAttempt(scanId, 'attempt-2');
    const retryResult = await executeIdempotentSiteAttempt({
      scanId,
      attemptId: 'attempt-2',
      store,
      pages: [
        // Overlapping URL must upsert cleanly with zero duplicate-key error.
        makePage('https://example.com/', 'Fresh Home'),
        makePage('https://example.com/', 'Fresh Home Updated'),
        makePage('https://example.com/fresh-only', 'Fresh Page'),
      ],
      finalUpdate: { status: 'completed', error: null },
    });

    expect(retryResult.committed).toBe(true);
    expect(getScanState()).toEqual({
      activeAttemptId: 'attempt-2',
      status: 'completed',
      error: null,
    });

    // Only Attempt 2's rows remain; old Attempt 1 rows were removed cleanly.
    const remaining = getPages();
    expect(remaining.map((r) => `${r.attemptId}:${r.normalizedUrl}:${r.title}`).sort()).toEqual([
      'attempt-2:https://example.com/:Fresh Home Updated',
      'attempt-2:https://example.com/fresh-only:Fresh Page',
    ]);

    // Stalled Attempt 1 finally wakes up and tries to commit -> MUST be rejected.
    const staleResult = await executeIdempotentSiteAttempt({
      scanId,
      attemptId: 'attempt-1',
      store,
      pages: [],
      finalUpdate: { status: 'failed', error: 'stale error must not overwrite' },
    });

    expect(staleResult.committed).toBe(false);
    expect(getScanState()).toEqual({
      activeAttemptId: 'attempt-2',
      status: 'completed',
      error: null,
    });
  });
});
