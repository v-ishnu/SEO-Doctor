import { ShieldCheck } from 'lucide-react';
import type { Metadata } from 'next';
import { MyScansClient } from '@/components/MyScansClient';
import { getSessionUser, isGoogleAuthConfigured, signIn } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'My Scans | SEO Doctor',
  robots: { index: false, follow: false },
};

export default async function MyScansPage() {
  const user = await getSessionUser();
  const googleConfigured = isGoogleAuthConfigured();

  if (!user) {
    return (
      <div className="py-10 sm:py-14">
        <section className="mx-auto max-w-lg border border-[#D8D8D0] bg-white p-8 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center border border-[#0A0A0A] bg-[#0A0A0A] text-[#FF3E00]">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="mt-4 font-mono text-[10px] font-semibold uppercase tracking-widest text-[#FF3E00]">
            01 // Authentication
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-[#0A0A0A]">
            Sign in to SEO Doctor
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#5A5A55]">
            Sign in with Google to run multi-page/sitemap scans, view your scan history, manage
            share links, load Core Web Vitals, and request AI fix suggestions. Guests can still run
            single-page audits from the home page.
          </p>

          {googleConfigured ? (
            <form
              className="mt-6"
              action={async () => {
                'use server';
                await signIn('google', { redirectTo: '/scans' });
              }}
            >
              <button
                type="submit"
                className="bg-[#0A0A0A] px-6 py-3 font-mono text-xs font-semibold uppercase tracking-widest text-white transition hover:bg-[#FF3E00] motion-reduce:transition-none"
              >
                Sign in with Google
              </button>
            </form>
          ) : (
            <p className="mt-6 border border-[#E5A50A]/60 bg-[#E5A50A]/10 p-3 text-xs text-[#7C4A03]">
              Google sign-in is not configured yet. Set <code className="font-mono">AUTH_SECRET</code>,{' '}
              <code className="font-mono">AUTH_GOOGLE_ID</code>, and{' '}
              <code className="font-mono">AUTH_GOOGLE_SECRET</code> in <code className="font-mono">.env</code>.
            </p>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-6 py-8 sm:py-10">
      <div className="border-b border-[#D8D8D0] pb-4">
        <div className="font-mono text-[11px] font-semibold uppercase tracking-widest text-[#FF3E00]">
          Account // Scan History
        </div>
        <h1 className="mt-1 text-3xl font-bold tracking-tight text-[#0A0A0A]">My Scans</h1>
        <p className="mt-1 text-sm text-[#5A5A55]">
          Signed in as <span className="font-mono text-xs font-semibold text-[#0A0A0A]">{user.email ?? user.name}</span>.
        </p>
      </div>
      <MyScansClient />
    </div>
  );
}
