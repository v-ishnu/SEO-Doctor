import mongoose, { Schema, type Model, type Types } from 'mongoose';
import type { BitcoinNetwork } from '@/lib/models/ManualPayment';
import type { CryptoNetworkKey } from '@/lib/security/cryptoAddress';

export const PAYMENT_SETTINGS_ID = 'bitcoin_manual';

export interface ManualCryptoAssetConfig {
  id: string;
  symbol: string;
  network: CryptoNetworkKey;
  networkLabel: string;
  receivingAddress: string;
  instructions: string;
  minConfirmations: number;
  enabled: boolean;
}

export interface BtcpayStoredSettings {
  serverUrl: string;
  storeId: string;
  network: 'testnet' | 'regtest';
  /** Encrypted at rest via AES-256-GCM (`src/lib/security/credentialCrypto.ts`). */
  apiKeyEncrypted: string;
  /** Encrypted at rest via AES-256-GCM. */
  webhookSecretEncrypted: string;
}

/**
 * Singleton admin-managed payment gateway settings (Manual Crypto + optional BTCPay Server).
 * NEVER stores wallet private keys, seed phrases, xprv keys, or plaintext API secrets.
 */
export interface PaymentSettingsDocument {
  _id: string;
  manualCryptoEnabled: boolean;
  btcpayEnabled: boolean;
  manualAssets: ManualCryptoAssetConfig[];
  btcpay: BtcpayStoredSettings;
  // Legacy top-level Bitcoin fields preserved for backwards compatibility.
  btcReceivingAddress: string;
  network: BitcoinNetwork;
  paymentInstructions: string;
  minConfirmations: number;
  quoteValidityMinutes: number;
  supportedCurrency: 'INR';
  updatedBy: Types.ObjectId | null;
  updatedByEmail: string | null;
  updatedAt: Date;
  createdAt: Date;
}

const ManualAssetSchema = new Schema<ManualCryptoAssetConfig>(
  {
    id: { type: String, required: true },
    symbol: { type: String, required: true },
    network: { type: String, required: true },
    networkLabel: { type: String, required: true },
    receivingAddress: { type: String, default: '' },
    instructions: { type: String, default: '' },
    minConfirmations: { type: Number, default: 1, min: 1, max: 64 },
    enabled: { type: Boolean, default: true },
  },
  { _id: false }
);

const PaymentSettingsSchema = new Schema<PaymentSettingsDocument>(
  {
    _id: { type: String, default: PAYMENT_SETTINGS_ID },
    manualCryptoEnabled: { type: Boolean, default: true, required: true },
    btcpayEnabled: { type: Boolean, default: false, required: true },
    manualAssets: { type: [ManualAssetSchema], default: [] },
    btcpay: {
      serverUrl: { type: String, default: '' },
      storeId: { type: String, default: '' },
      network: { type: String, enum: ['testnet', 'regtest'], default: 'testnet' },
      apiKeyEncrypted: { type: String, default: '' },
      webhookSecretEncrypted: { type: String, default: '' },
    },
    btcReceivingAddress: { type: String, default: '' },
    network: {
      type: String,
      enum: ['mainnet', 'testnet', 'regtest'],
      default: 'mainnet',
      required: true,
    },
    paymentInstructions: {
      type: String,
      default:
        'Send the exact crypto amount shown above on the specified network. After sending, submit your Transaction ID (TXID) and a payment screenshot for manual admin verification.',
    },
    minConfirmations: { type: Number, default: 1, min: 1, max: 64, required: true },
    quoteValidityMinutes: { type: Number, default: 30, min: 5, max: 1440, required: true },
    supportedCurrency: { type: String, enum: ['INR'], default: 'INR', required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    updatedByEmail: { type: String, default: null },
  },
  {
    collection: 'payment_settings',
    timestamps: true,
  }
);

export const PaymentSettingsModel: Model<PaymentSettingsDocument> =
  (mongoose.models.PaymentSettings as Model<PaymentSettingsDocument> | undefined) ??
  mongoose.model<PaymentSettingsDocument>('PaymentSettings', PaymentSettingsSchema);
