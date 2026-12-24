import mongoose, { Schema, type Model, type Types } from 'mongoose';

export interface UsageQuotaDocument {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  /** UTC period key: ISO week `YYYY-Www` for Free site scans, or month `YYYY-MM` for Pro/Agency scans & all AI suggestions. */
  period: string;
  /** Combined count of site + chosen-URLs scans charged this period. */
  siteScansUsed: number;
  /** Count of AI fix suggestions charged this period (cache hits excluded). */
  aiSuggestionsUsed: number;
  createdAt: Date;
  updatedAt: Date;
}

const UsageQuotaSchema = new Schema<UsageQuotaDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    period: { type: String, required: true },
    siteScansUsed: { type: Number, required: true, default: 0, min: 0 },
    aiSuggestionsUsed: { type: Number, required: true, default: 0, min: 0 },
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
