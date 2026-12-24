import mongoose, { Schema, type Model, type Types } from 'mongoose';
import type { UserPlan } from '@/lib/plans';

export type QuotaAllocationSource =
  | 'btcpay'
  | 'manual_payment'
  | 'admin_assign'
  | 'admin_extend'
  | 'admin_renew'
  | 'admin_change'
  | 'admin_adjust'
  | 'cli_approve';

export interface MonthlyQuotaCycle {
  /** 1-based cycle index within this allocation. */
  index: number;
  /** Unique cycle period key inside `usage_quotas` (e.g. `sub:SUB-...:2027-01-23`). */
  periodKey: string;
  startDate: Date;
  endDate: Date;
  siteScansLimit: number;
  aiSuggestionsLimit: number;
}

/**
 * Immutable, idempotent ledger of every subscription quota allocation and manual adjustment.
 * Unique `allocationRef` guarantees duplicate webhooks, retried jobs, or repeated admin clicks
 * can NEVER grant quota twice for the same payment or action.
 */
export interface QuotaAllocationDocument {
  _id: Types.ObjectId;
  /** Unique idempotency key (e.g. `btcpay:<invoiceId>`, `manual:<paymentReference>`). */
  allocationRef: string;
  userId: Types.ObjectId;
  subscriptionId: string | null;
  paymentReference: string | null;
  source: QuotaAllocationSource;
  planId: UserPlan;
  durationDays: number;
  billingMonths: number;
  cycleStart: Date;
  cycleEnd: Date;
  monthlySiteScansQuota: number;
  monthlyAiSuggestionsQuota: number;
  totalSiteScansAllocated: number;
  totalAiSuggestionsAllocated: number;
  cycles: MonthlyQuotaCycle[];
  note: string | null;
  allocatedBy: Types.ObjectId | null;
  allocatedByEmail: string | null;
  createdAt: Date;
}

const MonthlyQuotaCycleSchema = new Schema<MonthlyQuotaCycle>(
  {
    index: { type: Number, required: true },
    periodKey: { type: String, required: true },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    siteScansLimit: { type: Number, required: true, min: 0 },
    aiSuggestionsLimit: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const QuotaAllocationSchema = new Schema<QuotaAllocationDocument>(
  {
    allocationRef: { type: String, required: true, unique: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    subscriptionId: { type: String, default: null },
    paymentReference: { type: String, default: null },
    source: {
      type: String,
      enum: [
        'btcpay',
        'manual_payment',
        'admin_assign',
        'admin_extend',
        'admin_renew',
        'admin_change',
        'admin_adjust',
        'cli_approve',
      ],
      required: true,
    },
    planId: { type: String, enum: ['free', 'pro', 'agency'], required: true },
    durationDays: { type: Number, required: true, default: 0 },
    billingMonths: { type: Number, required: true, default: 0 },
    cycleStart: { type: Date, required: true },
    cycleEnd: { type: Date, required: true },
    monthlySiteScansQuota: { type: Number, required: true, default: 0 },
    monthlyAiSuggestionsQuota: { type: Number, required: true, default: 0 },
    totalSiteScansAllocated: { type: Number, required: true, default: 0 },
    totalAiSuggestionsAllocated: { type: Number, required: true, default: 0 },
    cycles: { type: [MonthlyQuotaCycleSchema], default: [] },
    note: { type: String, default: null },
    allocatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    allocatedByEmail: { type: String, default: null },
  },
  {
    collection: 'quota_allocations',
    timestamps: { createdAt: true, updatedAt: false },
  }
);

QuotaAllocationSchema.index({ userId: 1, createdAt: -1 });
QuotaAllocationSchema.index({ userId: 1, cycleStart: 1, cycleEnd: 1 });
QuotaAllocationSchema.index({ paymentReference: 1 });

export const QuotaAllocationModel: Model<QuotaAllocationDocument> =
  (mongoose.models.QuotaAllocation as Model<QuotaAllocationDocument> | undefined) ??
  mongoose.model<QuotaAllocationDocument>('QuotaAllocation', QuotaAllocationSchema);
