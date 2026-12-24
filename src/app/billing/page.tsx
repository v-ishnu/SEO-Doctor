import Link from 'next/link';
import { BillingClient } from '@/components/BillingClient';
import { getSessionUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export default async function BillingPage() {
  const user = await getSessionUser();

  if (!user) {
    return (
      <div className="py-10 sm:py-14">
        <section className="mx-auto max-w-lg border border-[#D8D8D0] bg-white p-8 text-center">
          <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#FF3E00]">
            Billing // BTCPay Server
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-[#0A0A0A]">Bitcoin Billing</h1>
          <p className="mt-2 text-sm leading-relaxed text-[#5A5A55]">
            Please sign in with Google to buy a prepaid Pro or Agency pass with Bitcoin via BTCPay
            Server and view your payment history. Real payments are not accepted yet.
          </p>
          <Link
            href="/scans"
            className="mt-6 inline-flex bg-[#0A0A0A] px-5 py-2.5 font-mono text-xs font-semibold uppercase tracking-widest text-white transition hover:bg-[#FF3E00] motion-reduce:transition-none"
          >
            Go to sign in
          </Link>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-6 py-8 sm:py-10">
      <div className="border-b border-[#D8D8D0] pb-4">
        <div className="font-mono text-[11px] font-semibold uppercase tracking-widest text-[#FF3E00]">
          Account // Prepaid Bitcoin Passes
        </div>
        <h1 className="mt-1 text-3xl font-bold tracking-tight text-[#0A0A0A]">
          Billing &amp; Prepaid Passes
        </h1>
        <p className="mt-1 text-sm text-[#5A5A55]">
          Pay once in Bitcoin via BTCPay Server (regtest/testnet only during testing). Real payments
          are not accepted yet. No auto-renewal, no third-party payment gateway.
        </p>
      </div>
      <BillingClient />
    </div>
  );
}
