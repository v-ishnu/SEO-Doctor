import { NextRequest, NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/db/mongoose';
import { ManualPaymentModel } from '@/lib/models/ManualPayment';
import { PaymentModel } from '@/lib/models/Payment';
import { UserModel } from '@/lib/models/User';
import { requireAdminUser } from '@/lib/security/adminAuth';
import {
  getCryptoExplorerTxUrl,
  SUPPORTED_CRYPTO_NETWORKS,
  type CryptoNetworkKey,
} from '@/lib/security/cryptoAddress';
import { expireStaleQuotes } from '@/lib/services/manualPayments';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_STATUS_FILTERS = new Set([
  'all',
  'awaiting_payment',
  'pending',
  'processing',
  'approved',
  'settled',
  'rejected',
  'expired',
  'underpaid',
  'needs_review',
  'invalid',
]);

const VALID_METHOD_FILTERS = new Set(['all', 'manual_crypto', 'btcpay']);

export async function GET(req: NextRequest): Promise<NextResponse> {
  const auth = await requireAdminUser();
  if (!auth.ok) return auth.response;

  const statusParam = req.nextUrl.searchParams.get('status')?.trim().toLowerCase() ?? 'all';
  const methodParam = req.nextUrl.searchParams.get('method')?.trim().toLowerCase() ?? 'all';
  const statusFilter = VALID_STATUS_FILTERS.has(statusParam) ? statusParam : 'all';
  const methodFilter = VALID_METHOD_FILTERS.has(methodParam) ? methodParam : 'all';

  await connectToDatabase();
  await expireStaleQuotes();

  const statusQuery = statusFilter === 'all' ? {} : { status: statusFilter };

  const [manualRows, btcpayRows] = await Promise.all([
    methodFilter === 'btcpay'
      ? Promise.resolve([])
      : ManualPaymentModel.find(statusQuery).sort({ createdAt: -1 }).limit(200).lean(),
    methodFilter === 'manual_crypto'
      ? Promise.resolve([])
      : PaymentModel.find(statusQuery).sort({ createdAt: -1 }).limit(200).lean(),
  ]);

  const userIds = [
    ...new Set([
      ...manualRows.map((p) => p.userId.toString()),
      ...btcpayRows.map((p) => p.userId.toString()),
    ]),
  ];
  const users = await UserModel.find({ _id: { $in: userIds } })
    .select({ name: 1, email: 1, plan: 1, planExpiresAt: 1 })
    .lean();
  const userMap = new Map(users.map((u) => [u._id.toString(), u]));

  const unifiedManual = manualRows.map((p) => {
    const customer = userMap.get(p.userId.toString());
    const netKey = (p.networkKey ?? 'bitcoin-mainnet') as CryptoNetworkKey;
    const cryptoAsset = p.cryptoAsset ?? 'BTC';
    const networkLabel =
      p.networkLabel ?? SUPPORTED_CRYPTO_NETWORKS[netKey]?.label ?? String(p.network);
    return {
      id: p._id.toString(),
      paymentMethod: 'manual_crypto' as const,
      userId: p.userId.toString(),
      customerName: customer?.name ?? null,
      customerEmail: customer?.email ?? null,
      customerCurrentPlan: customer?.plan ?? 'free',
      customerPlanExpiresAt: customer?.planExpiresAt
        ? customer.planExpiresAt.toISOString()
        : null,
      paymentReference: p.paymentReference,
      invoiceId: null as string | null,
      subscriptionPlanId: p.subscriptionPlanId,
      duration: p.duration,
      durationDays: p.durationDays,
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
      minConfirmations: p.minConfirmations,
      transactionId: p.transactionId,
      explorerUrl: p.transactionId
        ? getCryptoExplorerTxUrl(p.transactionId, p.networkKey ?? p.network)
        : null,
      hasScreenshot: Boolean(p.screenshotFilename),
      customerNotes: p.customerNotes,
      status: p.status,
      rejectionReason: p.rejectionReason,
      adminNote: p.adminNote,
      submittedAt: p.submittedAt ? p.submittedAt.toISOString() : null,
      verifiedByEmail: p.verifiedByEmail,
      verifiedAt: p.verifiedAt ? p.verifiedAt.toISOString() : null,
      subscriptionAssigned: p.subscriptionAssigned,
      subscriptionStartDate: p.subscriptionStartDate
        ? p.subscriptionStartDate.toISOString()
        : null,
      subscriptionEndDate: p.subscriptionEndDate ? p.subscriptionEndDate.toISOString() : null,
      // BTCPay-only fields kept null for manual rows
      btcpayStatus: null as string | null,
      additionalStatus: null as string | null,
      paidLate: false,
      paidOver: false,
      paidPartial: false,
      reviewReason: null as string | null,
      activated: p.subscriptionAssigned,
      checkoutUrl: null as string | null,
      createdAt: p.createdAt.toISOString(),
    };
  });

  const unifiedBtcpay = btcpayRows.map((p) => {
    const customer = userMap.get(p.userId.toString());
    return {
      id: p._id.toString(),
      paymentMethod: 'btcpay' as const,
      userId: p.userId.toString(),
      customerName: customer?.name ?? null,
      customerEmail: customer?.email ?? null,
      customerCurrentPlan: customer?.plan ?? 'free',
      customerPlanExpiresAt: customer?.planExpiresAt
        ? customer.planExpiresAt.toISOString()
        : null,
      paymentReference: p.invoiceId,
      invoiceId: p.invoiceId,
      subscriptionPlanId: p.plan,
      duration: p.duration,
      durationDays: p.durationDays,
      cryptoAsset: 'BTC',
      networkKey: p.network === 'regtest' ? 'bitcoin-regtest' : 'bitcoin-testnet',
      network: p.network,
      networkLabel:
        p.network === 'regtest' ? 'BTCPay Regtest (local)' : 'BTCPay Testnet (tBTC)',
      expectedAmountInr: p.amountInr,
      usdEquivalent: null as number | null,
      inrPerUsdRate: null as number | null,
      expectedAmountBtc: p.expectedBtc ?? '—',
      submittedAmountBtc: p.amountBtc ?? null,
      exchangeRateInrPerBtc: p.exchangeRateInrPerBtc ?? 0,
      exchangeRateSource: 'btcpay',
      quoteTimestamp: p.createdAt.toISOString(),
      quoteExpiresAt: (p.expiresAt ?? p.createdAt).toISOString(),
      btcReceivingAddress: `BTCPay Store: ${p.btcpayStoreId}`,
      minConfirmations: 0,
      transactionId: null as string | null,
      explorerUrl: null as string | null,
      hasScreenshot: false,
      customerNotes: null as string | null,
      status: p.status,
      rejectionReason: p.reviewNote,
      adminNote: p.reviewNote,
      submittedAt: null as string | null,
      verifiedByEmail: p.activated ? 'btcpay-webhook@seo-doctor' : null,
      verifiedAt: p.settledAt ? p.settledAt.toISOString() : null,
      subscriptionAssigned: p.activated,
      subscriptionStartDate: p.periodStart ? p.periodStart.toISOString() : null,
      subscriptionEndDate: p.periodEnd ? p.periodEnd.toISOString() : null,
      btcpayStatus: p.btcpayStatus,
      additionalStatus: p.additionalStatus,
      paidLate: p.paidLate,
      paidOver: p.paidOver,
      paidPartial: p.paidPartial,
      reviewReason: p.reviewReason,
      activated: p.activated,
      checkoutUrl: p.checkoutUrl,
      createdAt: p.createdAt.toISOString(),
    };
  });

  const payments = [...unifiedManual, ...unifiedBtcpay].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  return NextResponse.json({ payments }, { headers: { 'Cache-Control': 'no-store' } });
}
