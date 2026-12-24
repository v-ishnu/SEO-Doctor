import type { Types } from 'mongoose';
import type { CrawledPageRecord } from '@/lib/crawler/siteCrawler';
import { CrawlPageModel } from '@/lib/models/CrawlPage';
import { ScanModel, type ScanDocument } from '@/lib/models/Scan';

export interface AttemptPersistenceStore {
  claimAttempt(scanId: string, attemptId: string): Promise<boolean>;
  upsertPages(scanId: string, attemptId: string, pages: CrawledPageRecord[]): Promise<void>;
  commitIfActive(
    scanId: string,
    attemptId: string,
    update: Partial<ScanDocument>
  ): Promise<boolean>;
  deleteOtherAttempts(scanId: string, keepAttemptId: string): Promise<void>;
}

export const mongoAttemptStore: AttemptPersistenceStore = {
  async claimAttempt(scanId, attemptId) {
    const updated = await ScanModel.findByIdAndUpdate(
      scanId,
      {
        $set: {
          status: 'running',
          activeAttemptId: attemptId,
          error: null,
        },
      },
      { new: true }
    );
    return updated !== null;
  },

  async upsertPages(scanId, attemptId, pages) {
    if (pages.length === 0) return;

    const ops = pages.map((page) => ({
      updateOne: {
        filter: {
          scanId: scanId as unknown as Types.ObjectId,
          attemptId,
          normalizedUrl: page.normalizedUrl,
        },
        update: {
          $set: {
            url: page.url,
            finalUrl: page.finalUrl,
            depth: page.depth,
            discoveredFrom: page.discoveredFrom,
            inboundLinks: page.inboundLinks,
            status: page.status,
            httpStatus: page.httpStatus,
            redirectChain: page.redirectChain,
            inSitemap: page.inSitemap,
            jsRenderSkipped: page.jsRenderSkipped ?? false,
            title: page.title,
            metaDescription: page.metaDescription,
            canonicalUrl: page.canonicalUrl,
            canonicalizedElsewhere: page.canonicalizedElsewhere,
            isNoindex: page.isNoindex,
            renderMode: page.renderMode,
            responseTimeMs: page.responseTimeMs,
            htmlSizeBytes: page.htmlSizeBytes,
            pageScore: page.pageScore ?? null,
            categoryScores: page.categoryScores ?? [],
            checks: page.checks ?? [],
            issueCounts: page.issueCounts ?? { fail: 0, warn: 0, notChecked: 0, total: 0 },
            pageSnippet: page.pageSnippet ?? null,
            imagesMissingAlt: page.imagesMissingAlt ?? [],
            error: page.error,
          },
        },
        upsert: true,
      },
    }));

    await CrawlPageModel.bulkWrite(ops, { ordered: false });
  },

  async commitIfActive(scanId, attemptId, update) {
    const committed = await ScanModel.findOneAndUpdate(
      { _id: scanId, activeAttemptId: attemptId },
      { $set: update },
      { new: true }
    );
    return committed !== null;
  },

  async deleteOtherAttempts(scanId, keepAttemptId) {
    await CrawlPageModel.deleteMany({
      scanId,
      attemptId: { $ne: keepAttemptId },
    });
  },
};

export interface IdempotentAttemptRunnerResult {
  committed: boolean;
  attemptId: string;
}

export async function executeIdempotentSiteAttempt(params: {
  scanId: string;
  attemptId: string;
  store: AttemptPersistenceStore;
  pages: CrawledPageRecord[];
  finalUpdate: Partial<ScanDocument>;
}): Promise<IdempotentAttemptRunnerResult> {
  const { scanId, attemptId, store, pages, finalUpdate } = params;

  await store.upsertPages(scanId, attemptId, pages);
  const committed = await store.commitIfActive(scanId, attemptId, finalUpdate);

  if (committed) {
    await store.deleteOtherAttempts(scanId, attemptId);
  }

  return { committed, attemptId };
}
