import mongoose, { Schema, type Model, type Types } from 'mongoose';

export interface UsageQuotaDocument {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  /**
   * UTC period key:
   * - Free site scans: ISO week `YYYY-Www`
   * - Free AI suggestions: UTC month `YYYY-MM`
   * - Paid subscription cycle: `sub:<subscriptionId>:<cycleStartYYYY-MM-DD>` (or `YYYY-MM` legacy fallback)
   */
  period: string;
  /** Combined count of site + chosen-URLs scans charged this period. */
  siteScansUsed: number;
  /** Count of AI fix suggestions charged this period (cache hits excluded). */
  aiSuggestionsUsed: number;
  /** Explicit admin quota adjustments (added on top of plan limit for this period only). */
  siteScansBonus: number;
  aiSuggestionsBonus: number;
  createdAt: Date;
  updatedAt: Date;
}

const UsageQuotaSchema = new Schema<UsageQuotaDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    period: { type: String, required: true },
    siteScansUsed: { type: Number, required: true, default: 0, min: 0 },
    aiSuggestionsUsed: { type: Number, required: true, default: 0, min: 0 },
    siteScansBonus: { type: Number, required: true, default: 0 },
    aiSuggestionsBonus: { type: Number, required: true, default: 0 },
  },
  {
    collection: 'usage_quotas',
    timestamps: true,
  }
);

UsageQuotaSchema.index({ userId: 1, period: 1 }, { unique: true });

export const UsageQuotaModel: Model<UsageQuotaDocument> =
  (mongoose.models.UsageQuota as Model<UsageQuotaDocument> | undefined) ??
  mongoose.model<UsageQuotaDocument>('UsageQuota', UsageQuotaSchema);
