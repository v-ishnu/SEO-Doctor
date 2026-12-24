import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db/mongoose';
import { ManualPaymentModel } from '@/lib/models/ManualPayment';
import { NotificationModel } from '@/lib/models/Notification';
import { PaymentModel } from '@/lib/models/Payment';
import { SubscriptionHistoryModel } from '@/lib/models/SubscriptionHistory';
import { getAllPassOffers } from '@/lib/plans';
import {
  buildCryptoPaymentUri,
  SUPPORTED_CRYPTO_NETWORKS,
  type CryptoNetworkKey,
} from '@/lib/security/cryptoAddress';
import { expireStaleQuotes, getPaymentSettings } from '@/lib/services/manualPayments';
import { getEnabledManualAssets, resolveBtcpayConfig } from '@/lib/services/paymentConfig';
import { getUserSubscriptionSnapshot } from '@/lib/services/subscriptions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(): Promise<NextResponse> {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Please sign in to view billing.' }, { status: 401 });
  }

  await connectToDatabase();
  await expireStaleQuotes();

  const userOid = new mongoose.Types.ObjectId(user.id);
  const [
    subscription,
    settings,
    btcpayResolved,
    manualPayments,
    notifications,
    subscriptionHistory,
    btcpayPayments,
  ] = await Promise.all([
    getUserSubscriptionSnapshot(user.id),
    getPaymentSettings(),
    resolveBtcpayConfig(),
    ManualPaymentModel.find({ userId: userOid }).sort({ createdAt: -1 }).limit(100).lean(),
    NotificationModel.find({ userId: userOid }).sort({ createdAt: -1 }).limit(30).lean(),
    SubscriptionHistoryModel.find({ userId: userOid }).sort({ createdAt: -1 }).limit(30).lean(),
    PaymentModel.find({ userId: userOid }).sort({ createdAt: -1 }).limit(50).lean(),
  ]);

  const enabledAssets = getEnabledManualAssets(settings);
  const manualAvailable = settings.manualCryptoEnabled && enabledAssets.length > 0;
  const btcpayAvailable = btcpayResolved.enabled && btcpayResolved.configured;

  const firstAsset = enabledAssets[0];

  return NextResponse.json(
    {
      subscription,
      plan: subscription.effectivePlan,
      planExpiresAt: subscription.endDate,
      planExpired: subscription.isExpired,
      subscriptionStatus: subscription.status.toLowerCase(),
      offers: getAllPassOffers(),
      methods: {
        manualCrypto: {
          enabled: settings.manualCryptoEnabled,
          configured: enabledAssets.length > 0,
          available: manualAvailable,
          assets: enabledAssets.map((a) => ({
            id: a.id,
            symbol: a.symbol,
            network: a.network,
            networkLabel:
              a.networkLabel || SUPPORTED_CRYPTO_NETWORKS[a.network]?.label || a.network,
            minConfirmations: a.minConfirmations || settings.minConfirmations,
            instructions: a.instructions || settings.paymentInstructions,
          })),
        },
        btcpay: {
          enabled: btcpayResolved.enabled,
          configured: btcpayResolved.configured,
          available: btcpayAvailable,
          network: btcpayResolved.config?.network ?? settings.btcpay?.network ?? 'testnet',
        },
      },
      // Legacy wallet summary kept for backwards compatibility with existing callers.
      wallet: {
        configured: manualAvailable,
        network: settings.network,
        networkLabel: firstAsset?.networkLabel ?? 'Manual Crypto',
        paymentInstructions: settings.paymentInstructions,
        minConfirmations: settings.minConfirmations,
        quoteValidityMinutes: settings.quoteValidityMinutes,
        supportedCurrency: settings.supportedCurrency,
      },
      // Internal admin metadata (verifiedBy, verifiedByEmail, adminNote) is intentionally omitted.
      payments: manualPayments.map((p) => {
        const netKey = (p.networkKey ?? 'bitcoin-mainnet') as CryptoNetworkKey;
        const cryptoAsset = p.cryptoAsset ?? 'BTC';
        const networkLabel =
          p.networkLabel ?? SUPPORTED_CRYPTO_NETWORKS[netKey]?.label ?? String(p.network);
        return {
          id: p._id.toString(),
          paymentReference: p.paymentReference,
          subscriptionPlanId: p.subscriptionPlanId,
          duration: p.duration,
          durationDays: p.durationDays,
          paymentMethod: p.paymentMethod,
          paymentCurrency: p.paymentCurrency,
          cryptoAsset,
          networkKey: netKey,
          network: p.network,
          networkLabel,
          expectedAmountInr: p.expectedAmountInr,
          usdEquivalent: p.usdEquivalent ?? null,
          inrPerUsdRate: p.inrPerUsdRate ?? null,
          expectedAmountBtc: p.expectedAmountBtc,
          submittedAmountBtc: p.submittedAmountBtc,
          exchangeRateInrPerBtc: p.exchangeRateInrPerBtc,
          exchangeRateSource: p.exchangeRateSource,
          quoteTimestamp: p.quoteTimestamp.toISOString(),
          quoteExpiresAt: p.quoteExpiresAt.toISOString(),
          btcReceivingAddress: p.btcReceivingAddress,
          paymentUri: buildCryptoPaymentUri({
            symbol: cryptoAsset,
            network: netKey,
            address: p.btcReceivingAddress,
            amount: p.expectedAmountBtc,
            reference: p.paymentReference,
          }),
          minConfirmations: p.minConfirmations,
          transactionId: p.transactionId,
          hasScreenshot: Boolean(p.screenshotFilename),
          customerNotes: p.customerNotes,
          status: p.status,
          rejectionReason: p.rejectionReason,
          submittedAt: p.submittedAt ? p.submittedAt.toISOString() : null,
          verifiedAt: p.verifiedAt ? p.verifiedAt.toISOString() : null,
          subscriptionAssigned: p.subscriptionAssigned,
          subscriptionStartDate: p.subscriptionStartDate
            ? p.subscriptionStartDate.toISOString()
            : null,
          subscriptionEndDate: p.subscriptionEndDate ? p.subscriptionEndDate.toISOString() : null,
          createdAt: p.createdAt.toISOString(),
        };
      }),
      notifications: notifications.map((n) => ({
        id: n._id.toString(),
        type: n.type,
        title: n.title,
        message: n.message,
        paymentReference: n.paymentReference,
        read: n.read,
        createdAt: n.createdAt.toISOString(),
      })),
      subscriptionHistory: subscriptionHistory.map((h) => ({
        id: h._id.toString(),
        planId: h.planId,
        paymentReference: h.paymentReference,
        startDate: h.startDate.toISOString(),
        endDate: h.endDate ? h.endDate.toISOString() : null,
        status: h.status,
        createdAt: h.createdAt.toISOString(),
      })),
      legacyPayments: btcpayPayments.map((p) => ({
        id: p._id.toString(),
        paymentMethod: 'btcpay' as const,
        invoiceId: p.invoiceId,
        network: p.network,
        plan: p.plan,
        duration: p.duration,
        amountInr: p.amountInr,
        expectedBtc: p.expectedBtc,
        amountBtc: p.amountBtc,
        status: p.status,
        btcpayStatus: p.btcpayStatus,
        additionalStatus: p.additionalStatus,
        paidLate: p.paidLate,
        paidOver: p.paidOver,
        paidPartial: p.paidPartial,
        checkoutUrl: p.checkoutUrl,
        periodStart: p.periodStart ? p.periodStart.toISOString() : null,
        periodEnd: p.periodEnd ? p.periodEnd.toISOString() : null,
        createdAt: p.createdAt.toISOString(),
      })),
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
