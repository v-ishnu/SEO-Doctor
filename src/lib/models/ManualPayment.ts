import mongoose, { Schema, type Model, type Types } from 'mongoose';
import type { PaidPlan, PassDuration } from '@/lib/plans';

export type ManualPaymentStatus =
  | 'awaiting_payment'
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'expired';

export type BitcoinNetwork = 'mainnet' | 'testnet' | 'regtest';

export interface ManualPaymentDocument {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  subscriptionPlanId: PaidPlan;
  duration: PassDuration;
  durationDays: number;
  paymentReference: string;
  paymentMethod: 'manual_btc' | 'manual_crypto';
  paymentCurrency: 'INR';
  /** Crypto asset symbol (e.g. BTC, USDT, USDC, ETH). */
  cryptoAsset?: string;
  /** Multi-chain network key (e.g. bitcoin-mainnet, trc20, bep20, erc20, polygon). */
  networkKey?: string;
  networkLabel?: string;
  assetConfigId?: string | null;
  network: BitcoinNetwork | string;
  /** Expected fiat price locked at quote creation time (server config only). */
  expectedAmountInr: number;
  /** USD equivalent at quote creation time (INR → USD → Crypto). */
  usdEquivalent?: number | null;
  inrPerUsdRate?: number | null;
  /** Expected crypto amount locked at quote creation time (e.g. "0.00038120" or "3.45"). */
  expectedAmountBtc: string;
  /** Submitted BTC amount entered by the customer after sending. */
  submittedAmountBtc: string | null;
  /** Locked BTC/INR exchange rate used for this payment request. */
  exchangeRateInrPerBtc: number;
  exchangeRateSource: string;
  quoteTimestamp: Date;
  quoteExpiresAt: Date;
  btcReceivingAddress: string;
  minConfirmations: number;
  /** Lowercased 64-hex Bitcoin TXID. Unique when present across all payments. */
  transactionId: string | null;
  /** Internal stored filename (never a public URL). */
  screenshotFilename: string | null;
  screenshotMimeType: string | null;
  screenshotSizeBytes: number | null;
  customerNotes: string | null;
  status: ManualPaymentStatus;
  rejectionReason: string | null;
  adminNote: string | null;
  submittedAt: Date | null;
  verifiedBy: Types.ObjectId | null;
  verifiedByEmail: string | null;
  verifiedAt: Date | null;
  /** Populated only when an admin explicitly assigns a subscription for this payment. */
  subscriptionAssigned: boolean;
  subscriptionStartDate: Date | null;
  subscriptionEndDate: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const ManualPaymentSchema = new Schema<ManualPaymentDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    subscriptionPlanId: { type: String, enum: ['pro', 'agency'], required: true },
    duration: { type: String, enum: ['30d', '1y'], required: true },
    durationDays: { type: Number, required: true },
    paymentReference: { type: String, required: true, unique: true },
    paymentMethod: {
      type: String,
      enum: ['manual_btc', 'manual_crypto'],
      default: 'manual_crypto',
      required: true,
    },
    paymentCurrency: { type: String, enum: ['INR'], default: 'INR', required: true },
    cryptoAsset: { type: String, default: 'BTC' },
    networkKey: { type: String, default: 'bitcoin-mainnet' },
    networkLabel: { type: String, default: 'Bitcoin Mainnet (BTC)' },
    assetConfigId: { type: String, default: null },
    network: { type: String, required: true },
    expectedAmountInr: { type: Number, required: true },
    usdEquivalent: { type: Number, default: null },
    inrPerUsdRate: { type: Number, default: null },
    expectedAmountBtc: { type: String, required: true },
    submittedAmountBtc: { type: String, default: null },
    exchangeRateInrPerBtc: { type: Number, required: true },
    exchangeRateSource: { type: String, required: true },
    quoteTimestamp: { type: Date, required: true },
    quoteExpiresAt: { type: Date, required: true },
    btcReceivingAddress: { type: String, required: true },
    minConfirmations: { type: Number, default: 1, required: true },
    transactionId: { type: String, default: null },
    screenshotFilename: { type: String, default: null },
    screenshotMimeType: { type: String, default: null },
    screenshotSizeBytes: { type: Number, default: null },
    customerNotes: { type: String, default: null },
    status: {
      type: String,
      enum: ['awaiting_payment', 'pending', 'approved', 'rejected', 'expired'],
      default: 'awaiting_payment',
      required: true,
    },
    rejectionReason: { type: String, default: null },
    adminNote: { type: String, default: null },
    submittedAt: { type: Date, default: null },
    verifiedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    verifiedByEmail: { type: String, default: null },
    verifiedAt: { type: Date, default: null },
    subscriptionAssigned: { type: Boolean, default: false, required: true },
    subscriptionStartDate: { type: Date, default: null },
    subscriptionEndDate: { type: Date, default: null },
  },
  {
    collection: 'manual_payments',
    timestamps: true,
  }
);

ManualPaymentSchema.index({ userId: 1, createdAt: -1 });
ManualPaymentSchema.index({ status: 1, createdAt: -1 });
ManualPaymentSchema.index({ quoteExpiresAt: 1 });
// Prevent the same Bitcoin TXID from being submitted or approved across multiple requests.
ManualPaymentSchema.index(
  { transactionId: 1 },
  {
    unique: true,
    partialFilterExpression: { transactionId: { $type: 'string' } },
  }
);

export const ManualPaymentModel: Model<ManualPaymentDocument> =
  (mongoose.models.ManualPayment as Model<ManualPaymentDocument> | undefined) ??
  mongoose.model<ManualPaymentDocument>('ManualPayment', ManualPaymentSchema);
