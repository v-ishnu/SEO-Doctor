import { NextRequest, NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { z } from 'zod';
import { getSessionUser } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db/mongoose';
import {
  buildCryptoPaymentUri,
  SUPPORTED_CRYPTO_NETWORKS,
  type CryptoNetworkKey,
} from '@/lib/security/cryptoAddress';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { checkRateLimit } from '@/lib/security/rateLimiter';
import {
  createManualPaymentQuote,
  getPaymentSettings,
  ManualPaymentError,
} from '@/lib/services/manualPayments';
import { getEnabledManualAssets } from '@/lib/services/paymentConfig';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const QuoteSchema = z.object({
  plan: z.enum(['pro', 'agency']),
  duration: z.enum(['30d', '1y']),
  assetId: z.string().trim().min(1).max(80).optional(),
});

export async function POST(req: NextRequest): Promise<NextResponse> {
  const originCheck = isSameOriginRequest(req);
  if (!originCheck.allowed) {
    return NextResponse.json({ error: originCheck.reason }, { status: 403 });
  }

  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json(
      { error: 'Please sign in to start a manual cryptocurrency payment.' },
      { status: 401 }
    );
  }

  const limit = await checkRateLimit({
    bucket: 'manual-btc-quote',
    clientKey: user.id,
    limit: 10,
    windowSeconds: 3600,
  });
  if (!limit.allowed) {
    return NextResponse.json(
      { error: 'Too many payment quotes requested. Please wait before trying again.' },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = QuoteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Please select a valid subscription plan, duration, and asset.' },
      { status: 400 }
    );
  }

  try {
    await connectToDatabase();
    const settings = await getPaymentSettings();
    const doc = await createManualPaymentQuote({
      userId: user.id,
      plan: parsed.data.plan,
      duration: parsed.data.duration,
      assetId: parsed.data.assetId ?? null,
    });

    const netKey = (doc.networkKey ?? 'bitcoin-mainnet') as CryptoNetworkKey;
    const cryptoAsset = doc.cryptoAsset ?? 'BTC';
    const networkLabel =
      doc.networkLabel ?? SUPPORTED_CRYPTO_NETWORKS[netKey]?.label ?? String(doc.network);

    const enabledAssets = getEnabledManualAssets(settings);
    const matchingAsset = doc.assetConfigId
      ? enabledAssets.find((a) => a.id === doc.assetConfigId)
      : undefined;
    const paymentInstructions =
      matchingAsset?.instructions?.trim() || settings.paymentInstructions;

    const paymentUri = buildCryptoPaymentUri({
      symbol: cryptoAsset,
      network: netKey,
      address: doc.btcReceivingAddress,
      amount: doc.expectedAmountBtc,
      reference: doc.paymentReference,
    });

    const qrCodeDataUrl = await QRCode.toDataURL(paymentUri, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 240,
      color: { dark: '#0A0A0A', light: '#FFFFFF' },
    });

    return NextResponse.json(
      {
        payment: {
          id: doc._id.toString(),
          paymentReference: doc.paymentReference,
          paymentMethod: doc.paymentMethod,
          subscriptionPlanId: doc.subscriptionPlanId,
          duration: doc.duration,
          durationDays: doc.durationDays,
          cryptoAsset,
          networkKey: netKey,
          network: doc.network,
          networkLabel,
          paymentCurrency: doc.paymentCurrency,
          expectedAmountInr: doc.expectedAmountInr,
          usdEquivalent: doc.usdEquivalent ?? null,
          inrPerUsdRate: doc.inrPerUsdRate ?? null,
          expectedAmountBtc: doc.expectedAmountBtc,
          exchangeRateInrPerBtc: doc.exchangeRateInrPerBtc,
          exchangeRateSource: doc.exchangeRateSource,
          quoteTimestamp: doc.quoteTimestamp.toISOString(),
          quoteExpiresAt: doc.quoteExpiresAt.toISOString(),
          btcReceivingAddress: doc.btcReceivingAddress,
          paymentUri,
          qrCodeDataUrl,
          paymentInstructions,
          minConfirmations: doc.minConfirmations,
          status: doc.status,
        },
      },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof ManualPaymentError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json(
      { error: 'Could not create cryptocurrency payment quote.' },
      { status: 500 }
    );
  }
}
