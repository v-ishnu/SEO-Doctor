import mongoose, { Schema, type Model, type Types } from 'mongoose';
import type { PaidPlan, PassDuration } from '@/lib/plans';

export type PaymentStatus =
  | 'pending'
  | 'processing'
  | 'settled'
  | 'expired'
  | 'invalid'
  | 'underpaid'
  | 'needs_review'
  | 'rejected';

export type PaymentNetwork = 'regtest' | 'testnet';

export interface PaymentDocument {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  invoiceId: string;
  btcpayStoreId: string;
  network: PaymentNetwork;
  plan: PaidPlan;
  duration: PassDuration;
  durationDays: number;
  amountInr: number;
  currency: 'INR';
  expectedBtc: string | null;
  amountBtc: string | null;
  exchangeRateInrPerBtc: number | null;
  status: PaymentStatus;
  btcpayStatus: string | null;
  additionalStatus: string | null;
  paidLate: boolean;
  paidOver: boolean;
  paidPartial: boolean;
  activated: boolean;
  activatedAt: Date | null;
  periodStart: Date | null;
  periodEnd: Date | null;
  reviewReason: string | null;
  reviewedAt: Date | null;
  reviewNote: string | null;
  processedEventIds: string[];
  checkoutUrl: string | null;
  expiresAt: Date | null;
  settledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const PaymentSchema = new Schema<PaymentDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    invoiceId: { type: String, required: true, unique: true },
    btcpayStoreId: { type: String, required: true },
    network: { type: String, enum: ['regtest', 'testnet'], required: true },
    plan: { type: String, enum: ['pro', 'agency'], required: true },
    duration: { type: String, enum: ['30d', '1y'], required: true },
    durationDays: { type: Number, required: true },
    amountInr: { type: Number, required: true },
    currency: { type: String, enum: ['INR'], default: 'INR', required: true },
    expectedBtc: { type: String, default: null },
    amountBtc: { type: String, default: null },
    exchangeRateInrPerBtc: { type: Number, default: null },
    status: {
      type: String,
      enum: [
        'pending',
        'processing',
        'settled',
        'expired',
        'invalid',
        'underpaid',
        'needs_review',
        'rejected',
      ],
      default: 'pending',
      required: true,
    },
    btcpayStatus: { type: String, default: null },
    additionalStatus: { type: String, default: null },
    paidLate: { type: Boolean, default: false, required: true },
    paidOver: { type: Boolean, default: false, required: true },
    paidPartial: { type: Boolean, default: false, required: true },
    activated: { type: Boolean, default: false, required: true },
    activatedAt: { type: Date, default: null },
    periodStart: { type: Date, default: null },
    periodEnd: { type: Date, default: null },
    reviewReason: { type: String, default: null },
    reviewedAt: { type: Date, default: null },
    reviewNote: { type: String, default: null },
    processedEventIds: { type: [String], default: [] },
    checkoutUrl: { type: String, default: null },
    expiresAt: { type: Date, default: null },
    settledAt: { type: Date, default: null },
  },
  {
    collection: 'payments',
    timestamps: true,
  }
);

PaymentSchema.index({ userId: 1, createdAt: -1 });
PaymentSchema.index({ userId: 1, status: 1, expiresAt: 1 });
PaymentSchema.index({ status: 1, createdAt: -1 });

export const PaymentModel: Model<PaymentDocument> =
  (mongoose.models.Payment as Model<PaymentDocument> | undefined) ??
  mongoose.model<PaymentDocument>('Payment', PaymentSchema);
