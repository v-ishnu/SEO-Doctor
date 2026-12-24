import type { Metadata } from 'next';
import Link from 'next/link';
import { AdminDashboardClient } from '@/components/AdminDashboardClient';
import { getSessionUser } from '@/lib/auth';
import { isAdminUser } from '@/lib/security/adminAuth';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Admin Dashboard | SEO Doctor',
  robots: { index: false, follow: false },
};

export default async function AdminPage() {
  const user = await getSessionUser();
  const isAdmin = user ? await isAdminUser(user) : false;

  if (!user || !isAdmin) {
    return (
      <div className="py-12">
        <section className="mx-auto max-w-lg border border-[#D8D8D0] bg-white p-8 text-center">
          <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#FF3E00]">
            Restricted Area
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-[#0A0A0A]">
            {user ? 'Access Denied' : 'Sign In Required'}
          </h1>
          <p className="mt-2 text-sm text-[#5A5A55]">
            {user
              ? 'Your account does not have administrator access.'
              : 'Please sign in with an authorized administrator account.'}
          </p>
          <Link
            href={user ? '/' : '/scans'}
            className="mt-6 inline-flex bg-[#0A0A0A] px-5 py-2.5 font-mono text-xs font-semibold uppercase tracking-widest text-white transition hover:bg-[#FF3E00]"
          >
            {user ? 'Back to home' : 'Go to sign in'}
          </Link>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-6 py-8 sm:py-10">
      <div className="border-b border-[#D8D8D0] pb-4">
        <div className="font-mono text-[11px] font-semibold uppercase tracking-widest text-[#FF3E00]">
          Administration {'//'} Payments &amp; Subscriptions
        </div>
        <h1 className="mt-1 text-3xl font-bold tracking-tight text-[#0A0A0A]">Admin Dashboard</h1>
        <p className="mt-1 text-sm text-[#5A5A55]">
          Verify manual Bitcoin payments independently on the blockchain, manage user subscriptions,
          and configure receiving wallet settings.
        </p>
      </div>
      <AdminDashboardClient />
    </div>
  );
}
