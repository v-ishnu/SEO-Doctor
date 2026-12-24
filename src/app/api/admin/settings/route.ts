import mongoose from 'mongoose';
import { NextRequest, NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { z } from 'zod';
import { connectToDatabase } from '@/lib/db/mongoose';
import { AdminAuditLogModel } from '@/lib/models/AdminAuditLog';
import {
  PAYMENT_SETTINGS_ID,
  PaymentSettingsModel,
  type ManualCryptoAssetConfig,
} from '@/lib/models/PaymentSettings';
import { requireAdminUser } from '@/lib/security/adminAuth';
import { validateBitcoinAddress } from '@/lib/security/bitcoinAddress';
import { encryptCredential } from '@/lib/security/credentialCrypto';
import {
  SUPPORTED_CRYPTO_NETWORKS,
  validateCryptoAddress,
  type CryptoNetworkKey,
} from '@/lib/security/cryptoAddress';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { getPaymentSettings } from '@/lib/services/manualPayments';
import { resolveBtcpayConfig } from '@/lib/services/paymentConfig';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NETWORK_KEYS = [
  'bitcoin-mainnet',
  'bitcoin-testnet',
  'bitcoin-regtest',
  'trc20',
  'bep20',
  'erc20',
  'polygon',
] as const;

const ManualAssetInputSchema = z.object({
  id: z.string().trim().min(1).max(80),
  symbol: z
    .string()
    .trim()
    .min(2)
    .max(12)
    .transform((s) => s.toUpperCase()),
  network: z.enum(NETWORK_KEYS),
  networkLabel: z.string().trim().max(80).optional(),
  receivingAddress: z.string().trim().max(200),
  instructions: z.string().trim().max(2000).optional(),
  minConfirmations: z.number().int().min(1).max(64).default(1),
  enabled: z.boolean().default(true),
});

const SettingsSchema = z.object({
  manualCryptoEnabled: z.boolean().optional(),
  btcpayEnabled: z.boolean().optional(),
  manualAssets: z.array(ManualAssetInputSchema).max(20).optional(),
  btcpay: z
    .object({
      serverUrl: z.string().trim().max(300),
      storeId: z.string().trim().max(120),
      network: z.enum(['testnet', 'regtest']).default('testnet'),
      /** Omit or leave blank to keep the existing encrypted value. */
      apiKey: z.string().trim().max(500).optional(),
      webhookSecret: z.string().trim().max(500).optional(),
    })
    .optional(),
  // Legacy top-level BTC fields remain optional for backwards compatibility.
  btcReceivingAddress: z.string().trim().max(200).optional(),
  network: z.enum(['mainnet', 'testnet', 'regtest']).optional(),
  paymentInstructions: z.string().trim().min(10).max(2000),
  minConfirmations: z.number().int().min(1).max(64),
  quoteValidityMinutes: z.number().int().min(5).max(1440),
});

async function buildAdminSettingsResponse() {
  const [settings, btcpayResolved, auditLogs] = await Promise.all([
    getPaymentSettings(),
    resolveBtcpayConfig(),
    AdminAuditLogModel.find({ targetType: 'settings' })
      .sort({ createdAt: -1 })
      .limit(20)
      .lean(),
  ]);

  let qrPreviewDataUrl: string | null = null;
  if (
    settings.btcReceivingAddress &&
    validateBitcoinAddress(settings.btcReceivingAddress, settings.network).valid
  ) {
    qrPreviewDataUrl = await QRCode.toDataURL(`bitcoin:${settings.btcReceivingAddress}`, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 180,
      color: { dark: '#0A0A0A', light: '#FFFFFF' },
    });
  }

  // Build QR previews for configured manual assets without exposing secrets.
  const manualAssets = await Promise.all(
    (settings.manualAssets ?? []).map(async (asset) => {
      let qrDataUrl: string | null = null;
      if (asset.receivingAddress && validateCryptoAddress(asset.receivingAddress, asset.network).valid) {
        const uri =
          SUPPORTED_CRYPTO_NETWORKS[asset.network]?.family === 'bitcoin'
            ? `bitcoin:${asset.receivingAddress}`
            : asset.receivingAddress;
        qrDataUrl = await QRCode.toDataURL(uri, {
          errorCorrectionLevel: 'M',
          margin: 2,
          width: 140,
          color: { dark: '#0A0A0A', light: '#FFFFFF' },
        });
      }
      return {
        ...asset,
        networkLabel:
          asset.networkLabel || SUPPORTED_CRYPTO_NETWORKS[asset.network]?.label || asset.network,
        qrDataUrl,
      };
    })
  );

  return {
    settings: {
      manualCryptoEnabled: settings.manualCryptoEnabled ?? true,
      btcpayEnabled: settings.btcpayEnabled ?? false,
      manualAssets,
      btcpay: {
        serverUrl: settings.btcpay?.serverUrl ?? '',
        storeId: settings.btcpay?.storeId ?? '',
        network: settings.btcpay?.network === 'regtest' ? 'regtest' : 'testnet',
        hasApiKey: Boolean(settings.btcpay?.apiKeyEncrypted),
        hasWebhookSecret: Boolean(settings.btcpay?.webhookSecretEncrypted),
        resolvedSource: btcpayResolved.source,
        resolvedConfigured: btcpayResolved.configured,
      },
      btcReceivingAddress: settings.btcReceivingAddress,
      network: settings.network,
      paymentInstructions: settings.paymentInstructions,
      minConfirmations: settings.minConfirmations,
      quoteValidityMinutes: settings.quoteValidityMinutes,
      supportedCurrency: settings.supportedCurrency,
      updatedByEmail: settings.updatedByEmail,
      updatedAt: settings.updatedAt.toISOString(),
      qrPreviewDataUrl,
    },
    auditLogs: auditLogs.map((l) => ({
      id: l._id.toString(),
      actorEmail: l.actorEmail,
      action: l.action,
      details: l.details,
      createdAt: l.createdAt.toISOString(),
    })),
  };
}

