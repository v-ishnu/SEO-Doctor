import Link from 'next/link';
import { ProfileMenu } from '@/components/ProfileMenu';
import { getSessionUser, isGoogleAuthConfigured, signIn } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db/mongoose';
import { getPlanLimits } from '@/lib/plans';
import { isAdminUser } from '@/lib/security/adminAuth';
import { getUserSubscriptionSnapshot } from '@/lib/services/subscriptions';

export async function AuthNav() {
  const user = await getSessionUser();
  const googleEnabled = isGoogleAuthConfigured();

  if (user) {
    let planLabel = getPlanLimits(user.plan).label;
    let subscriptionStatus = 'ACTIVE';
    let formattedEndDate: string | null = null;
    try {
      await connectToDatabase();
      const snap = await getUserSubscriptionSnapshot(user.id);
      // Display stored plan on EXPIRED/CANCELLED/REVOKED so expired users never lose history visibility.
      planLabel = snap.isActive ? snap.effectivePlanName : snap.planName;
      subscriptionStatus = snap.status;
      formattedEndDate = snap.formattedEndDate;
    } catch {
      // Keep fallback from session user if DB temporarily unavailable
    }
    const isAdmin = await isAdminUser(user);
    return (
      <ProfileMenu
        name={user.name}
        email={user.email}
        image={user.image}
        planLabel={planLabel}
        subscriptionStatus={subscriptionStatus}
        formattedEndDate={formattedEndDate}
        isAdmin={isAdmin}
      />
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      {googleEnabled ? (
        <form
          action={async () => {
            'use server';
            await signIn('google', { redirectTo: '/scans' });
          }}
        >
          <button
            type="submit"
            className="inline-flex items-center justify-center bg-[#0A0A0A] px-4 py-2.5 font-mono text-xs font-medium uppercase tracking-wide text-white transition-colors duration-150 hover:bg-[#FF3E00] motion-reduce:transition-none"
          >
            Sign in with Google <span className="ml-2 font-mono">→</span>
          </button>
        </form>
      ) : (
        <Link
          href="/scans"
          className="inline-flex items-center justify-center bg-[#0A0A0A] px-4 py-2.5 font-mono text-xs font-medium uppercase tracking-wide text-white transition-colors duration-150 hover:bg-[#FF3E00] motion-reduce:transition-none"
        >
          Sign in <span className="ml-2 font-mono">→</span>
        </Link>
      )}
    </div>
  );
}
