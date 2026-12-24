import mongoose, { Schema, type Model, type Types } from 'mongoose';
import type { UserPlan } from '@/lib/plans';

export type SubscriptionLifecycleStatus =
  | 'PENDING'
  | 'ACTIVE'
  | 'EXPIRED'
  | 'CANCELLED'
  | 'REVOKED';

export interface SubscriptionDocument {
  _id: Types.ObjectId;
  subscriptionId: string;
  userId: Types.ObjectId;
  planId: UserPlan;
  planName: string;
  status: SubscriptionLifecycleStatus;
  startDate: Date | null;
  endDate: Date | null;
  activatedAt: Date | null;
  assignedBy: Types.ObjectId | null;
  assignedByEmail: string | null;
  paymentReference: string | null;
  autoRenew: boolean;
  cancelledAt: Date | null;
  cancellationReason: string | null;
  /** Cumulative number of monthly quota cycles allocated on this subscription record. */
  totalAllocatedMonths?: number;
  /** Number of idempotent quota allocations recorded against this subscription. */
  quotaAllocationCount?: number;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Canonical subscription record (one current record per user via unique `userId` index).
 * Historical changes are appended to `subscription_history`.
 */
const SubscriptionSchema = new Schema<SubscriptionDocument>(
  {
    subscriptionId: { type: String, required: true, unique: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    planId: { type: String, enum: ['free', 'pro', 'agency'], default: 'free', required: true },
    planName: { type: String, default: 'Free', required: true },
    status: {
      type: String,
      enum: ['PENDING', 'ACTIVE', 'EXPIRED', 'CANCELLED', 'REVOKED'],
      default: 'ACTIVE',
      required: true,
    },
    startDate: { type: Date, default: null },
    endDate: { type: Date, default: null },
    activatedAt: { type: Date, default: null },
    assignedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    assignedByEmail: { type: String, default: null },
    paymentReference: { type: String, default: null },
    autoRenew: { type: Boolean, default: false, required: true },
    cancelledAt: { type: Date, default: null },
    cancellationReason: { type: String, default: null },
    totalAllocatedMonths: { type: Number, default: 0 },
    quotaAllocationCount: { type: Number, default: 0 },
  },
  {
    collection: 'subscriptions',
    timestamps: true,
  }
);

SubscriptionSchema.index({ status: 1, endDate: 1 });
SubscriptionSchema.index({ endDate: 1 });
SubscriptionSchema.index({ paymentReference: 1 });

export const SubscriptionModel: Model<SubscriptionDocument> =
  (mongoose.models.Subscription as Model<SubscriptionDocument> | undefined) ??
  mongoose.model<SubscriptionDocument>('Subscription', SubscriptionSchema);
