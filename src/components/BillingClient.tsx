'use client';

import { AlertTriangle, Bitcoin, Download, ExternalLink, Loader2, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { PaidPlan, PassDuration, PassOffer, UserPlan } from '@/lib/plans';

interface PaymentRow {
  id: string;
  invoiceId: string;
  network: 'regtest' | 'testnet';
  plan: PaidPlan;
  duration: PassDuration;
  amountInr: number;
  expectedBtc: string | null;
  amountBtc: string | null;
  exchangeRateInrPerBtc: number | null;
  status: string;
  btcpayStatus: string | null;
  additionalStatus: string | null;
  paidLate: boolean;
  paidOver: boolean;
  paidPartial: boolean;
  activated: boolean;
  periodStart: string | null;
  periodEnd: string | null;
  reviewReason: string | null;
  checkoutUrl: string | null;
  expiresAt: string | null;
  settledAt: string | null;
  createdAt: string;
}

interface BillingResponse {
  network: 'regtest' | 'testnet';
  btcpayConfigured: boolean;
  plan: UserPlan;
  planExpiresAt: string | null;
  planExpired: boolean;
  offers: PassOffer[];
  payments: PaymentRow[];
}

const STATUS_BADGE: Record<string, string> = {
  settled: 'border border-[#008A40]/30 bg-[#00D664]/10 text-[#006B31]',
  pending: 'border border-[#E5A50A]/60 bg-[#E5A50A]/15 text-[#7C4A03]',
  processing: 'border border-[#0A0A0A]/30 bg-[#F5F5F2] text-[#0A0A0A]',
  expired: 'border border-[#D8D8D0] bg-[#F5F5F2] text-[#5A5A55]',
  underpaid: 'border border-[#FF3E00]/40 bg-[#FF3E00]/10 text-[#B82D00]',
  needs_review: 'border border-[#FF3E00]/50 bg-[#FF3E00]/10 text-[#B82D00]',
  invalid: 'border border-[#FF3E00]/40 bg-[#FF3E00]/10 text-[#B82D00]',
  rejected: 'border border-[#FF3E00]/40 bg-[#FF3E00]/10 text-[#B82D00]',
};

export function BillingClient() {
  const [data, setData] = useState<BillingResponse | null>(null);
  const [duration, setDuration] = useState<PassDuration>('30d');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [rechecking, setRechecking] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  async function load() {
    try {
      const res = await fetch('/api/payments', { cache: 'no-store' });
      const payload = (await res.json()) as BillingResponse & { error?: string };
      if (!res.ok) {
        setError(payload.error ?? 'Could not load billing information.');
      } else {
        setData(payload);
      }
    } catch {
      setError('Network error while loading billing.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function handleCheckout(plan: PaidPlan) {
    setError(null);
    setNotice(null);
    setBusyKey(plan);
    try {
      const res = await fetch('/api/payments/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan, duration }),
      });
      const payload = (await res.json()) as { checkoutUrl?: string | null; invoiceId?: string; error?: string };
      if (!res.ok) {
        setError(payload.error ?? 'Could not start Bitcoin checkout.');
        return;
      }
      await load();
      if (payload.checkoutUrl) {
        window.location.assign(payload.checkoutUrl);
      } else {
        setNotice(`Invoice ${payload.invoiceId} created.`);
      }
    } catch {
      setError('Network error while creating BTCPay invoice.');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRecheck() {
    setError(null);
    setNotice(null);
    setRechecking(true);
    try {
      const res = await fetch('/api/payments/recheck', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const payload = (await res.json()) as { checked?: number; error?: string };
      if (!res.ok) {
        setError(payload.error ?? 'Could not re-check pending invoices.');
      } else {
        setNotice(`Re-checked ${payload.checked ?? 0} pending invoice(s) with BTCPay Server.`);
        await load();
      }
    } catch {
      setError('Network error while re-checking invoices.');
    } finally {
      setRechecking(false);
    }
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

  const offersForDuration = data.offers.filter((o) => o.duration === duration);

  return (
    <div className="space-y-6">
      {/* Current plan status */}
      <section className="border border-[#D8D8D0] bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E8E8E0] pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
                Current plan: <span className="text-[#FF3E00]">{data.plan}</span>
              </h2>
              <span className="border border-[#E5A50A]/60 bg-[#E5A50A]/15 px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#7C4A03]">
                BTCPay {data.network} mode (no mainnet)
              </span>
            </div>
            <p className="mt-1.5 text-xs text-[#5A5A55]">
              {data.planExpired
                ? 'Your previous paid pass expired, so your account automatically returned to the Free plan.'
                : data.planExpiresAt
                  ? `Active until ${new Date(data.planExpiresAt).toLocaleString()}. Renewing the same plan extends this date. Switching to a different paid plan is blocked while active so you never lose paid days.`
                  : 'One-time prepaid Bitcoin passes via BTCPay Server—no auto-renewal, no private keys stored here. Real payments are not accepted yet.'}
            </p>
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

        {!data.btcpayConfigured && (
          <div className="mt-4 flex items-start gap-2 border border-[#E5A50A]/60 bg-[#E5A50A]/10 p-3 text-xs text-[#7C4A03]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              BTCPay Server is not configured in <code className="font-mono">.env</code> yet. See{' '}
              <code className="font-mono">docs/btcpay-setup.md</code> for regtest/testnet setup.
            </span>
          </div>
        )}

        {error && (
          <p role="alert" className="mt-4 border border-[#FF3E00]/40 bg-[#FF3E00]/10 p-3 text-xs font-medium text-[#B82D00]">
            {error}
          </p>
        )}
        {notice && (
          <p className="mt-4 border border-[#008A40]/30 bg-[#00D664]/10 p-3 text-xs font-medium text-[#006B31]">
            {notice}
          </p>
        )}

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          {offersForDuration.map((offer) => {
            const hasConflict = data.plan !== 'free' && data.plan !== offer.plan;
            const isRenewal = data.plan === offer.plan;
            return (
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
                    <span className="font-mono text-xs font-normal text-[#5A5A55]">paid in BTC</span>
                  </p>
                  <p className="mt-1.5 text-xs text-[#5A5A55]">
                    {offer.plan === 'pro'
                      ? 'Up to 2,000 pages per scan. Prepaid, no auto-renewal.'
                      : 'Up to 10,000 pages per scan. Prepaid, no auto-renewal.'}
                  </p>
                </div>

                <div className="mt-5">
                  <button
                    type="button"
                    disabled={!data.btcpayConfigured || busyKey !== null || hasConflict}
                    onClick={() => void handleCheckout(offer.plan)}
                    className="inline-flex w-full items-center justify-center gap-2 bg-[#0A0A0A] px-4 py-2.5 font-mono text-xs font-semibold uppercase tracking-wider text-white transition hover:bg-[#FF3E00] disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none"
                  >
                    {busyKey === offer.plan ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                        Creating BTCPay invoice…
                      </>
                    ) : (
                      <>
                        <Bitcoin className="h-4 w-4" aria-hidden="true" />
                        {isRenewal ? `Extend ${offer.label}` : `Buy ${offer.label} with Bitcoin`}
                      </>
                    )}
                  </button>
                  {hasConflict && (
                    <p className="mt-1.5 text-[11px] text-[#7C4A03]">
                      Active {data.plan} pass must expire before switching to {offer.plan}.
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Payment History */}
      <section className="border border-[#D8D8D0] bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8E8E0] pb-4">
          <div>
            <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
              Payment History
            </h2>
            <p className="mt-1 text-xs text-[#5A5A55]">
              Plans activate only after BTCPay Server settles the invoice and sends a verified
              webhook. Late or conflicting payments are held as <em>needs_review</em>.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleRecheck()}
              disabled={rechecking || !data.btcpayConfigured}
              className="inline-flex items-center gap-1.5 border border-[#0A0A0A] bg-white px-3 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#0A0A0A] transition hover:bg-[#0A0A0A] hover:text-white disabled:opacity-50 motion-reduce:transition-none"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${rechecking ? 'animate-spin motion-reduce:animate-none' : ''}`} aria-hidden="true" />
              Re-check pending
            </button>
            <a
              href="/api/payments/export"
              className="inline-flex items-center gap-1.5 border border-[#0A0A0A] bg-white px-3 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#0A0A0A] transition hover:bg-[#0A0A0A] hover:text-white motion-reduce:transition-none"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Export CSV
            </a>
          </div>
        </div>

        {data.payments.length === 0 ? (
          <p className="mt-4 border border-dashed border-[#D8D8D0] p-6 text-center text-sm text-[#5A5A55]">
            No Bitcoin invoices created yet.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto border border-[#D8D8D0]">
            <table className="min-w-full divide-y divide-[#E8E8E0] text-left text-xs">
              <thead className="bg-[#F5F5F2] font-mono text-[10px] font-semibold uppercase tracking-widest text-[#5A5A55]">
                <tr>
                  <th className="px-3 py-2.5">Invoice</th>
                  <th className="px-3 py-2.5">Pass</th>
                  <th className="px-3 py-2.5">INR</th>
                  <th className="px-3 py-2.5">BTC paid / expected</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8E8E0] bg-white">
                {data.payments.map((p) => (
                  <tr key={p.id} className="hover:bg-[#F5F5F2]/60">
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[#0A0A0A]">
                      <span>{p.invoiceId.slice(0, 12)}…</span>
                      {p.checkoutUrl && (p.status === 'pending' || p.status === 'processing') && (
                        <a
                          href={p.checkoutUrl}
                          className="ml-2 inline-flex items-center gap-0.5 font-mono text-[11px] font-semibold uppercase text-[#FF3E00] hover:underline"
                        >
                          Pay <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono uppercase text-[#5A5A55]">
                      {p.plan} ({p.duration})
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono tabular-nums text-[#0A0A0A]">
                      ₹{p.amountInr.toLocaleString('en-IN')}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono tabular-nums text-[#5A5A55]">
                      {p.amountBtc ?? '0'} / {p.expectedBtc ?? '—'}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`inline-flex px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${STATUS_BADGE[p.status] ?? 'border border-[#D8D8D0] bg-[#F5F5F2] text-[#5A5A55]'}`}
                      >
                        {p.status}
                      </span>
                      {p.paidOver && (
                        <span className="ml-1 border border-[#0A0A0A] bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#0A0A0A]">
                          overpaid
                        </span>
                      )}
                      {p.paidLate && (
                        <span className="ml-1 border border-[#E5A50A]/60 bg-[#E5A50A]/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#7C4A03]">
                          late
                        </span>
                      )}
                      {p.reviewReason && (
                        <p className="mt-1 max-w-xs text-[11px] text-[#5A5A55]">{p.reviewReason}</p>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-[#767670]">
                      {new Date(p.createdAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
