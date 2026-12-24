'use client';

import {
  AlertTriangle,
  Bell,
  Bitcoin,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { AlertBanner, StatusBadge } from '@/components/StatusUI';
import type { PaidPlan, PassDuration, PassOffer, UserPlan } from '@/lib/plans';
import type { UsageSummary } from '@/lib/services/usageQuota';
import { mapCycleStatus, mapPaymentStatus, mapSubscriptionStatus } from '@/lib/ui/statusConfig';

type CheckoutMethod = 'manual_crypto' | 'btcpay';

interface EnabledManualAsset {
  id: string;
  symbol: string;
  network: string;
  networkLabel: string;
  minConfirmations: number;
  instructions: string;
}

interface ManualPaymentRow {
  id: string;
  paymentReference: string;
  paymentMethod?: 'manual_btc' | 'manual_crypto';
  subscriptionPlanId: PaidPlan;
  duration: PassDuration;
  durationDays: number;
  paymentCurrency: 'INR';
  cryptoAsset?: string;
  networkKey?: string;
  network: string;
  networkLabel: string;
  expectedAmountInr: number;
  usdEquivalent?: number | null;
  inrPerUsdRate?: number | null;
  expectedAmountBtc: string;
  submittedAmountBtc: string | null;
  exchangeRateInrPerBtc: number;
  exchangeRateSource: string;
  quoteTimestamp: string;
  quoteExpiresAt: string;
  btcReceivingAddress: string;
  paymentUri: string;
  minConfirmations: number;
  transactionId: string | null;
  hasScreenshot: boolean;
  customerNotes: string | null;
  status: 'awaiting_payment' | 'pending' | 'approved' | 'rejected' | 'expired';
  rejectionReason: string | null;
  submittedAt: string | null;
  verifiedAt: string | null;
  subscriptionAssigned: boolean;
  subscriptionStartDate: string | null;
  subscriptionEndDate: string | null;
  createdAt: string;
}

interface ActiveQuote extends ManualPaymentRow {
  qrCodeDataUrl: string;
  paymentInstructions: string;
}

interface NotificationRow {
  id: string;
  type: string;
  title: string;
  message: string;
  paymentReference: string | null;
  read: boolean;
  createdAt: string;
}

interface HistoryRow {
  id: string;
  planId: UserPlan;
  paymentReference: string | null;
  startDate: string;
  endDate: string | null;
  status: string;
  createdAt: string;
}

interface BtcpayPaymentRow {
  id: string;
  paymentMethod?: 'btcpay';
  invoiceId: string;
  network: string;
  plan: string;
  duration: string;
  amountInr: number;
  expectedBtc: string | null;
  amountBtc: string | null;
  status: string;
  btcpayStatus?: string | null;
  additionalStatus?: string | null;
  paidLate?: boolean;
  paidOver?: boolean;
  paidPartial?: boolean;
  checkoutUrl?: string | null;
  periodStart?: string | null;
  periodEnd?: string | null;
  createdAt: string;
}

interface SubscriptionSnapshotDto {
  subscriptionId: string | null;
  planId: UserPlan;
  planName: string;
  effectivePlan: UserPlan;
  effectivePlanName: string;
  status: 'PENDING' | 'ACTIVE' | 'EXPIRED' | 'CANCELLED' | 'REVOKED';
  isActive: boolean;
  isExpired: boolean;
  startDate: string | null;
  endDate: string | null;
  activatedAt: string | null;
  formattedStartDate: string | null;
  formattedEndDate: string | null;
  remainingDays: number;
  daysSinceExpiry: number;
  remainingLabel: string;
  paymentReference: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
}

interface BillingData {
  subscription?: SubscriptionSnapshotDto;
  plan: UserPlan;
  planExpiresAt: string | null;
  planExpired: boolean;
  subscriptionStatus: string;
  offers: PassOffer[];
  methods?: {
    manualCrypto: {
      enabled: boolean;
      configured: boolean;
      available: boolean;
      assets: EnabledManualAsset[];
    };
    btcpay: {
      enabled: boolean;
      configured: boolean;
      available: boolean;
      network: string;
    };
  };
  wallet: {
    configured: boolean;
    network: string;
    networkLabel: string;
    paymentInstructions: string;
    minConfirmations: number;
    quoteValidityMinutes: number;
    supportedCurrency: 'INR';
  };
  payments: ManualPaymentRow[];
  notifications: NotificationRow[];
  subscriptionHistory: HistoryRow[];
  legacyPayments: BtcpayPaymentRow[];
}

const STATUS_META: Record<string, { label: string; className: string }> = {
  awaiting_payment: {
    label: 'Awaiting Payment',
    className: 'border border-[#D8D8D0] bg-[#F5F5F2] text-[#0A0A0A]',
  },
  pending: {
    label: 'Pending Verification',
    className: 'border border-[#E5A50A]/60 bg-[#E5A50A]/15 text-[#7C4A03]',
  },
  processing: {
    label: 'Processing',
    className: 'border border-[#E5A50A]/60 bg-[#E5A50A]/15 text-[#7C4A03]',
  },
  approved: {
    label: 'Approved',
    className: 'border border-[#008A40]/30 bg-[#00D664]/10 text-[#006B31]',
  },
  settled: {
    label: 'Settled',
    className: 'border border-[#008A40]/30 bg-[#00D664]/10 text-[#006B31]',
  },
  rejected: {
    label: 'Rejected',
    className: 'border border-[#FF3E00]/40 bg-[#FF3E00]/10 text-[#B82D00]',
  },
  expired: {
    label: 'Expired',
    className: 'border border-[#D8D8D0] bg-[#F5F5F2] text-[#5A5A55]',
  },
  underpaid: {
    label: 'Underpaid',
    className: 'border border-[#FF3E00]/40 bg-[#FF3E00]/10 text-[#B82D00]',
  },
  needs_review: {
    label: 'Needs Review',
    className: 'border border-[#E5A50A]/60 bg-[#E5A50A]/15 text-[#7C4A03]',
  },
  invalid: {
    label: 'Invalid',
    className: 'border border-[#FF3E00]/40 bg-[#FF3E00]/10 text-[#B82D00]',
  },
};

export function BillingClient() {
  const [data, setData] = useState<BillingData | null>(null);
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [duration, setDuration] = useState<PassDuration>('30d');
  const [selectedMethod, setSelectedMethod] = useState<CheckoutMethod | null>(null);
  const [selectedAssetId, setSelectedAssetId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyPlan, setBusyPlan] = useState<PaidPlan | null>(null);
  const [activeQuote, setActiveQuote] = useState<ActiveQuote | null>(null);
  const [copiedAddr, setCopiedAddr] = useState(false);

  // Proof submission state
  const [txid, setTxid] = useState('');
  const [sentBtc, setSentBtc] = useState('');
  const [notes, setNotes] = useState('');
  const [screenshotFile, setScreenshotFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmation, setConfirmation] = useState<{
    paymentReference: string;
    plan: string;
    duration: string;
  } | null>(null);
  const [selectedPayment, setSelectedPayment] = useState<ManualPaymentRow | null>(null);

  const load = useCallback(async () => {
    try {
      const [res, usageRes] = await Promise.all([
        fetch('/api/payments/manual', { cache: 'no-store' }),
        fetch('/api/account/usage', { cache: 'no-store' }),
      ]);
      const payload = (await res.json()) as BillingData & { error?: string };
      if (!res.ok) {
        setError(payload.error ?? 'Could not load billing information.');
      } else {
        setData(payload);
        if (usageRes.ok) {
          setUsage((await usageRes.json()) as UsageSummary);
        }
        const manualOk = Boolean(payload.methods?.manualCrypto.available ?? payload.wallet.configured);
        const btcpayOk = Boolean(payload.methods?.btcpay.available);
        setSelectedMethod((prev) => {
          if (prev === 'manual_crypto' && manualOk) return prev;
          if (prev === 'btcpay' && btcpayOk) return prev;
          if (manualOk) return 'manual_crypto';
          if (btcpayOk) return 'btcpay';
          return null;
        });
        const firstAsset = payload.methods?.manualCrypto.assets[0]?.id ?? '';
        setSelectedAssetId((prev) => {
          if (prev && payload.methods?.manualCrypto.assets.some((a) => a.id === prev)) return prev;
          return firstAsset;
        });
        window.dispatchEvent(new Event('seo-doctor:subscription-updated'));
      }
    } catch {
      setError('Network error while loading billing.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const onFocus = () => void load();
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
    };
  }, [load]);

  async function handleSelectPlan(plan: PaidPlan) {
    if (!selectedMethod) return;
    setError(null);
    setNotice(null);
    setConfirmation(null);
    setBusyPlan(plan);
    try {
      if (selectedMethod === 'btcpay') {
        const res = await fetch('/api/payments/checkout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ plan, duration }),
        });
        const payload = (await res.json()) as { checkoutUrl?: string | null; error?: string };
        if (!res.ok || !payload.checkoutUrl) {
          setError(payload.error ?? 'Could not create BTCPay Server invoice.');
          return;
        }
        window.location.assign(payload.checkoutUrl);
        return;
      }

      const res = await fetch('/api/payments/manual/quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          plan,
          duration,
          assetId: selectedAssetId || undefined,
        }),
      });
      const payload = (await res.json()) as { payment?: ActiveQuote; error?: string };
      if (!res.ok || !payload.payment) {
        setError(payload.error ?? 'Could not create cryptocurrency payment quote.');
        return;
      }
      setActiveQuote(payload.payment);
      setSentBtc(payload.payment.expectedAmountBtc);
      setTxid('');
      setNotes('');
      setScreenshotFile(null);
      await load();
    } catch {
      setError('Network error while starting payment.');
    } finally {
      setBusyPlan(null);
    }
  }

  async function handleCopyAddress(address: string) {
    try {
      await navigator.clipboard.writeText(address);
      setCopiedAddr(true);
      setTimeout(() => setCopiedAddr(false), 1800);
    } catch {
      setError('Could not copy address to clipboard. Please copy it manually.');
    }
  }

  async function handleSubmitProof(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!activeQuote) return;
    setError(null);
    setNotice(null);

    if (!screenshotFile) {
      setError('Please upload a JPG, PNG, or WebP payment screenshot.');
      return;
    }

    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.set('paymentReference', activeQuote.paymentReference);
      fd.set('transactionId', txid.trim());
      fd.set('submittedAmountBtc', sentBtc.trim());
      fd.set('customerNotes', notes.trim());
      fd.set('screenshot', screenshotFile);

      const res = await fetch('/api/payments/manual/submit', {
        method: 'POST',
        body: fd,
      });
      const payload = (await res.json()) as {
        payment?: { paymentReference: string; subscriptionPlanId: string; duration: string };
        message?: string;
        error?: string;
      };
      if (!res.ok || !payload.payment) {
        setError(payload.error ?? 'Could not submit payment proof.');
        return;
      }

      setConfirmation({
        paymentReference: payload.payment.paymentReference,
        plan: payload.payment.subscriptionPlanId,
        duration: payload.payment.duration,
      });
      setNotice(payload.message ?? 'Payment proof submitted for admin verification.');
      setActiveQuote(null);
      setTxid('');
      setSentBtc('');
      setNotes('');
      setScreenshotFile(null);
      await load();
    } catch {
      setError('Network error while submitting payment proof.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleMarkNotificationsRead() {
    await fetch('/api/payments/manual/notifications/read', { method: 'POST' });
    await load();
  }

  if (loading) {
    return (
      <p className="font-mono text-xs uppercase tracking-widest text-[#5A5A55]">
        Loading billing &amp; passes…
      </p>
    );
  }

  if (!data) {
    return (
      <p className="border border-[#FF3E00]/40 bg-[#FF3E00]/10 p-4 text-sm text-[#B82D00]">
        {error ?? 'Billing unavailable.'}
      </p>
    );
  }

  const manualAssets = data.methods?.manualCrypto.assets ?? [];
  const manualAvailable = Boolean(data.methods?.manualCrypto.available ?? data.wallet.configured);
  const btcpayAvailable = Boolean(data.methods?.btcpay.available);
  const btcpayNetwork = data.methods?.btcpay.network ?? 'testnet';
  const noMethodsAvailable = !manualAvailable && !btcpayAvailable;

  const offersForDuration = data.offers.filter((o) => o.duration === duration);
  const unreadCount = data.notifications.filter((n) => !n.read).length;
  const activeAssetSymbol = activeQuote?.cryptoAsset ?? 'BTC';

  // Unified payment history merging Manual Crypto and BTCPay invoices.
  const unifiedHistory = [
    ...data.payments.map((p) => ({
      kind: 'manual_crypto' as const,
      id: p.id,
      ref: p.paymentReference,
      plan: p.subscriptionPlanId,
      duration: p.duration,
      assetLabel: `${p.cryptoAsset ?? 'BTC'} · ${p.networkLabel}`,
      amountInr: p.expectedAmountInr,
      cryptoSummary: `${p.submittedAmountBtc ?? '—'} / ${p.expectedAmountBtc} ${p.cryptoAsset ?? 'BTC'}`,
      txOrInvoice: p.transactionId ? `${p.transactionId.slice(0, 12)}…` : '—',
      status: p.status,
      rejectionReason: p.rejectionReason,
      dateIso: p.submittedAt ?? p.createdAt,
      startDate: p.subscriptionStartDate,
      endDate: p.subscriptionEndDate,
      checkoutUrl: null as string | null,
      rawManual: p,
    })),
    ...data.legacyPayments.map((p) => ({
      kind: 'btcpay' as const,
      id: `btcpay-${p.id}`,
      ref: p.invoiceId,
      plan: p.plan,
      duration: p.duration,
      assetLabel: `BTC · BTCPay (${p.network})`,
      amountInr: p.amountInr,
      cryptoSummary: `${p.amountBtc ?? '0'} / ${p.expectedBtc ?? '—'} BTC`,
      txOrInvoice: `${p.invoiceId.slice(0, 12)}…`,
      status: p.status,
      rejectionReason: null as string | null,
      dateIso: p.createdAt,
      startDate: p.periodStart ?? null,
      endDate: p.periodEnd ?? null,
      checkoutUrl: p.status === 'pending' ? (p.checkoutUrl ?? null) : null,
      rawManual: null as ManualPaymentRow | null,
    })),
  ].sort((a, b) => new Date(b.dateIso).getTime() - new Date(a.dateIso).getTime());

  return (
    <div className="space-y-6">
      {/* Notifications */}
      {data.notifications.length > 0 && (
        <section className="border border-[#D8D8D0] bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8E8E0] pb-3">
            <h2 className="inline-flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
              <Bell className="h-3.5 w-3.5 text-[#FF3E00]" aria-hidden="true" />
              Notifications {unreadCount > 0 ? `(${unreadCount} unread)` : ''}
            </h2>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => void handleMarkNotificationsRead()}
                className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#5A5A55] hover:text-[#0A0A0A]"
              >
                Mark all read
              </button>
            )}
          </div>
          <ul className="mt-3 space-y-2">
            {data.notifications.slice(0, 5).map((n) => (
              <li
                key={n.id}
                className={`border p-3 text-xs ${
                  n.read
                    ? 'border-[#E8E8E0] bg-[#F5F5F2] text-[#5A5A55]'
                    : 'border-[#0A0A0A] bg-white text-[#0A0A0A]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[#0A0A0A]">{n.title}</span>
                  <span className="font-mono text-[10px] text-[#767670]">
                    {new Date(n.createdAt).toLocaleString()}
                  </span>
                </div>
                <p className="mt-1">{n.message}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Confirmation banner */}
      {confirmation && (
        <section className="border border-[#008A40]/40 bg-[#00D664]/10 p-5 text-sm text-[#006B31]">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <div>
              <h2 className="font-mono text-xs font-bold uppercase tracking-widest">
                Payment Submitted — Pending Verification
              </h2>
              <p className="mt-1 text-xs leading-relaxed">
                Reference ID:{' '}
                <code className="font-mono font-bold text-[#0A0A0A]">
                  {confirmation.paymentReference}
                </code>{' '}
                · Plan: <strong className="uppercase">{confirmation.plan}</strong> ({confirmation.duration}).
                Admin verification is required before your subscription is activated. Track the
                status in Payment History below.
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Current Plan & Plan Selection */}
      <section className="border border-[#D8D8D0] bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E8E8E0] pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
                {data.subscription?.planName ?? data.plan.toUpperCase()} Plan
              </h2>
              {(() => {
                const subMapped = mapSubscriptionStatus(
                  data.subscription?.status ?? data.subscriptionStatus,
                  {
                    planId: data.subscription?.planId ?? data.plan,
                    remainingDays: data.subscription?.remainingDays,
                    isExpired: data.subscription?.isExpired ?? data.planExpired,
                  }
                );
                return <StatusBadge tone={subMapped.tone} label={subMapped.label} />;
              })()}
            </div>

            {data.subscription && (data.subscription.planId !== 'free' || data.subscription.endDate) ? (
              <div className="mt-3 grid grid-cols-2 gap-3 border border-[#E8E8E0] bg-[#F5F5F2] p-3 font-mono text-[11px] sm:grid-cols-4">
                <div>
                  <span className="block text-[9px] uppercase tracking-widest text-[#767670]">
                    Started (UTC)
                  </span>
                  <span className="font-semibold text-[#0A0A0A]">
                    {data.subscription.formattedStartDate ?? '—'}
                  </span>
                </div>
                <div>
                  <span className="block text-[9px] uppercase tracking-widest text-[#767670]">
                    Expires (UTC)
                  </span>
                  <span className="font-semibold text-[#0A0A0A]">
                    {data.subscription.formattedEndDate ?? '—'}
                  </span>
                </div>
                <div>
                  <span className="block text-[9px] uppercase tracking-widest text-[#767670]">
                    Remaining
                  </span>
                  <span
                    className={`font-semibold ${
                      data.subscription.isExpired ? 'text-[#B82D00]' : 'text-[#0A0A0A]'
                    }`}
                  >
                    {data.subscription.remainingLabel}
                  </span>
                </div>
                <div>
                  <span className="block text-[9px] uppercase tracking-widest text-[#767670]">
                    Effective Access
                  </span>
                  <span className="font-semibold uppercase text-[#0A0A0A]">
                    {data.subscription.effectivePlanName}
                  </span>
                </div>
              </div>
            ) : (
              <p className="mt-1.5 text-xs text-[#5A5A55]">
                Choose an available payment method and prepaid pass below. All prices are fixed
                server-side in INR.
              </p>
            )}

            {data.subscription?.isExpired && (
              <div className="mt-3 border border-[#FF3E00]/40 bg-[#FF3E00]/10 p-3 text-xs text-[#B82D00]">
                <strong>Subscription Expired.</strong> Your {data.subscription.planName} plan expired
                {data.subscription.formattedEndDate ? ` on ${data.subscription.formattedEndDate}` : ''} (UTC).
                Premium access has been removed. Select a pass below to renew—all payment and
                subscription history is preserved.
              </div>
            )}

            {usage && (
              <div className="mt-3 grid grid-cols-2 gap-3 border border-[#E8E8E0] bg-white p-3 font-mono text-[11px] sm:grid-cols-4">
                <div>
                  <span className="block text-[9px] uppercase tracking-widest text-[#767670]">
                    Site Scans ({usage.siteScansWindow})
                  </span>
                  <span className="font-semibold text-[#0A0A0A]">
                    {usage.remaining.siteScans} left / {usage.limits.siteScans}
                  </span>
                </div>
                <div>
                  <span className="block text-[9px] uppercase tracking-widest text-[#767670]">
                    AI Suggestions (cycle)
                  </span>
                  <span className="font-semibold text-[#0A0A0A]">
                    {usage.remaining.aiSuggestions} left / {usage.limits.aiSuggestionsPerMonth}
                  </span>
                </div>
                <div>
                  <span className="block text-[9px] uppercase tracking-widest text-[#767670]">
                    Next Reset (UTC)
                  </span>
                  <span className="font-semibold text-[#0A0A0A]">
                    {usage.scanResetAt.slice(0, 10)}
                  </span>
                </div>
                <div>
                  <span className="block text-[9px] uppercase tracking-widest text-[#767670]">
                    Total Entitled
                  </span>
                  <span className="font-semibold text-[#0A0A0A]">
                    {usage.allocation && usage.allocation.totalAllocatedMonths > 0
                      ? `${usage.allocation.totalAllocatedMonths} mo · ${usage.allocation.totalSiteScansEntitled} scans`
                      : `${usage.limits.siteScans} scans`}
                  </span>
                </div>
              </div>
            )}
          </div>
          <div className="inline-flex border border-[#D8D8D0] bg-[#F5F5F2]">
            {(['30d', '1y'] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDuration(d)}
                className={`px-3 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider transition motion-reduce:transition-none ${
                  duration === d
                    ? 'bg-[#0A0A0A] text-white'
                    : 'text-[#5A5A55] hover:text-[#0A0A0A]'
                }`}
              >
                {d === '30d' ? '30-day pass' : '1-year pass'}
              </button>
            ))}
          </div>
        </div>

        {/* Payment method selector (only shows enabled & configured methods) */}
        {noMethodsAvailable ? (
          <div className="mt-4 flex items-start gap-2 border border-[#E5A50A]/60 bg-[#E5A50A]/10 p-3 text-xs text-[#7C4A03]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              No payment methods are currently enabled or configured. Please check back later or
              contact the administrator.
            </span>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            <div>
              <div className="mb-2 font-mono text-[10px] font-semibold uppercase tracking-widest text-[#767670]">
                Payment Method
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {manualAvailable && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedMethod('manual_crypto');
                      setError(null);
                    }}
                    className={`border p-4 text-left transition motion-reduce:transition-none ${
                      selectedMethod === 'manual_crypto'
                        ? 'border-2 border-[#0A0A0A] bg-[#F5F5F2]'
                        : 'border-[#D8D8D0] bg-white hover:border-[#0A0A0A]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold uppercase tracking-wider text-[#0A0A0A]">
                        Manual Crypto Payment
                      </span>
                      <span className="border border-[#D8D8D0] bg-white px-2 py-0.5 font-mono text-[9px] uppercase text-[#5A5A55]">
                        Admin Verified
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#5A5A55]">
                      Pay with {manualAssets.map((a) => `${a.symbol} (${a.networkLabel})`).join(', ')}.
                      Submit TXID &amp; screenshot for review.
                    </p>
                  </button>
                )}

                {btcpayAvailable && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedMethod('btcpay');
                      setActiveQuote(null);
                      setError(null);
                    }}
                    className={`border p-4 text-left transition motion-reduce:transition-none ${
                      selectedMethod === 'btcpay'
                        ? 'border-2 border-[#0A0A0A] bg-[#F5F5F2]'
                        : 'border-[#D8D8D0] bg-white hover:border-[#0A0A0A]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold uppercase tracking-wider text-[#0A0A0A]">
                        BTCPay Server
                      </span>
                      <span className="border border-[#E5A50A]/60 bg-[#E5A50A]/15 px-2 py-0.5 font-mono text-[9px] font-semibold uppercase text-[#7C4A03]">
                        {btcpayNetwork}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#5A5A55]">
                      Automated Bitcoin invoice checkout verified server-side via signed webhooks.
                    </p>
                  </button>
                )}
              </div>
            </div>

            {selectedMethod === 'manual_crypto' && manualAssets.length > 0 && (
              <div>
                <div className="mb-2 font-mono text-[10px] font-semibold uppercase tracking-widest text-[#767670]">
                  Select Cryptocurrency &amp; Network
                </div>
                <div className="flex flex-wrap gap-2">
                  {manualAssets.map((asset) => {
                    const active = selectedAssetId === asset.id;
                    return (
                      <button
                        key={asset.id}
                        type="button"
                        onClick={() => setSelectedAssetId(asset.id)}
                        className={`border px-3 py-1.5 font-mono text-[11px] font-semibold transition motion-reduce:transition-none ${
                          active
                            ? 'border-[#0A0A0A] bg-[#0A0A0A] text-white'
                            : 'border-[#D8D8D0] bg-white text-[#5A5A55] hover:border-[#0A0A0A] hover:text-[#0A0A0A]'
                        }`}
                      >
                        {asset.symbol} · {asset.networkLabel}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="mt-4">
            <AlertBanner tone="error" title="Payment Error">
              {error}
            </AlertBanner>
          </div>
        )}
        {notice && !confirmation && (
          <div className="mt-4">
            <AlertBanner tone="success" title="Updated">
              {notice}
            </AlertBanner>
          </div>
        )}

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          {offersForDuration.map((offer) => (
            <div
              key={`${offer.plan}-${offer.duration}`}
              className="flex flex-col justify-between border border-[#D8D8D0] bg-[#F5F5F2] p-5"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-lg font-bold tracking-tight text-[#0A0A0A]">{offer.label}</h3>
                  <span className="border border-[#D8D8D0] bg-white px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-[#5A5A55]">
                    {offer.durationLabel}
                  </span>
                </div>
                <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#0A0A0A]">
                  ₹{offer.amountInr.toLocaleString('en-IN')}{' '}
                  <span className="font-mono text-xs font-normal text-[#5A5A55]">
                    {selectedMethod === 'btcpay' ? 'via BTCPay' : 'paid in crypto'}
                  </span>
                </p>
                <p className="mt-1.5 text-xs text-[#5A5A55]">
                  {offer.plan === 'pro'
                    ? 'Up to 2,000 pages per scan.'
                    : 'Up to 10,000 pages per scan.'}{' '}
                  {selectedMethod === 'btcpay'
                    ? `Automated ${btcpayNetwork} invoice.`
                    : 'Manual verification required.'}
                </p>
              </div>

              <button
                type="button"
                disabled={noMethodsAvailable || !selectedMethod || busyPlan !== null}
                onClick={() => void handleSelectPlan(offer.plan)}
                className="mt-5 inline-flex w-full items-center justify-center gap-2 bg-[#0A0A0A] px-4 py-2.5 font-mono text-xs font-semibold uppercase tracking-wider text-white transition hover:bg-[#FF3E00] disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none"
              >
                {busyPlan === offer.plan ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                    {selectedMethod === 'btcpay' ? 'Opening BTCPay Invoice…' : 'Generating Quote…'}
                  </>
                ) : (
                  <>
                    <Bitcoin className="h-4 w-4" aria-hidden="true" />
                    {selectedMethod === 'btcpay'
                      ? `Pay ${offer.label} via BTCPay Server`
                      : `Pay ${offer.label} with Crypto`}
                  </>
                )}
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Active Manual Crypto Quote + Proof Submission */}
      {activeQuote && (
        <section className="border-2 border-[#0A0A0A] bg-white p-6">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E8E8E0] pb-4">
            <div>
              <p className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#FF3E00]">
                Step 2 &amp; 3 {'//'} Complete Transfer &amp; Submit Proof
              </p>
              <h2 className="mt-1 text-xl font-bold text-[#0A0A0A]">
                {activeQuote.subscriptionPlanId.toUpperCase()} ({activeQuote.duration}) —{' '}
                {activeQuote.paymentReference}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setActiveQuote(null)}
              className="border border-[#D8D8D0] px-3 py-1.5 font-mono text-[10px] uppercase tracking-wider text-[#5A5A55] hover:border-[#0A0A0A] hover:text-[#0A0A0A]"
            >
              Close
            </button>
          </div>

          <div className="mt-5 grid gap-6 lg:grid-cols-12">
            {/* QR + Address */}
            <div className="space-y-4 lg:col-span-5">
              <div className="flex flex-col items-center border border-[#D8D8D0] bg-[#F5F5F2] p-5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={activeQuote.qrCodeDataUrl}
                  alt={`${activeAssetSymbol} payment QR code for ${activeQuote.paymentReference}`}
                  className="h-52 w-52 border border-[#D8D8D0] bg-white p-2"
                />
                <span className="mt-3 font-mono text-[10px] uppercase tracking-widest text-[#5A5A55]">
                  {activeAssetSymbol} · {activeQuote.networkLabel}
                </span>
              </div>

              <div className="space-y-2 border border-[#D8D8D0] bg-[#F5F5F2] p-4 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="font-mono uppercase text-[#767670]">Plan price (INR)</span>
                  <span className="font-mono font-bold tabular-nums text-[#0A0A0A]">
                    ₹{activeQuote.expectedAmountInr.toLocaleString('en-IN')}
                  </span>
                </div>
                {activeQuote.usdEquivalent != null && (
                  <div className="flex justify-between gap-2">
                    <span className="font-mono uppercase text-[#767670]">USD equivalent</span>
                    <span className="font-mono font-semibold tabular-nums text-[#0A0A0A]">
                      ${activeQuote.usdEquivalent.toFixed(2)} USD
                      {activeQuote.inrPerUsdRate
                        ? ` (₹${activeQuote.inrPerUsdRate.toFixed(2)}/$)`
                        : ''}
                    </span>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <span className="font-mono uppercase text-[#767670]">
                    {activeAssetSymbol} payable
                  </span>
                  <span className="font-mono font-bold tabular-nums text-[#FF3E00]">
                    {activeQuote.expectedAmountBtc} {activeAssetSymbol}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="font-mono uppercase text-[#767670]">Exchange rate</span>
                  <span className="font-mono tabular-nums text-[#0A0A0A]">
                    ₹{Math.round(activeQuote.exchangeRateInrPerBtc).toLocaleString('en-IN')} /{' '}
                    {activeAssetSymbol} ({activeQuote.exchangeRateSource})
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="font-mono uppercase text-[#767670]">Quote time</span>
                  <span className="font-mono text-[#5A5A55]">
                    {new Date(activeQuote.quoteTimestamp).toLocaleString()}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="font-mono uppercase text-[#767670]">Quote valid until</span>
                  <span className="font-mono text-[#7C4A03]">
                    {new Date(activeQuote.quoteExpiresAt).toLocaleString()}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="font-mono uppercase text-[#767670]">Min confirmations</span>
                  <span className="font-mono text-[#0A0A0A]">{activeQuote.minConfirmations}</span>
                </div>
              </div>

              <div className="border border-[#D8D8D0] bg-white p-4">
                <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#767670]">
                  {activeAssetSymbol} Receiving Address ({activeQuote.networkLabel})
                </div>
                <p className="mt-1.5 break-all font-mono text-xs font-semibold text-[#0A0A0A]">
                  {activeQuote.btcReceivingAddress}
                </p>
                <button
                  type="button"
                  onClick={() => void handleCopyAddress(activeQuote.btcReceivingAddress)}
                  className="mt-3 inline-flex w-full items-center justify-center gap-1.5 border border-[#0A0A0A] bg-[#F5F5F2] px-3 py-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#0A0A0A] hover:bg-[#0A0A0A] hover:text-white"
                >
                  {copiedAddr ? (
                    <>
                      <Check className="h-3.5 w-3.5" aria-hidden="true" /> Address Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" /> Copy Wallet Address
                    </>
                  )}
                </button>
              </div>

              <div className="border border-[#E8E8E0] bg-[#F5F5F2] p-4 text-xs leading-relaxed text-[#5A5A55]">
                <strong className="block font-mono text-[10px] uppercase tracking-widest text-[#0A0A0A]">
                  Payment Instructions
                </strong>
                <p className="mt-1.5">{activeQuote.paymentInstructions}</p>
              </div>
            </div>

            {/* Proof submission form */}
            <form onSubmit={handleSubmitProof} className="space-y-4 lg:col-span-7">
              <div>
                <h3 className="font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
                  Submit Payment Proof
                </h3>
                <p className="mt-1 text-xs text-[#5A5A55]">
                  After sending {activeAssetSymbol} on {activeQuote.networkLabel}, submit the
                  details below. Our team verifies every transaction independently on-chain—
                  screenshots alone do not activate a plan.
                </p>
              </div>

              <div>
                <label className="block font-mono text-[10px] font-semibold uppercase tracking-widest text-[#5A5A55]">
                  Payment Reference / Order ID
                </label>
                <input
                  type="text"
                  readOnly
                  value={activeQuote.paymentReference}
                  className="mt-1 w-full border border-[#D8D8D0] bg-[#F5F5F2] px-3 py-2 font-mono text-xs text-[#0A0A0A]"
                />
              </div>

              <div>
                <label
                  htmlFor="btc-txid"
                  className="block font-mono text-[10px] font-semibold uppercase tracking-widest text-[#5A5A55]"
                >
                  Transaction ID / Hash (TXID) *
                </label>
                <input
                  id="btc-txid"
                  type="text"
                  required
                  value={txid}
                  onChange={(e) => setTxid(e.target.value)}
                  placeholder={`Transaction hash on ${activeQuote.networkLabel}`}
                  className="mt-1 w-full border border-[#D8D8D0] bg-white px-3 py-2 font-mono text-xs text-[#0A0A0A] focus:border-[#0A0A0A] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="btc-sent-amount"
                  className="block font-mono text-[10px] font-semibold uppercase tracking-widest text-[#5A5A55]"
                >
                  Amount Sent ({activeAssetSymbol}) *
                </label>
                <input
                  id="btc-sent-amount"
                  type="text"
                  required
                  value={sentBtc}
                  onChange={(e) => setSentBtc(e.target.value)}
                  placeholder={activeQuote.expectedAmountBtc}
                  className="mt-1 w-full border border-[#D8D8D0] bg-white px-3 py-2 font-mono text-xs tabular-nums text-[#0A0A0A] focus:border-[#0A0A0A] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="btc-screenshot"
                  className="block font-mono text-[10px] font-semibold uppercase tracking-widest text-[#5A5A55]"
                >
                  Payment Screenshot (JPG, PNG, WebP · max 5 MB) *
                </label>
                <input
                  id="btc-screenshot"
                  type="file"
                  required
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => setScreenshotFile(e.target.files?.[0] ?? null)}
                  className="mt-1 block w-full border border-[#D8D8D0] bg-[#F5F5F2] px-3 py-2 font-mono text-xs text-[#0A0A0A]"
                />
              </div>

              <div>
                <label
                  htmlFor="btc-notes"
                  className="block font-mono text-[10px] font-semibold uppercase tracking-widest text-[#5A5A55]"
                >
                  Customer Notes (Optional)
                </label>
                <textarea
                  id="btc-notes"
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  maxLength={1000}
                  placeholder="Any helpful details (wallet app used, etc.)"
                  className="mt-1 w-full border border-[#D8D8D0] bg-white px-3 py-2 text-xs text-[#0A0A0A] focus:border-[#0A0A0A] focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex w-full items-center justify-center gap-2 bg-[#0A0A0A] px-5 py-3 font-mono text-xs font-semibold uppercase tracking-widest text-white transition hover:bg-[#FF3E00] disabled:opacity-50 motion-reduce:transition-none"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                    Submitting Proof…
                  </>
                ) : (
                  <>
                    <Upload className="h-4 w-4" aria-hidden="true" />
                    Submit Payment Proof
                  </>
                )}
              </button>
            </form>
          </div>
        </section>
      )}

      {/* Unified Payment History */}
      <section className="border border-[#D8D8D0] bg-white p-6">
        <div className="border-b border-[#E8E8E0] pb-4">
          <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
            Payment History
          </h2>
          <p className="mt-1 text-xs text-[#5A5A55]">
            Unified history of manual cryptocurrency requests and BTCPay Server invoices.
          </p>
        </div>

        {unifiedHistory.length === 0 ? (
          <p className="mt-4 border border-dashed border-[#D8D8D0] p-6 text-center text-sm text-[#5A5A55]">
            No payment requests submitted yet.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto border border-[#D8D8D0]">
            <table className="min-w-full divide-y divide-[#E8E8E0] text-left text-xs">
              <thead className="bg-[#F5F5F2] font-mono text-[10px] font-semibold uppercase tracking-widest text-[#5A5A55]">
                <tr>
                  <th className="px-3 py-2.5">Reference</th>
                  <th className="px-3 py-2.5">Method</th>
                  <th className="px-3 py-2.5">Plan</th>
                  <th className="px-3 py-2.5">INR</th>
                  <th className="px-3 py-2.5">Crypto (sent / expected)</th>
                  <th className="px-3 py-2.5">TXID / Invoice</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Dates</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8E8E0] bg-white">
                {unifiedHistory.map((row) => {
                  return (
                    <tr key={row.id} className="hover:bg-[#F5F5F2]/60">
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono">
                        {row.rawManual ? (
                          <button
                            type="button"
                            onClick={() => setSelectedPayment(row.rawManual)}
                            className="font-semibold text-[#0A0A0A] underline decoration-[#D8D8D0] underline-offset-2 hover:text-[#FF3E00]"
                          >
                            {row.ref}
                          </button>
                        ) : (
                          <span className="font-semibold text-[#0A0A0A]">
                            {row.ref.slice(0, 14)}…
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="border border-[#D8D8D0] bg-[#F5F5F2] px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase text-[#0A0A0A]">
                          {row.kind === 'btcpay' ? 'BTCPay' : 'Manual'}
                        </span>
                        <div className="mt-0.5 font-mono text-[10px] text-[#767670]">
                          {row.assetLabel}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono uppercase text-[#5A5A55]">
                        {row.plan} ({row.duration})
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono tabular-nums text-[#0A0A0A]">
                        ₹{row.amountInr.toLocaleString('en-IN')}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono tabular-nums text-[#5A5A55]">
                        {row.cryptoSummary}
                      </td>
                      <td className="max-w-[140px] truncate px-3 py-2.5 font-mono text-[#5A5A55]">
                        {row.txOrInvoice}
                      </td>
                      <td className="px-3 py-2.5">
                        {(() => {
                          const pm = mapPaymentStatus(row.status);
                          return <StatusBadge tone={pm.tone} label={pm.label} />;
                        })()}
                        {row.checkoutUrl && (
                          <a
                            href={row.checkoutUrl}
                            className="mt-1 inline-flex items-center gap-1 font-mono text-[10px] text-[#FF3E00] underline"
                          >
                            Open Invoice <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                          </a>
                        )}
                        {row.rejectionReason && (
                          <p className="mt-1 max-w-xs text-[11px] text-[#B82D00]">
                            Reason: {row.rejectionReason}
                          </p>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[10px] text-[#767670]">
                        <div>Created: {new Date(row.dateIso).toLocaleDateString()}</div>
                        {row.startDate && (
                          <div>Active: {new Date(row.startDate).toLocaleDateString()}</div>
                        )}
                        {row.endDate && (
                          <div>Expires: {new Date(row.endDate).toLocaleDateString()}</div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {selectedPayment && (
          <div className="mt-4 border border-[#0A0A0A] bg-[#F5F5F2] p-5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D8D8D0] pb-3">
              <h3 className="font-mono text-xs font-bold uppercase tracking-widest text-[#0A0A0A]">
                Payment Details — {selectedPayment.paymentReference}
              </h3>
              <button
                type="button"
                onClick={() => setSelectedPayment(null)}
                className="font-mono text-[10px] uppercase tracking-wider text-[#5A5A55] hover:text-[#0A0A0A]"
              >
                Close
              </button>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <div className="font-mono text-[10px] uppercase text-[#767670]">Asset / Network</div>
                <div className="mt-0.5 font-mono text-[#0A0A0A]">
                  {selectedPayment.cryptoAsset ?? 'BTC'} · {selectedPayment.networkLabel}
                </div>
              </div>
              <div>
                <div className="font-mono text-[10px] uppercase text-[#767670]">Receiving Address</div>
                <div className="mt-0.5 break-all font-mono text-[#0A0A0A]">
                  {selectedPayment.btcReceivingAddress}
                </div>
              </div>
              <div>
                <div className="font-mono text-[10px] uppercase text-[#767670]">Transaction ID</div>
                <div className="mt-0.5 break-all font-mono text-[#0A0A0A]">
                  {selectedPayment.transactionId ?? 'Not submitted yet'}
                </div>
              </div>
              <div>
                <div className="font-mono text-[10px] uppercase text-[#767670]">Exchange Rate</div>
                <div className="mt-0.5 font-mono text-[#0A0A0A]">
                  ₹{Math.round(selectedPayment.exchangeRateInrPerBtc).toLocaleString('en-IN')} /{' '}
                  {selectedPayment.cryptoAsset ?? 'BTC'} ({selectedPayment.exchangeRateSource})
                  {selectedPayment.usdEquivalent != null
                    ? ` · $${selectedPayment.usdEquivalent.toFixed(2)} USD`
                    : ''}
                </div>
              </div>
              <div>
                <div className="font-mono text-[10px] uppercase text-[#767670]">Verification Result</div>
                <div className="mt-0.5 font-mono uppercase text-[#0A0A0A]">
                  {STATUS_META[selectedPayment.status]?.label ?? selectedPayment.status}
                  {selectedPayment.verifiedAt
                    ? ` · ${new Date(selectedPayment.verifiedAt).toLocaleString()}`
                    : ''}
                </div>
              </div>
            </div>
            {selectedPayment.hasScreenshot && (
              <div className="mt-3">
                <a
                  href={`/api/payments/manual/${encodeURIComponent(selectedPayment.id)}/screenshot`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 border border-[#0A0A0A] bg-white px-3 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#0A0A0A] hover:bg-[#0A0A0A] hover:text-white"
                >
                  View Submitted Screenshot <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Subscription History */}
      {usage?.allocation?.historicalCycles && usage.allocation.historicalCycles.length > 0 && (
        <section className="border border-[#D8D8D0] bg-white p-6">
          <h2 className="border-b border-[#E8E8E0] pb-3 font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
            Monthly Quota Cycles &amp; Usage History
          </h2>
          <p className="mt-2 text-xs text-[#5A5A55]">
            Each billing anniversary cycle receives its own configured monthly quota. Unused quota
            expires when a cycle completes (no rollover).
          </p>
          <div className="mt-4 overflow-x-auto border border-[#D8D8D0]">
            <table className="min-w-full divide-y divide-[#E8E8E0] text-left text-xs font-mono">
              <thead className="bg-[#F5F5F2] text-[10px] uppercase tracking-widest text-[#5A5A55]">
                <tr>
                  <th className="px-3 py-2">Quota Type</th>
                  <th className="px-3 py-2">Plan</th>
                  <th className="px-3 py-2">Billing Period (UTC)</th>
                  <th className="px-3 py-2">Allocated</th>
                  <th className="px-3 py-2">Used</th>
                  <th className="px-3 py-2">Remaining</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8E8E0] bg-white">
                {usage.allocation.historicalCycles.map((c) => (
                  <tr key={c.cycleId} className={c.isCurrent ? 'bg-[#00D664]/5' : ''}>
                    <td className="px-3 py-2 uppercase text-[#0A0A0A]">
                      {c.quotaType === 'site_scans' ? 'Site Scans' : 'AI Suggestions'}
                    </td>
                    <td className="px-3 py-2 uppercase text-[#5A5A55]">{c.planId}</td>
                    <td className="px-3 py-2 text-[#5A5A55]">
                      {c.startDate.slice(0, 10)} → {c.endDate.slice(0, 10)}
                    </td>
                    <td className="px-3 py-2 tabular-nums text-[#0A0A0A]">
                      {c.allocatedQuota}
                      {c.bonusQuota !== 0 ? ` (${c.bonusQuota > 0 ? '+' : ''}${c.bonusQuota})` : ''}
                    </td>
                    <td className="px-3 py-2 tabular-nums text-[#5A5A55]">{c.consumedQuota}</td>
                    <td className="px-3 py-2 tabular-nums font-semibold text-[#0A0A0A]">
                      {c.remainingQuota}
                    </td>
                    <td className="px-3 py-2 uppercase">
                      {(() => {
                        const cm = mapCycleStatus(c.status);
                        return <StatusBadge tone={cm.tone} label={cm.label} />;
                      })()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {data.subscriptionHistory.length > 0 && (
        <section className="border border-[#D8D8D0] bg-white p-6">
          <h2 className="border-b border-[#E8E8E0] pb-3 font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
            Subscription History
          </h2>
          <div className="mt-4 overflow-x-auto border border-[#D8D8D0]">
            <table className="min-w-full divide-y divide-[#E8E8E0] text-left text-xs">
              <thead className="bg-[#F5F5F2] font-mono text-[10px] font-semibold uppercase tracking-widest text-[#5A5A55]">
                <tr>
                  <th className="px-3 py-2.5">Plan</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Payment Ref</th>
                  <th className="px-3 py-2.5">Start</th>
                  <th className="px-3 py-2.5">Expiration</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8E8E0] bg-white font-mono">
                {data.subscriptionHistory.map((h) => (
                  <tr key={h.id}>
                    <td className="px-3 py-2 uppercase text-[#0A0A0A]">{h.planId}</td>
                    <td className="px-3 py-2 uppercase text-[#5A5A55]">{h.status}</td>
                    <td className="px-3 py-2 text-[#5A5A55]">{h.paymentReference ?? 'Manual'}</td>
                    <td className="px-3 py-2 text-[#5A5A55]">
                      {new Date(h.startDate).toLocaleDateString()}
                    </td>
                    <td className="px-3 py-2 text-[#5A5A55]">
                      {h.endDate ? new Date(h.endDate).toLocaleDateString() : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
