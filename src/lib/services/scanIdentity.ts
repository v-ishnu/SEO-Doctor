import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { normalizeCrawlUrl } from '@/lib/crawler/urlNormalizer';
import {
  ScanModel,
  type CrawlProgressDoc,
  type CrawlStrategy,
  type ScanDocument,
  type ScanMode,
} from '@/lib/models/Scan';
import { ScanExecutionModel, type ScanExecutionDocument } from '@/lib/models/ScanExecution';
import type { UserPlan } from '@/lib/plans';

export interface CanonicalUrlIdentity {
  canonicalKey: string;
  normalizedUrlHash: string;
}

/**
 * Computes the unique canonical URL identity using SEO Doctor's existing
 * `normalizeCrawlUrl()` helper (lowercases hostname, strips default ports &
 * fragments, normalizes trailing slashes, removes pure tracking params while
 * keeping meaningful query parameters and `ref`), hashed with SHA-256.
 */
export function computeCanonicalUrlIdentity(rawUrl: string): CanonicalUrlIdentity {
  const canonicalKey = normalizeCrawlUrl(rawUrl) ?? rawUrl.trim().toLowerCase();
  const normalizedUrlHash = crypto.createHash('sha256').update(canonicalKey).digest('hex');
  return { canonicalKey, normalizedUrlHash };
}

export function generateExecutionId(): string {
  return `exec_${crypto.randomUUID()}`;
}

export interface UpsertScanResult {
  scan: ScanDocument;
  execution: ScanExecutionDocument | null;
  isRescan: boolean;
  duplicateRetry: boolean;
}

/**
 * Atomically upserts a visible scan-history record for an authenticated user +
 * normalized URL hash, ensuring:
 * - Strictly ONE visible `Scan` record per `(userId, normalizedUrlHash)`.
 * - Original `_id`, `createdAt`, and `userId` are preserved on rescans.
 * - `executionCount` increments on every deliberate scan execution.
 * - Concurrent calls race safely via MongoDB's partial unique index + retry.
 * - Network retries with the same `executionId` return the existing record
 *   with `duplicateRetry: true` without creating duplicates or re-charging quota.
 */
export async function upsertOwnedScanRecord(params: {
  userId: string;
  executionId: string;
  inputUrl: string;
  inputUrls: string[];
  normalizedUrl: string;
  mode: ScanMode;
  crawlStrategy: CrawlStrategy;
  pageLimit: number | null;
  planAtScan: UserPlan;
  quotaPeriod: string | null;
  quotaCharged: boolean;
  crawlProgress: CrawlProgressDoc | null;
  clientKey: string;
  now?: Date;
}): Promise<UpsertScanResult> {
  const now = params.now ?? new Date();
  const userOid = new mongoose.Types.ObjectId(params.userId);
  const { canonicalKey, normalizedUrlHash } = computeCanonicalUrlIdentity(params.normalizedUrl);

  // Idempotency guard: if a network retry sends an already-recorded executionId
  // for this user, return the existing scan + execution immediately.
  const existingExec = await ScanExecutionModel.findOne({
    executionId: params.executionId,
    userId: userOid,
  }).lean();
  if (existingExec) {
    const existingScan = await ScanModel.findById(existingExec.scanId).lean();
    if (existingScan) {
      return {
        scan: existingScan,
        execution: existingExec,
        isRescan: true,
        duplicateRetry: true,
      };
    }
  }

  const updateSet = {
    inputUrl: params.inputUrl,
    inputUrls: params.inputUrls,
    normalizedUrl: params.normalizedUrl,
    normalizedUrlHash,
    mode: params.mode,
    crawlStrategy: params.crawlStrategy,
    pageLimit: params.pageLimit,
    planAtScan: params.planAtScan,
    quotaPeriod: params.quotaPeriod,
    quotaCharged: params.quotaCharged,
    status: 'queued' as const,
    cancelRequested: false,
    phase: (params.mode === 'single' ? 1 : 2) as 1 | 2,
    error: null,
    completedAt: null,
    lastScannedAt: now,
    lastExecutionId: params.executionId,
    crawlProgress: params.crawlProgress,
    clientKey: params.clientKey,
  };

  let wasExisting = Boolean(
    await ScanModel.findOne({ userId: userOid, normalizedUrlHash }).select({ _id: 1 }).lean()
  );

  let scanDoc: ScanDocument | null = null;
  try {
    scanDoc = await ScanModel.findOneAndUpdate(
      { userId: userOid, normalizedUrlHash },
      {
        $set: updateSet,
        $inc: { executionCount: 1 },
        $setOnInsert: {
          userId: userOid,
          shareEnabled: false,
          shareTokenHash: null,
          ownerTokenHash: null,
        },
      },
      { upsert: true, new: true }
    ).lean();
  } catch (err) {
    // Handle concurrent first-insert race cleanly by retrying against the winning document.
    const code = (err as { code?: number } | null)?.code;
    if (code === 11000) {
      wasExisting = true;
      scanDoc = await ScanModel.findOneAndUpdate(
        { userId: userOid, normalizedUrlHash },
        {
          $set: updateSet,
          $inc: { executionCount: 1 },
        },
        { new: true }
      ).lean();
    } else {
      throw err;
    }
  }

  if (!scanDoc) {
    throw new Error('Could not create or update scan record.');
  }

  let execution: ScanExecutionDocument | null = null;
  try {
    const createdExec = await ScanExecutionModel.create({
      executionId: params.executionId,
      scanId: scanDoc._id,
      userId: userOid,
      normalizedUrl: canonicalKey,
      normalizedUrlHash,
      mode: params.mode,
      planAtScan: params.planAtScan,
      quotaPeriod: params.quotaPeriod,
      quotaCharged: params.quotaCharged,
      status: 'queued',
      startedAt: now,
    });
    execution = createdExec.toObject();
  } catch (err) {
    const code = (err as { code?: number } | null)?.code;
    if (code === 11000) {
      execution = await ScanExecutionModel.findOne({ executionId: params.executionId }).lean();
      return {
        scan: scanDoc,
        execution,
        isRescan: true,
        duplicateRetry: true,
      };
    }
    throw err;
  }

  return {
    scan: scanDoc,
    execution,
    isRescan: wasExisting,
    duplicateRetry: false,
  };
}
