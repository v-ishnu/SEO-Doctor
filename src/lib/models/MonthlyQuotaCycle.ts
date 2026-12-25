import mongoose, { Schema, type Model, type Types } from 'mongoose';
import type { UserPlan } from '@/lib/plans';

export type QuotaType = 'site_scans' | 'ai_suggestions' | 'content_analyses';
export type QuotaCycleStatus = 'UPCOMING' | 'ACTIVE' | 'COMPLETED' | 'SUPERSEDED';

/**
 * Canonical per-subscription, per-billing-cycle, per-quotaType allocation document.
 *
 * Guarantees:
 * - Every billing anniversary month has its own isolated document (no upfront multi-month dump).
 * - Unused quota expires when the cycle becomes `COMPLETED` (no rollover).
 * - Unique compound index `{ subscriptionId, quotaType, billingPeriodStart }` prevents
 *   duplicate cycles from duplicate webhooks, approvals, admin clicks, or cron runs.
 */
export interface MonthlyQuotaCycleDocument {
  _id: Types.ObjectId;
  /** Globally unique cycle key stored on scans/usage lookups (`CYC:<subId>:<quotaType>:<YYYY-MM-DD>`). */
  cycleId: string;
  userId: Types.ObjectId;
  subscriptionId: string;
  planId: UserPlan;
  quotaType: QuotaType;
  billingPeriodStart: Date;
  billingPeriodEnd: Date;
  /** Configured monthly limit from `src/lib/plans.ts` at allocation time. */
  allocatedQuota: number;
  /** Explicit admin-only manual adjustment for this cycle (defaults to 0). */
  bonusQuota: number;
  /** Atomically deducted as tools execute. */
  consumedQuota: number;
  /** Persisted mirror of `max(0, allocatedQuota + bonusQuota - consumedQuota)`. */
  remainingQuota: number;
  status: QuotaCycleStatus;
  sourceAllocationRef: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const MonthlyQuotaCycleSchema = new Schema<MonthlyQuotaCycleDocument>(
  {
    cycleId: { type: String, required: true, unique: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    subscriptionId: { type: String, required: true },
    planId: { type: String, enum: ['free', 'pro', 'agency'], required: true },
    quotaType: {
      type: String,
      enum: ['site_scans', 'ai_suggestions', 'content_analyses'],
      required: true,
    },
    billingPeriodStart: { type: Date, required: true },
    billingPeriodEnd: { type: Date, required: true },
    allocatedQuota: { type: Number, required: true, min: 0 },
    bonusQuota: { type: Number, required: true, default: 0 },
    consumedQuota: { type: Number, required: true, default: 0, min: 0 },
    remainingQuota: { type: Number, required: true, min: 0 },
    status: {
      type: String,
      enum: ['UPCOMING', 'ACTIVE', 'COMPLETED', 'SUPERSEDED'],
      default: 'UPCOMING',
      required: true,
    },
    sourceAllocationRef: { type: String, default: null },
  },
  {
    collection: 'monthly_quota_cycles',
    timestamps: true,
  }
);

MonthlyQuotaCycleSchema.index(
  { subscriptionId: 1, quotaType: 1, billingPeriodStart: 1 },
  { unique: true }
);
MonthlyQuotaCycleSchema.index({ userId: 1, quotaType: 1, status: 1, billingPeriodStart: -1 });
MonthlyQuotaCycleSchema.index({ status: 1, billingPeriodEnd: 1 });

export const MonthlyQuotaCycleModel: Model<MonthlyQuotaCycleDocument> =
  (mongoose.models.MonthlyQuotaCycle as Model<MonthlyQuotaCycleDocument> | undefined) ??
  mongoose.model<MonthlyQuotaCycleDocument>('MonthlyQuotaCycle', MonthlyQuotaCycleSchema);
