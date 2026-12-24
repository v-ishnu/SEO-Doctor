import type { Metadata } from 'next';
import Link from 'next/link';
import { BillingClient } from '@/components/BillingClient';
import { getSessionUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Billing & Prepaid Passes | SEO Doctor',
  robots: { index: false, follow: false },
};

export default async function BillingPage() {
  const user = await getSessionUser();

  if (!user) {
    return (
      <div className="py-10 sm:py-14">
        <section className="mx-auto max-w-lg border border-[#D8D8D0] bg-white p-8 text-center">
          <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#FF3E00]">
            Billing {'//'} Manual Bitcoin
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-[#0A0A0A]">Bitcoin Billing</h1>
          <p className="mt-2 text-sm leading-relaxed text-[#5A5A55]">
            Please sign in with Google to select a Pro or Agency pass, pay manually with Bitcoin
            via QR code and wallet address, submit payment proof, and track verification.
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
          Account {'//'} Prepaid Bitcoin Passes
        </div>
        <h1 className="mt-1 text-3xl font-bold tracking-tight text-[#0A0A0A]">
          Billing &amp; Prepaid Passes
        </h1>
        <p className="mt-1 text-sm text-[#5A5A55]">
          Pay once using Bitcoin QR code and receiving address. Submit your TXID and screenshot
          for manual admin verification—no auto-renewal, no private keys stored here.
        </p>
      </div>
      <BillingClient />
    </div>
  );
}
