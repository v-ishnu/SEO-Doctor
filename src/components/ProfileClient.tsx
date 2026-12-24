'use client';

import {
  Activity,
  CreditCard,
  ExternalLink,
  Gauge,
  Loader2,
  Pencil,
  User,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { AlertBanner, StatusBadge } from '@/components/StatusUI';
import type { UsageSummary } from '@/lib/services/usageQuota';
import {
  getQuotaTone,
  mapPaymentStatus,
  mapScanStatus,
  mapSubscriptionStatus,
  STATUS_TOKENS,
} from '@/lib/ui/statusConfig';

interface ProfileResponse {
  profile: {
    id: string;
    name: string | null;
    email: string | null;
    emailVerified: boolean;
    image: string | null;
    accountStatus: string;
    createdAt: string | null;
  };
  subscription: {
    subscriptionId: string | null;
    planId: string;
    planName: string;
    effectivePlan: string;
    effectivePlanName: string;
    status: string;
    isActive: boolean;
    isExpired: boolean;
    startDate: string | null;
    endDate: string | null;
    formattedStartDate: string | null;
    formattedEndDate: string | null;
    remainingDays: number;
    remainingLabel: string;
    durationDays: number | null;
    nextCycleDate: string;
  };
  usage: UsageSummary;
  billingHistory: Array<{
    id: string;
    paymentReference: string;
    method: 'manual_crypto' | 'btcpay';
    methodLabel: string;
    plan: string;
    duration: string;
    amountInr: number;
    cryptoAmount: string;
    status: string;
    date: string;
  }>;
  activity: {
    totalScansCount: number;
    recentScans: Array<{
      id: string;
      url: string;
      mode: string;
      status: string;
      score: number | null;
      createdAt: string;
    }>;
    subscriptionChanges: Array<{
      id: string;
      planId: string;
      status: string;
      paymentReference: string | null;
      startDate: string;
      endDate: string | null;
      createdAt: string;
    }>;
  };
}

function getInitials(name: string | null, email: string | null): string {
  const source = (name?.trim() || email?.trim() || 'U').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  const first = parts[0];
  const last = parts[parts.length - 1];
  if (!first) return 'U';
  if (parts.length === 1 || !last) return first.slice(0, 2).toUpperCase();
  return `${first.charAt(0)}${last.charAt(0)}`.toUpperCase();
}

export function ProfileClient() {
  const [data, setData] = useState<ProfileResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  // Edit profile state (name & avatar URL only)
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editImage, setEditImage] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/profile', { cache: 'no-store' });
      const payload = (await res.json()) as ProfileResponse & { error?: string };
      if (!res.ok) {
        setError(payload.error ?? 'Could not load profile data.');
      } else {
        setData(payload);
        setEditName(payload.profile.name ?? '');
        setEditImage(payload.profile.image ?? '');
        setImgFailed(false);
      }
    } catch {
      setError('Network error while loading profile.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const onRefresh = () => void load();
    window.addEventListener('seo-doctor:subscription-updated', onRefresh);
    window.addEventListener('focus', onRefresh);
    return () => {
      window.removeEventListener('seo-doctor:subscription-updated', onRefresh);
      window.removeEventListener('focus', onRefresh);
    };
  }, [load]);

  async function handleSaveProfile(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      const res = await fetch('/api/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: editName.trim(),
          image: editImage.trim(),
        }),
      });
      const payload = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) {
        setError(payload.error ?? 'Could not update profile.');
        return;
      }
      setNotice(payload.message ?? 'Profile updated.');
      setEditing(false);
      await load();
    } catch {
      setError('Network error while saving profile.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <p className="font-mono text-xs uppercase tracking-widest text-[#5A5A55]">
        Loading account profile…
      </p>
    );
  }

  if (!data) {
    return (
      <p className="border border-[#FF3E00]/40 bg-[#FF3E00]/10 p-4 text-sm text-[#B82D00]">
        {error ?? 'Profile unavailable.'}
      </p>
    );
  }

  const { profile, subscription, usage, billingHistory, activity } = data;
  const initials = getInitials(profile.name, profile.email);
  const showAvatar = Boolean(profile.image && !imgFailed);

  const scanPct =
    usage.limits.siteScans > 0
      ? Math.min(100, Math.round((usage.used.siteScans / usage.limits.siteScans) * 100))
      : 0;
  const aiPct =
    usage.limits.aiSuggestionsPerMonth > 0
      ? Math.min(
          100,
          Math.round((usage.used.aiSuggestions / usage.limits.aiSuggestionsPerMonth) * 100)
        )
      : 0;
  const scanQuotaToken = STATUS_TOKENS[getQuotaTone(usage.used.siteScans, usage.limits.siteScans)];
  const aiQuotaToken =
    STATUS_TOKENS[getQuotaTone(usage.used.aiSuggestions, usage.limits.aiSuggestionsPerMonth)];
  const subMapped = mapSubscriptionStatus(subscription.status, {
    planId: subscription.planId,
    remainingDays: subscription.remainingDays,
    isExpired: subscription.isExpired,
  });

  return (
    <div className="space-y-6">
      {error && (
        <AlertBanner tone="error" title="Error">
          {error}
        </AlertBanner>
      )}
      {notice && (
        <AlertBanner tone="success" title="Saved">
          {notice}
        </AlertBanner>
      )}

      {/* A. Personal Information */}
      <section className="border border-[#D8D8D0] bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8E8E0] pb-4">
          <h2 className="inline-flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
            <User className="h-3.5 w-3.5 text-[#FF3E00]" aria-hidden="true" />
            Personal Information
          </h2>
          {!editing && (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="inline-flex items-center gap-1.5 border border-[#D8D8D0] bg-[#F5F5F2] px-3 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#0A0A0A] hover:border-[#0A0A0A]"
            >
              <Pencil className="h-3 w-3" aria-hidden="true" />
              Edit Profile
            </button>
          )}
        </div>

        <div className="mt-5 flex flex-col gap-5 sm:flex-row sm:items-start">
          {showAvatar ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={profile.image ?? ''}
              alt={profile.name ?? 'User avatar'}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="h-16 w-16 shrink-0 border border-[#D8D8D0] object-cover"
            />
          ) : (
            <div className="flex h-16 w-16 shrink-0 items-center justify-center bg-[#0A0A0A] font-mono text-lg font-bold tracking-wider text-white">
              {initials}
            </div>
          )}

          {editing ? (
            <form onSubmit={handleSaveProfile} className="w-full max-w-lg space-y-3">
              <div>
                <label
                  htmlFor="profile-name"
                  className="block font-mono text-[10px] font-semibold uppercase tracking-widest text-[#5A5A55]"
                >
                  Full Name
                </label>
                <input
                  id="profile-name"
                  type="text"
                  required
                  maxLength={80}
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="mt-1 w-full border border-[#D8D8D0] bg-white px-3 py-2 text-sm text-[#0A0A0A] focus:border-[#0A0A0A] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="profile-avatar"
                  className="block font-mono text-[10px] font-semibold uppercase tracking-widest text-[#5A5A55]"
                >
                  Avatar URL (optional, https://)
                </label>
                <input
                  id="profile-avatar"
                  type="url"
                  maxLength={500}
                  value={editImage}
                  onChange={(e) => setEditImage(e.target.value)}
                  placeholder="https://..."
                  className="mt-1 w-full border border-[#D8D8D0] bg-white px-3 py-2 font-mono text-xs text-[#0A0A0A] focus:border-[#0A0A0A] focus:outline-none"
                />
              </div>
              <p className="text-[11px] text-[#767670]">
                Account ID, email verification, subscription plan, and permissions cannot be
                modified here.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 bg-[#0A0A0A] px-4 py-2 font-mono text-xs font-semibold uppercase tracking-wider text-white hover:bg-[#FF3E00] disabled:opacity-50"
                >
                  {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                  Save Changes
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditing(false);
                    setEditName(profile.name ?? '');
                    setEditImage(profile.image ?? '');
                  }}
                  className="border border-[#D8D8D0] px-4 py-2 font-mono text-xs font-semibold uppercase tracking-wider text-[#5A5A55] hover:border-[#0A0A0A] hover:text-[#0A0A0A]"
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <dl className="grid flex-1 gap-4 text-xs sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <dt className="font-mono text-[10px] uppercase tracking-widest text-[#767670]">
                  Full Name
                </dt>
                <dd className="mt-0.5 text-sm font-bold text-[#0A0A0A]">
                  {profile.name ?? 'Not set'}
                </dd>
              </div>
              <div>
                <dt className="font-mono text-[10px] uppercase tracking-widest text-[#767670]">
                  Email Address
                </dt>
                <dd className="mt-0.5 font-mono text-[#0A0A0A]">{profile.email ?? '—'}</dd>
              </div>
              <div>
                <dt className="font-mono text-[10px] uppercase tracking-widest text-[#767670]">
                  Account Status
                </dt>
                <dd className="mt-0.5">
                  <StatusBadge tone="success" label={profile.accountStatus} />
                </dd>
              </div>
              <div>
                <dt className="font-mono text-[10px] uppercase tracking-widest text-[#767670]">
                  Account ID
                </dt>
                <dd className="mt-0.5 break-all font-mono text-[11px] text-[#5A5A55]">
                  {profile.id}
                </dd>
              </div>
              <div>
                <dt className="font-mono text-[10px] uppercase tracking-widest text-[#767670]">
                  Account Created
                </dt>
                <dd className="mt-0.5 font-mono text-[#0A0A0A]">
                  {profile.createdAt ? new Date(profile.createdAt).toLocaleDateString() : '—'}
                </dd>
              </div>
              <div>
                <dt className="font-mono text-[10px] uppercase tracking-widest text-[#767670]">
                  Total Scans Saved
                </dt>
                <dd className="mt-0.5 font-mono font-bold tabular-nums text-[#0A0A0A]">
                  {activity.totalScansCount}
                </dd>
              </div>
            </dl>
          )}
        </div>
      </section>

      {/* B. Subscription Information */}
      <section className="border border-[#D8D8D0] bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8E8E0] pb-4">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
              Subscription Information
            </h2>
            <StatusBadge tone={subMapped.tone} label={subMapped.label} />
          </div>
          <Link
            href="/billing"
            className="inline-flex items-center gap-1.5 border border-[#0A0A0A] bg-[#F5F5F2] px-3 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#0A0A0A] hover:bg-[#0A0A0A] hover:text-white"
          >
            Manage Billing <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </Link>
        </div>

        <dl className="mt-4 grid gap-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
          <div className="border border-[#E8E8E0] bg-[#F5F5F2] p-3.5">
            <dt className="font-mono text-[9px] uppercase tracking-widest text-[#767670]">
              Current Plan
            </dt>
            <dd className="mt-1 font-mono text-base font-bold uppercase text-[#0A0A0A]">
              {subscription.effectivePlanName} Plan
            </dd>
          </div>
          <div className="border border-[#E8E8E0] bg-[#F5F5F2] p-3.5">
            <dt className="font-mono text-[9px] uppercase tracking-widest text-[#767670]">
              Activation Date (UTC)
            </dt>
            <dd className="mt-1 font-mono font-semibold text-[#0A0A0A]">
              {subscription.formattedStartDate ?? '—'}
            </dd>
          </div>
          <div className="border border-[#E8E8E0] bg-[#F5F5F2] p-3.5">
            <dt className="font-mono text-[9px] uppercase tracking-widest text-[#767670]">
              Expiration Date (UTC)
            </dt>
            <dd className="mt-1 font-mono font-semibold text-[#0A0A0A]">
              {subscription.formattedEndDate ?? '—'}
            </dd>
          </div>
          <div className="border border-[#E8E8E0] bg-[#F5F5F2] p-3.5">
            <dt className="font-mono text-[9px] uppercase tracking-widest text-[#767670]">
              Remaining / Next Cycle
            </dt>
            <dd className="mt-1 font-mono font-semibold text-[#0A0A0A]">
              <div>{subscription.remainingLabel}</div>
              <div className="mt-0.5 text-[10px] font-normal text-[#767670]">
                {subscription.durationDays ? `${subscription.durationDays}d duration · ` : ''}
                Reset: {subscription.nextCycleDate.slice(0, 10)}
              </div>
            </dd>
          </div>
        </dl>
      </section>

      {/* C. Monthly Quota Usage */}
      <section className="border border-[#D8D8D0] bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8E8E0] pb-4">
          <h2 className="inline-flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
            <Gauge className="h-3.5 w-3.5 text-[#FF3E00]" aria-hidden="true" />
            Quota Usage ({usage.planLabel} Plan)
          </h2>
          <span className="font-mono text-[10px] uppercase tracking-wider text-[#5A5A55]">
            Next reset: {usage.scanResetAt.slice(0, 10)} (UTC)
          </span>
        </div>

        <div className="mt-4 overflow-x-auto border border-[#D8D8D0]">
          <table className="min-w-full divide-y divide-[#E8E8E0] text-left text-xs">
            <thead className="bg-[#F5F5F2] font-mono text-[10px] font-semibold uppercase tracking-widest text-[#5A5A55]">
              <tr>
                <th className="px-3 py-2.5">SEO Tool / Resource</th>
                <th className="px-3 py-2.5">Window</th>
                <th className="px-3 py-2.5">Allocated</th>
                <th className="px-3 py-2.5">Used</th>
                <th className="px-3 py-2.5">Remaining</th>
                <th className="px-3 py-2.5">Usage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E8E8E0] bg-white font-mono">
              <tr>
                <td className="px-3 py-3 font-semibold text-[#0A0A0A]">Site / List SEO Scans</td>
                <td className="px-3 py-3 uppercase text-[#5A5A55]">{usage.siteScansWindow}</td>
                <td className="px-3 py-3 tabular-nums text-[#0A0A0A]">{usage.limits.siteScans}</td>
                <td className="px-3 py-3 tabular-nums text-[#5A5A55]">{usage.used.siteScans}</td>
                <td className="px-3 py-3 font-bold tabular-nums text-[#0A0A0A]">
                  {usage.remaining.siteScans}
                </td>
                <td className="min-w-[140px] px-3 py-3">
                  <div className="flex items-center gap-2">
                    <div className="h-2 flex-1 bg-[#E8E8E0]">
                      <div
                        className={`h-full ${scanQuotaToken.barClass}`}
                        style={{ width: `${scanPct}%` }}
                      />
                    </div>
                    <span className={`w-9 text-right text-[10px] font-bold ${scanQuotaToken.textClass}`}>
                      {scanPct}%
                    </span>
                  </div>
                </td>
              </tr>
              <tr>
                <td className="px-3 py-3 font-semibold text-[#0A0A0A]">AI Fix Suggestions</td>
                <td className="px-3 py-3 uppercase text-[#5A5A55]">month</td>
                <td className="px-3 py-3 tabular-nums text-[#0A0A0A]">
                  {usage.limits.aiSuggestionsPerMonth}
                </td>
                <td className="px-3 py-3 tabular-nums text-[#5A5A55]">{usage.used.aiSuggestions}</td>
                <td className="px-3 py-3 font-bold tabular-nums text-[#0A0A0A]">
                  {usage.remaining.aiSuggestions}
                </td>
                <td className="min-w-[140px] px-3 py-3">
                  <div className="flex items-center gap-2">
                    <div className="h-2 flex-1 bg-[#E8E8E0]">
                      <div
                        className={`h-full ${aiQuotaToken.barClass}`}
                        style={{ width: `${aiPct}%` }}
                      />
                    </div>
                    <span className={`w-9 text-right text-[10px] font-bold ${aiQuotaToken.textClass}`}>
                      {aiPct}%
                    </span>
                  </div>
                </td>
              </tr>
              <tr>
                <td className="px-3 py-3 font-semibold text-[#0A0A0A]">Max Pages per Scan</td>
                <td className="px-3 py-3 uppercase text-[#5A5A55]">per scan</td>
                <td className="px-3 py-3 tabular-nums text-[#0A0A0A]">
                  {usage.limits.maxPagesPerScan.toLocaleString()}
                </td>
                <td className="px-3 py-3 text-[#767670]">—</td>
                <td className="px-3 py-3 text-[#767670]">—</td>
                <td className="px-3 py-3 text-[10px] text-[#767670]">Server enforced</td>
              </tr>
            </tbody>
          </table>
        </div>

        {usage.allocation?.cycleStart && usage.allocation?.cycleEnd && (
          <p className="mt-3 font-mono text-[11px] text-[#5A5A55]">
            Current billing cycle:{' '}
            <strong className="text-[#0A0A0A]">
              {usage.allocation.cycleStart.slice(0, 10)} → {usage.allocation.cycleEnd.slice(0, 10)}{' '}
              (UTC)
            </strong>{' '}
            · Deleting scans does not restore consumed monthly quota.
          </p>
        )}
      </section>

      {/* D. Billing Information */}
      <section className="border border-[#D8D8D0] bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8E8E0] pb-4">
          <h2 className="inline-flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
            <CreditCard className="h-3.5 w-3.5 text-[#FF3E00]" aria-hidden="true" />
            Billing History ({billingHistory.length})
          </h2>
          <Link
            href="/billing"
            className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#FF3E00] hover:underline"
          >
            Open Billing →
          </Link>
        </div>

        {billingHistory.length === 0 ? (
          <p className="mt-4 border border-dashed border-[#D8D8D0] p-6 text-center text-sm text-[#5A5A55]">
            No payment records found yet.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto border border-[#D8D8D0]">
            <table className="min-w-full divide-y divide-[#E8E8E0] text-left text-xs font-mono">
              <thead className="bg-[#F5F5F2] text-[10px] uppercase tracking-widest text-[#5A5A55]">
                <tr>
                  <th className="px-3 py-2.5">Reference</th>
                  <th className="px-3 py-2.5">Method</th>
                  <th className="px-3 py-2.5">Plan</th>
                  <th className="px-3 py-2.5">Amount</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8E8E0] bg-white">
                {billingHistory.map((item) => (
                  <tr key={`${item.method}-${item.id}`}>
                    <td className="whitespace-nowrap px-3 py-2.5 text-[#0A0A0A]">
                      {item.paymentReference.length > 18
                        ? `${item.paymentReference.slice(0, 14)}…`
                        : item.paymentReference}
                    </td>
                    <td className="px-3 py-2.5 text-[#5A5A55]">{item.methodLabel}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 uppercase text-[#0A0A0A]">
                      {item.plan} ({item.duration})
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-[#0A0A0A]">
                      ₹{item.amountInr.toLocaleString('en-IN')}{' '}
                      <span className="text-[10px] text-[#767670]">({item.cryptoAmount})</span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      {(() => {
                        const pm = mapPaymentStatus(item.status);
                        return <StatusBadge tone={pm.tone} label={pm.label} />;
                      })()}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-[#767670]">
                      {new Date(item.date).toLocaleDateString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* E. Account Activity */}
      <section className="grid gap-6 lg:grid-cols-2">
        <div className="border border-[#D8D8D0] bg-white p-6">
          <div className="flex items-center justify-between gap-2 border-b border-[#E8E8E0] pb-3">
            <h2 className="inline-flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
              <Activity className="h-3.5 w-3.5 text-[#FF3E00]" aria-hidden="true" />
              Recent SEO Scans
            </h2>
            <Link
              href="/scans"
              className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#FF3E00] hover:underline"
            >
              Manage All →
            </Link>
          </div>
          {activity.recentScans.length === 0 ? (
            <p className="mt-4 text-xs text-[#5A5A55]">No scans recorded yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-[#E8E8E0] text-xs">
              {activity.recentScans.map((scan) => (
                <li key={scan.id} className="flex items-center justify-between gap-2 py-2.5">
                  <Link
                    href={`/scans/${encodeURIComponent(scan.id)}`}
                    className="min-w-0 truncate font-mono text-[#0A0A0A] hover:text-[#FF3E00] hover:underline"
                  >
                    {scan.url}
                  </Link>
                  <span className="flex shrink-0 items-center gap-1.5 font-mono text-[10px] uppercase text-[#5A5A55]">
                    {(() => {
                      const sm = mapScanStatus(scan.status);
                      return <StatusBadge tone={sm.tone} label={sm.label} />;
                    })()}
                    {scan.score !== null ? <strong className="text-[#0A0A0A]">{scan.score}</strong> : null}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="border border-[#D8D8D0] bg-white p-6">
          <h2 className="border-b border-[#E8E8E0] pb-3 font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
            Recent Subscription Activity
          </h2>
          <ul className="mt-3 divide-y divide-[#E8E8E0] text-xs font-mono">
            {activity.subscriptionChanges.map((ch) => (
              <li key={ch.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <span className="uppercase text-[#0A0A0A]">
                  {ch.planId} · {ch.status}
                </span>
                <span className="text-[10px] text-[#767670]">
                  {new Date(ch.createdAt).toLocaleDateString()}
                </span>
              </li>
            ))}
            {profile.createdAt && (
              <li className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <span className="uppercase text-[#5A5A55]">Account Created</span>
                <span className="text-[10px] text-[#767670]">
                  {new Date(profile.createdAt).toLocaleDateString()}
                </span>
              </li>
            )}
          </ul>
        </div>
      </section>
    </div>
  );
}
