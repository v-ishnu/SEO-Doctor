import mongoose from 'mongoose';
import { CrawlPageModel } from '@/lib/models/CrawlPage';
import { CrawlQueueItemModel } from '@/lib/models/CrawlQueueItem';
import { FixSuggestionModel } from '@/lib/models/FixSuggestion';
import { ScanModel } from '@/lib/models/Scan';

export interface DeleteScanResult {
  ok: boolean;
  status: 200 | 400 | 403 | 404;
  error?: string;
  deletedId?: string;
  cascade?: {
    pagesDeleted: number;
    queueItemsDeleted: number;
    suggestionsDeleted: number;
  };
}

/**
 * Deletes a single scan owned by `userId` and cleans up all scan-scoped data
 * (`crawl_pages`, `crawl_queue_items`, `fix_suggestions`).
 *
 * Security & accounting guarantees:
 * - Strictly enforces ownership (`userId`) on the backend to prevent IDOR.
 * - NEVER deletes user accounts, subscriptions, payments, billing records, or quota ledgers.
 * - NEVER restores consumed monthly scan quota (quota accounting stays auditable).
 */
export async function deleteOwnedScan(params: {
  scanId: string;
  userId: string;
}): Promise<DeleteScanResult> {
  if (!mongoose.isValidObjectId(params.scanId)) {
    return { ok: false, status: 400, error: 'Invalid scan ID.' };
  }
  if (!mongoose.isValidObjectId(params.userId)) {
    return { ok: false, status: 400, error: 'Invalid user ID.' };
  }

  const scanOid = new mongoose.Types.ObjectId(params.scanId);
  const userOid = new mongoose.Types.ObjectId(params.userId);

  // Atomic ownership-scoped delete prevents races and cross-user deletion.
  const deleted = await ScanModel.findOneAndDelete({
    _id: scanOid,
    userId: userOid,
  })
    .select({ _id: 1 })
    .lean();

  if (!deleted) {
    const exists = await ScanModel.findById(scanOid).select({ userId: 1 }).lean();
    if (!exists) {
      return { ok: false, status: 404, error: 'Scan not found or already deleted.' };
    }
    return { ok: false, status: 403, error: 'You do not have permission to delete this scan.' };
  }

  const [pagesRes, queueRes, suggestionsRes] = await Promise.all([
    CrawlPageModel.deleteMany({ scanId: scanOid }),
    CrawlQueueItemModel.deleteMany({ scanId: scanOid }),
    FixSuggestionModel.deleteMany({ scanId: scanOid }),
  ]);

  return {
    ok: true,
    status: 200,
    deletedId: deleted._id.toString(),
    cascade: {
      pagesDeleted: pagesRes.deletedCount,
      queueItemsDeleted: queueRes.deletedCount,
      suggestionsDeleted: suggestionsRes.deletedCount,
    },
  };
}

export interface BulkDeleteScansResult {
  deletedCount: number;
  skippedCount: number;
  deletedIds: string[];
  cascade: {
    pagesDeleted: number;
    queueItemsDeleted: number;
    suggestionsDeleted: number;
  };
}

/**
 * Safely deletes multiple scans owned by `userId` and cleans up their associated data.
 * Any IDs that are invalid, missing, or owned by another user are silently skipped
 * without affecting other users' data or restoring consumed quota.
 */
export async function bulkDeleteOwnedScans(params: {
  scanIds: string[];
  userId: string;
}): Promise<BulkDeleteScansResult> {
  const uniqueIds = [...new Set(params.scanIds.map((id) => id.trim()).filter(Boolean))];
  const validOids = uniqueIds
    .filter((id) => mongoose.isValidObjectId(id))
    .map((id) => new mongoose.Types.ObjectId(id));

  if (validOids.length === 0 || !mongoose.isValidObjectId(params.userId)) {
    return {
      deletedCount: 0,
      skippedCount: uniqueIds.length,
      deletedIds: [],
      cascade: { pagesDeleted: 0, queueItemsDeleted: 0, suggestionsDeleted: 0 },
    };
  }

  const userOid = new mongoose.Types.ObjectId(params.userId);
  const ownedDocs = await ScanModel.find({
    _id: { $in: validOids },
    userId: userOid,
  })
    .select({ _id: 1 })
    .lean();

  if (ownedDocs.length === 0) {
    return {
      deletedCount: 0,
      skippedCount: uniqueIds.length,
      deletedIds: [],
      cascade: { pagesDeleted: 0, queueItemsDeleted: 0, suggestionsDeleted: 0 },
    };
  }

  const ownedOids = ownedDocs.map((d) => d._id);
  const deleteRes = await ScanModel.deleteMany({
    _id: { $in: ownedOids },
    userId: userOid,
  });

  const [pagesRes, queueRes, suggestionsRes] = await Promise.all([
    CrawlPageModel.deleteMany({ scanId: { $in: ownedOids } }),
    CrawlQueueItemModel.deleteMany({ scanId: { $in: ownedOids } }),
    FixSuggestionModel.deleteMany({ scanId: { $in: ownedOids } }),
  ]);

  return {
    deletedCount: deleteRes.deletedCount,
    skippedCount: Math.max(0, uniqueIds.length - deleteRes.deletedCount),
    deletedIds: ownedOids.map((o) => o.toString()),
    cascade: {
      pagesDeleted: pagesRes.deletedCount,
      queueItemsDeleted: queueRes.deletedCount,
      suggestionsDeleted: suggestionsRes.deletedCount,
    },
  };
}
