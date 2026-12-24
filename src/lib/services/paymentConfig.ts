import { getEnv } from '@/lib/env';
import {
  PAYMENT_SETTINGS_ID,
  PaymentSettingsModel,
  type ManualCryptoAssetConfig,
  type PaymentSettingsDocument,
} from '@/lib/models/PaymentSettings';
import { decryptCredential } from '@/lib/security/credentialCrypto';
import {
  SUPPORTED_CRYPTO_NETWORKS,
  validateCryptoAddress,
  type CryptoNetworkKey,
} from '@/lib/security/cryptoAddress';
import { getBtcpayConfig, type BtcpayConfig } from '@/lib/services/btcpay';

export async function loadRawPaymentSettings(): Promise<PaymentSettingsDocument> {
  const existing = await PaymentSettingsModel.findById(PAYMENT_SETTINGS_ID).lean();
  if (existing) {
    return existing;
  }
  return {
    _id: PAYMENT_SETTINGS_ID,
    manualCryptoEnabled: true,
    btcpayEnabled: false,
    manualAssets: [],
    btcpay: {
      serverUrl: '',
      storeId: '',
      network: 'testnet',
      apiKeyEncrypted: '',
      webhookSecretEncrypted: '',
    },
    btcReceivingAddress: '',
    network: 'mainnet',
    paymentInstructions:
      'Send the exact crypto amount shown above on the specified network. After sending, submit your Transaction ID (TXID) and a payment screenshot for manual admin verification.',
    minConfirmations: 1,
    quoteValidityMinutes: 30,
    supportedCurrency: 'INR',
    updatedBy: null,
    updatedByEmail: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

/**
 * Returns the effective list of enabled & properly configured manual crypto assets.
 * Falls back cleanly to the legacy top-level BTC address if `manualAssets` is empty.
 */
export function getEnabledManualAssets(settings: PaymentSettingsDocument): ManualCryptoAssetConfig[] {
  if (!settings.manualCryptoEnabled) return [];

  const fromList = (settings.manualAssets ?? []).filter((asset) => {
    if (!asset.enabled) return false;
    return validateCryptoAddress(asset.receivingAddress, asset.network).valid;
  });

  if (fromList.length > 0) return fromList;

  // Backwards compatibility with single BTC wallet settings saved earlier.
  if (settings.btcReceivingAddress) {
    const netKey: CryptoNetworkKey =
      settings.network === 'testnet'
        ? 'bitcoin-testnet'
        : settings.network === 'regtest'
          ? 'bitcoin-regtest'
          : 'bitcoin-mainnet';
    if (validateCryptoAddress(settings.btcReceivingAddress, netKey).valid) {
      return [
        {
          id: netKey,
          symbol: 'BTC',
          network: netKey,
          networkLabel: SUPPORTED_CRYPTO_NETWORKS[netKey].label,
          receivingAddress: settings.btcReceivingAddress,
          instructions: settings.paymentInstructions,
          minConfirmations: settings.minConfirmations,
          enabled: true,
        },
      ];
    }
  }

  return [];
}

/**
 * Resolves BTCPay Server configuration from encrypted DB settings (when enabled & complete),
 * or from environment variables if explicitly enabled in DB settings (or fallback when no DB override).
 * Returns `null` when BTCPay is disabled or unconfigured so Manual Crypto is never impacted.
 */
export async function resolveBtcpayConfig(): Promise<{
  enabled: boolean;
  configured: boolean;
  config: BtcpayConfig | null;
  source: 'db' | 'env' | 'none';
}> {
  const settings = await loadRawPaymentSettings();
  const hasDbDoc = Boolean(await PaymentSettingsModel.exists({ _id: PAYMENT_SETTINGS_ID }));

  if (hasDbDoc && !settings.btcpayEnabled) {
    return { enabled: false, configured: false, config: null, source: 'none' };
  }

  // Prefer encrypted DB settings when admin configured them.
  const dbUrl = settings.btcpay?.serverUrl?.trim().replace(/\/+$/, '') ?? '';
  const dbStore = settings.btcpay?.storeId?.trim() ?? '';
  const dbApiKey = decryptCredential(settings.btcpay?.apiKeyEncrypted);
  const dbWebhookSecret = decryptCredential(settings.btcpay?.webhookSecretEncrypted);

  if (dbUrl && dbStore && dbApiKey && /^https?:\/\//i.test(dbUrl)) {
    const env = getEnv();
    return {
      enabled: settings.btcpayEnabled,
      configured: true,
      config: {
        network: settings.btcpay.network === 'regtest' ? 'regtest' : 'testnet',
        baseUrl: dbUrl,
        storeId: dbStore,
        apiKey: dbApiKey,
        webhookSecret: dbWebhookSecret,
        expirationMinutes: env.BTCPAY_INVOICE_EXPIRATION_MINUTES,
        timeoutMs: env.BTCPAY_TIMEOUT_MS,
      },
      source: 'db',
    };
  }

  // Fall back to env vars only if BTCPay is enabled in DB (or no DB override exists yet).
  try {
    const envCfg = getBtcpayConfig(getEnv());
    return {
      enabled: hasDbDoc ? settings.btcpayEnabled : true,
      configured: true,
      config: envCfg,
      source: 'env',
    };
  } catch {
    return {
      enabled: hasDbDoc ? settings.btcpayEnabled : false,
      configured: false,
      config: null,
      source: 'none',
    };
  }
}