export async function GET(): Promise<NextResponse> {
  const auth = await requireAdminUser();
  if (!auth.ok) return auth.response;

  await connectToDatabase();
  const payload = await buildAdminSettingsResponse();
  return NextResponse.json(payload, { headers: { 'Cache-Control': 'no-store' } });
}

export async function PUT(req: NextRequest): Promise<NextResponse> {
  const originCheck = isSameOriginRequest(req);
  if (!originCheck.allowed) {
    return NextResponse.json({ error: originCheck.reason }, { status: 403 });
  }

  const auth = await requireAdminUser();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const parsed = SettingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid payment settings.' },
      { status: 400 }
    );
  }

  await connectToDatabase();
  const previous = await PaymentSettingsModel.findById(PAYMENT_SETTINGS_ID).lean();
  const data = parsed.data;

  // Validate multi-asset manual crypto entries.
  const normalizedAssets: ManualCryptoAssetConfig[] = [];
  const seenIds = new Set<string>();
  for (const raw of data.manualAssets ?? previous?.manualAssets ?? []) {
    const id = raw.id.trim();
    if (seenIds.has(id)) {
      return NextResponse.json(
        { error: `Duplicate asset configuration id "${id}".` },
        { status: 400 }
      );
    }
    seenIds.add(id);

    const netKey = raw.network as CryptoNetworkKey;
    const label = raw.networkLabel?.trim() || SUPPORTED_CRYPTO_NETWORKS[netKey].label;
    let addr = raw.receivingAddress.trim();

    if (raw.enabled) {
      const check = validateCryptoAddress(addr, netKey);
      if (!check.valid || !check.normalized) {
        return NextResponse.json(
          { error: `${raw.symbol} (${label}): ${check.reason ?? 'Invalid receiving address.'}` },
          { status: 400 }
        );
      }
      addr = check.normalized;
    } else if (addr) {
      const check = validateCryptoAddress(addr, netKey);
      if (!check.valid || !check.normalized) {
        return NextResponse.json(
          { error: `${raw.symbol} (${label}): ${check.reason ?? 'Invalid receiving address.'}` },
          { status: 400 }
        );
      }
      addr = check.normalized;
    }

    normalizedAssets.push({
      id,
      symbol: raw.symbol.toUpperCase(),
      network: netKey,
      networkLabel: label,
      receivingAddress: addr,
      instructions: raw.instructions?.trim() || '',
      minConfirmations: raw.minConfirmations,
      enabled: raw.enabled,
    });
  }

  // Validate BTCPay URL if provided and encrypt any newly supplied credentials.
  const prevBtcpay = previous?.btcpay ?? {
    serverUrl: '',
    storeId: '',
    network: 'testnet' as const,
    apiKeyEncrypted: '',
    webhookSecretEncrypted: '',
  };

  let nextServerUrl = prevBtcpay.serverUrl;
  let nextStoreId = prevBtcpay.storeId;
  let nextBtcpayNetwork: 'testnet' | 'regtest' = prevBtcpay.network === 'regtest' ? 'regtest' : 'testnet';
  let nextApiKeyEnc = prevBtcpay.apiKeyEncrypted;
  let nextWebhookEnc = prevBtcpay.webhookSecretEncrypted;
  let btcpayApiKeyRotated = false;
  let btcpayWebhookRotated = false;

  if (data.btcpay) {
    nextServerUrl = data.btcpay.serverUrl.trim().replace(/\/+$/, '');
    if (nextServerUrl && !/^https?:\/\//i.test(nextServerUrl)) {
      return NextResponse.json(
        { error: 'BTCPay Server URL must start with https:// or http://.' },
        { status: 400 }
      );
    }
    nextStoreId = data.btcpay.storeId.trim();
    nextBtcpayNetwork = data.btcpay.network;

    if (data.btcpay.apiKey && data.btcpay.apiKey.trim().length > 0) {
      nextApiKeyEnc = encryptCredential(data.btcpay.apiKey.trim());
      btcpayApiKeyRotated = true;
    }
    if (data.btcpay.webhookSecret && data.btcpay.webhookSecret.trim().length > 0) {
      nextWebhookEnc = encryptCredential(data.btcpay.webhookSecret.trim());
      btcpayWebhookRotated = true;
    }
  }

  // Keep legacy top-level BTC fields synced cleanly.
  let legacyAddress = data.btcReceivingAddress?.trim() ?? previous?.btcReceivingAddress ?? '';
  let legacyNetwork: 'mainnet' | 'testnet' | 'regtest' =
    data.network ?? previous?.network ?? 'mainnet';

  if (data.btcReceivingAddress && data.btcReceivingAddress.trim()) {
    const check = validateBitcoinAddress(legacyAddress, legacyNetwork);
    if (!check.valid || !check.normalized) {
      return NextResponse.json(
        { error: check.reason ?? 'Invalid legacy Bitcoin address.' },
        { status: 400 }
      );
    }
    legacyAddress = check.normalized;
  } else {
    const firstBtcAsset = normalizedAssets.find(
      (a) => a.enabled && SUPPORTED_CRYPTO_NETWORKS[a.network]?.family === 'bitcoin'
    );
    if (firstBtcAsset) {
      legacyAddress = firstBtcAsset.receivingAddress;
      legacyNetwork =
        firstBtcAsset.network === 'bitcoin-testnet'
          ? 'testnet'
          : firstBtcAsset.network === 'bitcoin-regtest'
            ? 'regtest'
            : 'mainnet';
    }
  }

  const manualCryptoEnabled = data.manualCryptoEnabled ?? previous?.manualCryptoEnabled ?? true;
  const btcpayEnabled = data.btcpayEnabled ?? previous?.btcpayEnabled ?? false;
  const actorOid = new mongoose.Types.ObjectId(auth.user.id);

  await PaymentSettingsModel.findOneAndUpdate(
    { _id: PAYMENT_SETTINGS_ID },
    {
      $set: {
        manualCryptoEnabled,
        btcpayEnabled,
        manualAssets: normalizedAssets,
        btcpay: {
          serverUrl: nextServerUrl,
          storeId: nextStoreId,
          network: nextBtcpayNetwork,
          apiKeyEncrypted: nextApiKeyEnc,
          webhookSecretEncrypted: nextWebhookEnc,
        },
        btcReceivingAddress: legacyAddress,
        network: legacyNetwork,
        paymentInstructions: data.paymentInstructions.trim(),
        minConfirmations: data.minConfirmations,
        quoteValidityMinutes: data.quoteValidityMinutes,
        supportedCurrency: 'INR',
        updatedBy: actorOid,
        updatedByEmail: auth.user.email,
      },
    },
    { upsert: true, new: true }
  );

  // Never log plaintext API keys or webhook secrets in audit logs.
  await AdminAuditLogModel.create({
    actorUserId: actorOid,
    actorEmail: auth.user.email,
    action: 'payment_settings_updated',
    targetType: 'settings',
    targetId: PAYMENT_SETTINGS_ID,
    details: {
      manualCryptoEnabled,
      btcpayEnabled,
      manualAssetCount: normalizedAssets.length,
      enabledManualAssetCount: normalizedAssets.filter((a) => a.enabled).length,
      newNetwork: legacyNetwork,
      btcpayNetwork: nextBtcpayNetwork,
      btcpayApiKeyRotated,
      btcpayWebhookRotated,
      minConfirmations: data.minConfirmations,
      quoteValidityMinutes: data.quoteValidityMinutes,
    },
  });

  const payload = await buildAdminSettingsResponse();
  return NextResponse.json(
    {
      ...payload,
      message: 'Payment gateway settings saved and logged.',
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
