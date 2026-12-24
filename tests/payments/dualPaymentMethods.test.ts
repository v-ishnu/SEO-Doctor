import crypto from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PaymentSettingsDocument } from '@/lib/models/PaymentSettings';
import {
  decryptCredential,
  encryptCredential,
} from '@/lib/security/credentialCrypto';
import {
  buildCryptoPaymentUri,
  getCryptoExplorerTxUrl,
  normalizeCryptoTxid,
  validateCryptoAddress,
} from '@/lib/security/cryptoAddress';
import {
  clearCryptoRateCache,
  getInrToCryptoQuote,
} from '@/lib/services/cryptoRates';
import { getEnabledManualAssets, resolveBtcpayConfig } from '@/lib/services/paymentConfig';
import { classifyBtcpayInvoiceState, extractBtcPaymentDetails } from '@/lib/services/paymentReconcile';
import { evaluateSubscriptionState } from '@/lib/services/subscriptions';

const mockSettingsState = vi.hoisted(() => ({
  doc: null as PaymentSettingsDocument | null,
  exists: false,
}));

vi.mock('@/lib/models/PaymentSettings', () => ({
  PAYMENT_SETTINGS_ID: 'bitcoin_manual',
  PaymentSettingsModel: {
    findById: vi.fn(() => ({
      lean: vi.fn(async () => mockSettingsState.doc),
    })),
    exists: vi.fn(async () => (mockSettingsState.exists ? { _id: 'bitcoin_manual' } : null)),
  },
}));

function makeSettings(overrides: Partial<PaymentSettingsDocument> = {}): PaymentSettingsDocument {
  return {
    _id: 'bitcoin_manual',
    manualCryptoEnabled: true,
    btcpayEnabled: false,
    manualAssets: [
      {
        id: 'btc-main',
        symbol: 'BTC',
        network: 'bitcoin-mainnet',
        networkLabel: 'Bitcoin Mainnet (BTC)',
        receivingAddress: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
        instructions: 'Send exact BTC.',
        minConfirmations: 1,
        enabled: true,
      },
      {
        id: 'usdt-trc20',
        symbol: 'USDT',
        network: 'trc20',
        networkLabel: 'TRC20 (Tron)',
        receivingAddress: 'TNPeeaaFB7K9cmo4uQpcU32zGK8G1NYqeL',
        instructions: 'Send exact USDT on TRC20.',
        minConfirmations: 1,
        enabled: true,
      },
      {
        id: 'usdt-bep20-off',
        symbol: 'USDT',
        network: 'bep20',
        networkLabel: 'BEP20 (BNB Smart Chain)',
        receivingAddress: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
        instructions: '',
        minConfirmations: 3,
        enabled: false,
      },
    ],
    btcpay: {
      serverUrl: 'https://testnet.demo.btcpayserver.org',
      storeId: 'STORE123',
      network: 'testnet',
      apiKeyEncrypted: '',
      webhookSecretEncrypted: '',
    },
    btcReceivingAddress: '',
    network: 'mainnet',
    paymentInstructions: 'Default instructions for crypto payments.',
    minConfirmations: 1,
    quoteValidityMinutes: 30,
    supportedCurrency: 'INR',
    updatedBy: null,
    updatedByEmail: null,
    createdAt: new Date('2026-12-24T00:00:00.000Z'),
    updatedAt: new Date('2026-12-24T00:00:00.000Z'),
    ...overrides,
  };
}

