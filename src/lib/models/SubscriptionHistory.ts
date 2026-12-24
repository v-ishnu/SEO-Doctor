import mongoose, { Schema, type Model, type Types } from 'mongoose';
import type { UserPlan } from '@/lib/plans';

export type SubscriptionHistoryStatus =
  | 'active'
  | 'changed'
  | 'extended'
  | 'shortened'
  | 'renewed'
  | 'revoked'
  | 'expired';

export interface SubscriptionHistoryDocument {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  planId: UserPlan;
  paymentId: Types.ObjectId | null;
  paymentReference: string | null;
  startDate: Date;
  endDate: Date | null;
  status: SubscriptionHistoryStatus;
  note: string | null;
  assignedBy: Types.ObjectId;
  assignedByEmail: string | null;
  createdAt: Date;
}

const SubscriptionHistorySchema = new Schema<SubscriptionHistoryDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    planId: { type: String, enum: ['free', 'pro', 'agency'], required: true },
    paymentId: { type: Schema.Types.ObjectId, ref: 'ManualPayment', default: null },
    paymentReference: { type: String, default: null },
    startDate: { type: Date, required: true },
    endDate: { type: Date, default: null },
    status: {
      type: String,
      enum: ['active', 'changed', 'extended', 'shortened', 'renewed', 'revoked', 'expired'],
      required: true,
    },
    note: { type: String, default: null },
    assignedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    assignedByEmail: { type: String, default: null },
  },
  {
    collection: 'subscription_history',
    timestamps: { createdAt: true, updatedAt: false },
  }
);

SubscriptionHistorySchema.index({ userId: 1, createdAt: -1 });
SubscriptionHistorySchema.index({ endDate: 1 });
SubscriptionHistorySchema.index({ paymentId: 1 });

export const SubscriptionHistoryModel: Model<SubscriptionHistoryDocument> =
  (mongoose.models.SubscriptionHistory as Model<SubscriptionHistoryDocument> | undefined) ??
  mongoose.model<SubscriptionHistoryDocument>('SubscriptionHistory', SubscriptionHistorySchema);
