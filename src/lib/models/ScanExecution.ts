import mongoose, { Schema, type Model, type Types } from 'mongoose';
import type { ScanMode, ScanStatus } from '@/lib/models/Scan';
import type { UserPlan } from '@/lib/plans';

export type ScanExecutionStatus = ScanStatus | 'refunded';

/**
 * Immutable execution & quota consumption ledger.
 *
 * One row is created per deliberate scan execution, even when the visible `Scan`
 * history record is updated in place for a previously scanned URL.
 * Preserved for auditability, usage reporting, and debugging even when a user
 * deletes the visible `Scan` record from My Scans.
 */
export interface ScanExecutionDocument {
  _id: Types.ObjectId;
  /** Unique idempotency key per deliberate scan execution. */
  executionId: string;
  scanId: Types.ObjectId;
  userId: Types.ObjectId | null;
  normalizedUrl: string;
  normalizedUrlHash: string;
  mode: ScanMode;
  planAtScan: UserPlan | 'guest';
  quotaPeriod: string | null;
  quotaCharged: boolean;
  status: ScanExecutionStatus;
  score: number | null;
  error: string | null;
  startedAt: Date;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const ScanExecutionSchema = new Schema<ScanExecutionDocument>(
  {
    executionId: { type: String, required: true, unique: true },
    scanId: { type: Schema.Types.ObjectId, ref: 'Scan', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    normalizedUrl: { type: String, required: true },
    normalizedUrlHash: { type: String, required: true },
    mode: { type: String, enum: ['single', 'list', 'site'], required: true },
    planAtScan: { type: String, enum: ['free', 'pro', 'agency', 'guest'], required: true },
    quotaPeriod: { type: String, default: null },
    quotaCharged: { type: Boolean, required: true, default: false },
    status: {
      type: String,
      enum: ['queued', 'running', 'completed', 'failed', 'cancelled', 'refunded'],
      default: 'queued',
      required: true,
    },
    score: { type: Number, default: null },
    error: { type: String, default: null },
    startedAt: { type: Date, required: true, default: () => new Date() },
    completedAt: { type: Date, default: null },
  },
  {
    collection: 'scan_executions',
    timestamps: true,
  }
);

ScanExecutionSchema.index({ userId: 1, createdAt: -1 });
ScanExecutionSchema.index({ scanId: 1, createdAt: -1 });
ScanExecutionSchema.index({ userId: 1, normalizedUrlHash: 1, createdAt: -1 });

export const ScanExecutionModel: Model<ScanExecutionDocument> =
  (mongoose.models.ScanExecution as Model<ScanExecutionDocument> | undefined) ??
  mongoose.model<ScanExecutionDocument>('ScanExecution', ScanExecutionSchema);