describe('Dual Payment Methods: Manual Crypto + Optional BTCPay Server', () => {
  beforeEach(() => {
    clearCryptoRateCache();
    mockSettingsState.doc = null;
    mockSettingsState.exists = false;
    process.env.CREDENTIALS_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
  });

  it('encrypts and decrypts BTCPay credentials with AES-256-GCM and detects tampering', () => {
    const secret = 'btcpay_api_key_super_secret_value';
    const ct1 = encryptCredential(secret);
    const ct2 = encryptCredential(secret);

    expect(ct1.startsWith('enc:v1:')).toBe(true);
    expect(ct1).not.toBe(ct2); // Random IV per encryption
    expect(ct1).not.toContain(secret);
    expect(decryptCredential(ct1)).toBe(secret);

    // Tampered ciphertext must fail closed and return empty string
    const parts = ct1.split(':');
    parts[4] = Buffer.from('00000000000000000000000000000000', 'hex').toString('base64');
    expect(decryptCredential(parts.join(':'))).toBe('');
  });

  it('validates multi-chain receiving addresses, TXIDs, explorer URLs, and payment URIs', () => {
    // Bitcoin
    expect(
      validateCryptoAddress('bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4', 'bitcoin-mainnet').valid
    ).toBe(true);
    expect(
      validateCryptoAddress('abandon abandon abandon abandon', 'bitcoin-mainnet').valid
    ).toBe(false);

    // Tron TRC20
    expect(validateCryptoAddress('TNPeeaaFB7K9cmo4uQpcU32zGK8G1NYqeL', 'trc20').valid).toBe(true);
    expect(validateCryptoAddress('0x71C7656EC7ab88b098defB751B7401B5f6d8976F', 'trc20').valid).toBe(
      false
    );

    // EVM (BEP20 / ERC20 / Polygon)
    for (const net of ['bep20', 'erc20', 'polygon'] as const) {
      const ok = validateCryptoAddress('0x71C7656EC7ab88b098defB751B7401B5f6d8976F', net);
      expect(ok.valid).toBe(true);
      expect(ok.normalized).toBe('0x71c7656ec7ab88b098defb751b7401b5f6d8976f');
    }

    // TXIDs and Explorer URLs
    const hex64 = 'a'.repeat(64);
    expect(normalizeCryptoTxid(hex64, 'bitcoin-mainnet')).toBe(hex64);
    expect(normalizeCryptoTxid(hex64, 'trc20')).toBe(hex64);
    expect(normalizeCryptoTxid(hex64, 'bep20')).toBe(`0x${hex64}`);
    expect(normalizeCryptoTxid(`0x${hex64}`, 'polygon')).toBe(`0x${hex64}`);
    expect(normalizeCryptoTxid('not-a-txid', 'erc20')).toBeNull();

    expect(getCryptoExplorerTxUrl(hex64, 'bitcoin-mainnet')).toContain('mempool.space/tx/');
    expect(getCryptoExplorerTxUrl(hex64, 'trc20')).toContain('tronscan.org/#/transaction/');
    expect(getCryptoExplorerTxUrl(`0x${hex64}`, 'bep20')).toContain('bscscan.com/tx/0x');
    expect(getCryptoExplorerTxUrl(`0x${hex64}`, 'erc20')).toContain('etherscan.io/tx/0x');
    expect(getCryptoExplorerTxUrl(`0x${hex64}`, 'polygon')).toContain('polygonscan.com/tx/0x');

    // Payment URIs: BIP-21 for BTC, raw address for Tron/EVM
    const btcUri = buildCryptoPaymentUri({
      symbol: 'BTC',
      network: 'bitcoin-mainnet',
      address: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
      amount: '0.00004000',
      reference: 'SEOD-20261224-ABCD',
    });
    expect(btcUri.startsWith('bitcoin:bc1q')).toBe(true);
    expect(btcUri).toContain('amount=0.00004000');

    expect(
      buildCryptoPaymentUri({
        symbol: 'USDT',
        network: 'trc20',
        address: 'TNPeeaaFB7K9cmo4uQpcU32zGK8G1NYqeL',
        amount: '3.45',
        reference: 'SEOD-20261224-ABCD',
      })
    ).toBe('TNPeeaaFB7K9cmo4uQpcU32zGK8G1NYqeL');
  });

  it('computes INR → USD → Crypto via CoinGecko with Coinbase fallback and never fabricates rates', async () => {
    const cgFetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({ tether: { inr: 86, usd: 1 } }),
    })) as unknown as typeof fetch;

    const usdt = await getInrToCryptoQuote({
      amountInr: 299,
      symbol: 'USDT',
      fetchImpl: cgFetch,
      bypassCache: true,
    });
    expect(usdt.source).toBe('coingecko');
    expect(usdt.inrPerUsd).toBe(86);
    expect(usdt.usdAmount).toBeCloseTo(3.48, 2);
    expect(usdt.cryptoAmount).toBe('3.48');

    // CoinGecko fails -> falls back cleanly to Coinbase
    const fallbackFetch = vi.fn(async (url: string | URL | Request) => {
      const s = String(url);
      if (s.includes('coingecko')) return { ok: false, json: async () => ({}) };
      if (s.includes('BTC-INR')) return { ok: true, json: async () => ({ data: { amount: '8600000' } }) };
      return { ok: true, json: async () => ({ data: { amount: '100000' } }) };
    }) as unknown as typeof fetch;

    const btc = await getInrToCryptoQuote({
      amountInr: 299,
      symbol: 'BTC',
      fetchImpl: fallbackFetch,
      bypassCache: true,
    });
    expect(btc.source).toBe('coinbase');
    expect(btc.inrPerUsd).toBe(86);
    expect(btc.cryptoAmount).toBe((299 / 8600000).toFixed(8));

    // All providers fail -> throws instead of inventing a rate
    const failFetch = vi.fn(async () => ({ ok: false, json: async () => ({}) })) as unknown as typeof fetch;
    await expect(
      getInrToCryptoQuote({
        amountInr: 299,
        symbol: 'ETH',
        fetchImpl: failFetch,
        bypassCache: true,
      })
    ).rejects.toThrow(/temporarily unavailable/i);
  });

  it('supports all 4 combinations of Manual Crypto and BTCPay Server independently', async () => {
    const encApiKey = encryptCredential('db_api_key');
    const encWhSecret = encryptCredential('db_webhook_secret');

    // 1. Manual enabled, BTCPay disabled
    mockSettingsState.exists = true;
    mockSettingsState.doc = makeSettings({
      manualCryptoEnabled: true,
      btcpayEnabled: false,
      btcpay: {
        serverUrl: 'https://testnet.demo.btcpayserver.org',
        storeId: 'STORE123',
        network: 'testnet',
        apiKeyEncrypted: encApiKey,
        webhookSecretEncrypted: encWhSecret,
      },
    });
    expect(getEnabledManualAssets(mockSettingsState.doc).map((a) => a.id)).toEqual([
      'btc-main',
      'usdt-trc20',
    ]);
    expect(await resolveBtcpayConfig()).toMatchObject({
      enabled: false,
      configured: false,
      config: null,
    });

    // 2. BTCPay enabled, Manual disabled
    mockSettingsState.doc = makeSettings({
      manualCryptoEnabled: false,
      btcpayEnabled: true,
      btcpay: {
        serverUrl: 'https://testnet.demo.btcpayserver.org',
        storeId: 'STORE123',
        network: 'testnet',
        apiKeyEncrypted: encApiKey,
        webhookSecretEncrypted: encWhSecret,
      },
    });
    expect(getEnabledManualAssets(mockSettingsState.doc)).toEqual([]);
    const btcOnly = await resolveBtcpayConfig();
    expect(btcOnly.enabled).toBe(true);
    expect(btcOnly.configured).toBe(true);
    expect(btcOnly.source).toBe('db');
    expect(btcOnly.config?.apiKey).toBe('db_api_key');
    expect(btcOnly.config?.webhookSecret).toBe('db_webhook_secret');

    // 3. Both enabled
    mockSettingsState.doc = makeSettings({
      manualCryptoEnabled: true,
      btcpayEnabled: true,
      btcpay: {
        serverUrl: 'https://testnet.demo.btcpayserver.org',
        storeId: 'STORE123',
        network: 'testnet',
        apiKeyEncrypted: encApiKey,
        webhookSecretEncrypted: encWhSecret,
      },
    });
    expect(getEnabledManualAssets(mockSettingsState.doc)).toHaveLength(2);
    expect((await resolveBtcpayConfig()).configured).toBe(true);

    // 4. Both disabled
    mockSettingsState.doc = makeSettings({
      manualCryptoEnabled: false,
      btcpayEnabled: false,
    });
    expect(getEnabledManualAssets(mockSettingsState.doc)).toEqual([]);
    expect((await resolveBtcpayConfig()).enabled).toBe(false);
  });

  it('classifies BTCPay settled/expired/invalid invoices and evaluates subscription lifecycle accurately', () => {
    const amounts = extractBtcPaymentDetails([
      { paymentMethodId: 'BTC-CHAIN', cryptoCode: 'BTC', amount: '0.00004000', totalPaid: '0.00004000', rate: '7500000' },
    ]);
    expect(
      classifyBtcpayInvoiceState({ invoice: { status: 'Settled', additionalStatus: 'None' }, amounts })
    ).toMatchObject({ status: 'settled', shouldActivate: true });

    expect(
      classifyBtcpayInvoiceState({ invoice: { status: 'Invalid', additionalStatus: 'None' }, amounts: extractBtcPaymentDetails([]) })
    ).toMatchObject({ status: 'invalid', shouldActivate: false });

    const now = new Date('2026-12-24T00:00:00.000Z');
    const active = evaluateSubscriptionState(
      {
        userId: 'u1',
        planId: 'pro',
        status: 'ACTIVE',
        startDate: new Date('2026-12-01T00:00:00.000Z'),
        endDate: new Date('2027-01-15T00:00:00.000Z'),
        paymentReference: 'inv_123',
      },
      now
    );
    expect(active.effectivePlan).toBe('pro');
    expect(active.status).toBe('ACTIVE');

    const expired = evaluateSubscriptionState(
      {
        userId: 'u1',
        planId: 'pro',
        status: 'ACTIVE',
        startDate: new Date('2026-11-01T00:00:00.000Z'),
        endDate: new Date('2026-12-24T00:00:00.000Z'),
      },
      now
    );
    expect(expired.effectivePlan).toBe('free');
    expect(expired.status).toBe('EXPIRED');
  });
});
