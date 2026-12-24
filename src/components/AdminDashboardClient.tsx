'use client';

import {
  CheckCircle2,
  ExternalLink,
  Loader2,
  Plus,
  Search,
  Settings,
  ShieldAlert,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { AlertBanner, StatusBadge } from '@/components/StatusUI';
import type { UserPlan } from '@/lib/plans';
import { mapPaymentStatus, mapSubscriptionStatus } from '@/lib/ui/statusConfig';

type AdminTab = 'payments' | 'subscriptions' | 'wallet';
type PaymentFilter =
  | 'all'
  | 'pending'
  | 'approved'
  | 'settled'
  | 'underpaid'
  | 'needs_review'
  | 'rejected'
  | 'expired';
type MethodFilter = 'all' | 'manual_crypto' | 'btcpay';

type NetworkKey =
  | 'bitcoin-mainnet'
  | 'bitcoin-testnet'
  | 'bitcoin-regtest'
  | 'trc20'
  | 'bep20'
  | 'erc20'
  | 'polygon';

const NETWORK_OPTIONS: { value: NetworkKey; label: string }[] = [
  { value: 'bitcoin-mainnet', label: 'Bitcoin Mainnet (BTC)' },
  { value: 'bitcoin-testnet', label: 'Bitcoin Testnet (tBTC)' },
  { value: 'bitcoin-regtest', label: 'Bitcoin Regtest (local)' },
  { value: 'trc20', label: 'TRC20 (Tron)' },
  { value: 'bep20', label: 'BEP20 (BNB Smart Chain)' },
  { value: 'erc20', label: 'ERC20 (Ethereum)' },
  { value: 'polygon', label: 'Polygon (PoS)' },
];

interface AdminPaymentRow {
  id: string;
  paymentMethod: 'manual_crypto' | 'btcpay';
  userId: string;
  customerName: string | null;
  customerEmail: string | null;
  customerCurrentPlan: UserPlan;
  customerPlanExpiresAt: string | null;
  paymentReference: string;
  invoiceId: string | null;
  subscriptionPlanId: 'pro' | 'agency';
  duration: '30d' | '1y';
  durationDays: number;
  cryptoAsset: string;
  networkKey: string;
  network: string;
  networkLabel: string;
  expectedAmountInr: number;
  usdEquivalent: number | null;
  inrPerUsdRate: number | null;
  expectedAmountBtc: string;
  submittedAmountBtc: string | null;
  exchangeRateInrPerBtc: number;
  exchangeRateSource: string;
  quoteTimestamp: string;
  quoteExpiresAt: string;
  btcReceivingAddress: string;
  minConfirmations: number;
  transactionId: string | null;
  explorerUrl: string | null;
  hasScreenshot: boolean;
  customerNotes: string | null;
  status: string;
  rejectionReason: string | null;
  adminNote: string | null;
  submittedAt: string | null;
  verifiedByEmail: string | null;
  verifiedAt: string | null;
  subscriptionAssigned: boolean;
  subscriptionStartDate: string | null;
  subscriptionEndDate: string | null;
  btcpayStatus: string | null;
  additionalStatus: string | null;
  paidLate: boolean;
  paidOver: boolean;
  paidPartial: boolean;
  reviewReason: string | null;
  activated: boolean;
  checkoutUrl: string | null;
  createdAt: string;
}

interface AdminUserRow {
  id: string;
  name: string | null;
  email: string | null;
  storedPlan: UserPlan;
  effectivePlan: UserPlan;
  planExpired: boolean;
  activatedAt?: string | null;
  formattedStartDate?: string | null;
  formattedEndDate?: string | null;
  remainingLabel?: string;
  planExpiresAt: string | null;
  subscriptionStatus: string;
  subscriptionId?: string | null;
  quota?: {
    siteScansLimit: number;
    siteScansUsed: number;
    siteScansRemaining: number;
    siteScansBonus: number;
    siteScansWindow: 'week' | 'month';
    aiLimit: number;
    aiUsed: number;
    aiRemaining: number;
    aiBonus: number;
    nextResetAt: string;
    totalAllocatedMonths: number;
    totalSiteScansEntitled: number;
    totalAiSuggestionsEntitled: number;
  };
}

interface AdminQuotaAllocationRow {
  id: string;
  allocationRef: string;
  userId: string;
  userLabel: string;
  paymentReference: string | null;
  source: string;
  planId: UserPlan;
  billingMonths: number;
  durationDays: number;
  cycleStart: string;
  cycleEnd: string;
  monthlySiteScansQuota: number;
  totalSiteScansAllocated: number;
  monthlyAiSuggestionsQuota: number;
  totalAiSuggestionsAllocated: number;
  note: string | null;
  allocatedByEmail: string | null;
  createdAt: string;
}

interface AdminHistoryRow {
  id: string;
  userId: string;
  userLabel: string;
  planId: UserPlan;
  paymentReference: string | null;
  startDate: string;
  endDate: string | null;
  status: string;
  note: string | null;
  assignedByEmail: string | null;
  createdAt: string;
}

interface AuditLogRow {
  id: string;
  actorEmail: string | null;
  action: string;
  targetType?: string;
  targetId?: string;
  details: Record<string, unknown>;
  createdAt: string;
}

interface ManualAssetEditorRow {
  id: string;
  symbol: string;
  network: NetworkKey;
  networkLabel?: string;
  receivingAddress: string;
  instructions: string;
  minConfirmations: number;
  enabled: boolean;
  qrDataUrl?: string | null;
}

interface WalletSettings {
  manualCryptoEnabled: boolean;
  btcpayEnabled: boolean;
  manualAssets: ManualAssetEditorRow[];
  btcpay: {
    serverUrl: string;
    storeId: string;
    network: 'testnet' | 'regtest';
    hasApiKey: boolean;
    hasWebhookSecret: boolean;
    resolvedSource: 'db' | 'env' | 'none';
    resolvedConfigured: boolean;
  };
  btcReceivingAddress: string;
  network: 'mainnet' | 'testnet' | 'regtest';
  paymentInstructions: string;
  minConfirmations: number;
  quoteValidityMinutes: number;
  supportedCurrency: 'INR';
  updatedByEmail: string | null;
  updatedAt: string;
  qrPreviewDataUrl: string | null;
}

function toDateInputValue(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function AdminDashboardClient() {
  const [tab, setTab] = useState<AdminTab>('payments');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Payments tab
  const [filter, setFilter] = useState<PaymentFilter>('all');
  const [methodFilter, setMethodFilter] = useState<MethodFilter>('all');
  const [payments, setPayments] = useState<AdminPaymentRow[]>([]);
  const [selected, setSelected] = useState<AdminPaymentRow | null>(null);
  const [adminNote, setAdminNote] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [busyAction, setBusyAction] = useState(false);

  // Separate Assign Subscription form (inside manual payment detail)
  const [assignPlan, setAssignPlan] = useState<'pro' | 'agency' | 'free'>('pro');
  const [assignStart, setAssignStart] = useState(toDateInputValue(new Date()));
  const [assignEnd, setAssignEnd] = useState(
    toDateInputValue(new Date(Date.now() + 30 * 86_400_000))
  );

  // Subscriptions tab
  const [userSearch, setUserSearch] = useState('');
  const [subStatusFilter, setSubStatusFilter] = useState('ALL');
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [history, setHistory] = useState<AdminHistoryRow[]>([]);
  const [quotaAllocations, setQuotaAllocations] = useState<AdminQuotaAllocationRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [editUserId, setEditUserId] = useState('');
  const [editAction, setEditAction] = useState<
    'assign' | 'change' | 'extend' | 'shorten' | 'renew' | 'cancel' | 'revoke'
  >('assign');
  const [editPlan, setEditPlan] = useState<UserPlan>('pro');
  const [editExtendMonths, setEditExtendMonths] = useState(3);
  const [editExtendDays, setEditExtendDays] = useState(0);
  const [editStart, setEditStart] = useState(toDateInputValue(new Date()));
  const [editEnd, setEditEnd] = useState(toDateInputValue(new Date(Date.now() + 30 * 86_400_000)));
  const [editNote, setEditNote] = useState('');
  // Manual quota adjustment state
  const [adjUserId, setAdjUserId] = useState('');
  const [adjScansDelta, setAdjScansDelta] = useState(0);
  const [adjAiDelta, setAdjAiDelta] = useState(0);
  const [adjReason, setAdjReason] = useState('');

  // Payment & Wallet settings tab
  const [settings, setSettings] = useState<WalletSettings | null>(null);
  const [settingsAudit, setSettingsAudit] = useState<AuditLogRow[]>([]);
  const [manualCryptoEnabled, setManualCryptoEnabled] = useState(true);
  const [btcpayEnabled, setBtcpayEnabled] = useState(false);
  const [manualAssets, setManualAssets] = useState<ManualAssetEditorRow[]>([]);
  const [btcpayServerUrl, setBtcpayServerUrl] = useState('');
  const [btcpayStoreId, setBtcpayStoreId] = useState('');
  const [btcpayNetwork, setBtcpayNetwork] = useState<'testnet' | 'regtest'>('testnet');
  const [btcpayApiKeyInput, setBtcpayApiKeyInput] = useState('');
  const [btcpayWebhookInput, setBtcpayWebhookInput] = useState('');
  const [testingBtcpay, setTestingBtcpay] = useState(false);
  const [btcpayTestResult, setBtcpayTestResult] = useState<{ ok: boolean; text: string } | null>(
    null
  );
  const [instructions, setInstructions] = useState('');
  const [minConf, setMinConf] = useState(1);
  const [quoteMins, setQuoteMins] = useState(30);

  const loadPayments = useCallback(async () => {
    const res = await fetch(
      `/api/admin/payments?status=${encodeURIComponent(filter)}&method=${encodeURIComponent(methodFilter)}`,
      { cache: 'no-store' }
    );
    const data = (await res.json()) as { payments?: AdminPaymentRow[]; error?: string };
    if (!res.ok) {
      setError(data.error ?? 'Failed to load payment requests.');
      return;
    }
    setPayments(data.payments ?? []);
    if (selected) {
      const updated = (data.payments ?? []).find((p) => p.id === selected.id) ?? null;
      setSelected(updated);
    }
  }, [filter, methodFilter, selected]);

  const loadSubscriptions = useCallback(async () => {
    const params = new URLSearchParams();
    if (userSearch.trim()) params.set('search', userSearch.trim());
    if (subStatusFilter !== 'ALL') params.set('status', subStatusFilter);
    const qs = params.toString() ? `?${params.toString()}` : '';
    const res = await fetch(`/api/admin/subscriptions${qs}`, { cache: 'no-store' });
    const data = (await res.json()) as {
      users?: AdminUserRow[];
      history?: AdminHistoryRow[];
      quotaAllocations?: AdminQuotaAllocationRow[];
      auditLogs?: AuditLogRow[];
      error?: string;
    };
    if (!res.ok) {
      setError(data.error ?? 'Failed to load subscriptions.');
      return;
    }
    setUsers(data.users ?? []);
    setHistory(data.history ?? []);
    setQuotaAllocations(data.quotaAllocations ?? []);
    setAuditLogs(data.auditLogs ?? []);
  }, [userSearch, subStatusFilter]);

  const loadSettings = useCallback(async () => {
    const res = await fetch('/api/admin/settings', { cache: 'no-store' });
    const data = (await res.json()) as {
      settings?: WalletSettings;
      auditLogs?: AuditLogRow[];
      error?: string;
    };
    if (!res.ok || !data.settings) {
      setError(data.error ?? 'Failed to load payment settings.');
      return;
    }
    setSettings(data.settings);
    setSettingsAudit(data.auditLogs ?? []);
    setManualCryptoEnabled(data.settings.manualCryptoEnabled);
    setBtcpayEnabled(data.settings.btcpayEnabled);
    setManualAssets(data.settings.manualAssets ?? []);
    setBtcpayServerUrl(data.settings.btcpay.serverUrl);
    setBtcpayStoreId(data.settings.btcpay.storeId);
    setBtcpayNetwork(data.settings.btcpay.network);
    setBtcpayApiKeyInput('');
    setBtcpayWebhookInput('');
    setInstructions(data.settings.paymentInstructions);
    setMinConf(data.settings.minConfirmations);
    setQuoteMins(data.settings.quoteValidityMinutes);
  }, []);

  useEffect(() => {
    if (tab === 'payments') void loadPayments();
    if (tab === 'subscriptions') void loadSubscriptions();
    if (tab === 'wallet') void loadSettings();
  }, [tab, loadPayments, loadSubscriptions, loadSettings]);

  function openPaymentDetail(p: AdminPaymentRow) {
    setSelected(p);
    setAdminNote(p.adminNote ?? '');
    setRejectReason(p.rejectionReason ?? '');
    setAssignPlan(p.subscriptionPlanId);
    const start = new Date();
    setAssignStart(toDateInputValue(start));
    setAssignEnd(toDateInputValue(new Date(start.getTime() + p.durationDays * 86_400_000)));
  }

  async function handleApprove() {
    if (!selected || selected.paymentMethod !== 'manual_crypto') return;
    setError(null);
    setNotice(null);
    setBusyAction(true);
    try {
      const res = await fetch(`/api/admin/payments/${encodeURIComponent(selected.id)}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ adminNote: adminNote.trim() || undefined }),
      });
      const data = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) {
        setError(data.error ?? 'Could not approve payment.');
      } else {
        setNotice(data.message ?? 'Payment approved.');
        await loadPayments();
      }
    } finally {
      setBusyAction(false);
    }
  }

  async function handleReject() {
    if (!selected || selected.paymentMethod !== 'manual_crypto') return;
    setError(null);
    setNotice(null);
    setBusyAction(true);
    try {
      const res = await fetch(`/api/admin/payments/${encodeURIComponent(selected.id)}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rejectionReason: rejectReason.trim() }),
      });
      const data = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) {
        setError(data.error ?? 'Could not reject payment.');
      } else {
        setNotice(data.message ?? 'Payment rejected.');
        await loadPayments();
      }
    } finally {
      setBusyAction(false);
    }
  }

  async function handleAssignFromPayment(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!selected || selected.paymentMethod !== 'manual_crypto') return;
    setError(null);
    setNotice(null);
    setBusyAction(true);
    try {
      const res = await fetch('/api/admin/subscriptions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: selected.userId,
          planId: assignPlan,
          action: 'assign',
          startDate: new Date(`${assignStart}T00:00:00.000Z`).toISOString(),
          endDate:
            assignPlan === 'free' ? null : new Date(`${assignEnd}T23:59:59.000Z`).toISOString(),
          paymentId: selected.id,
          note: adminNote.trim() || `Assigned for verified payment ${selected.paymentReference}`,
        }),
      });
      const data = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) {
        setError(data.error ?? 'Could not assign subscription.');
      } else {
        setNotice(data.message ?? 'Subscription activated.');
        window.dispatchEvent(new Event('seo-doctor:subscription-updated'));
        await loadPayments();
      }
    } finally {
      setBusyAction(false);
    }
  }

  async function handleManageSubscription(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editUserId) {
      setError('Select a user first.');
      return;
    }
    setError(null);
    setNotice(null);
    setBusyAction(true);
    try {
      const useDuration = editAction === 'extend' || (editAction === 'renew' && (editExtendMonths > 0 || editExtendDays > 0));
      const res = await fetch('/api/admin/subscriptions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: editUserId,
          planId: editAction === 'revoke' || editAction === 'cancel' ? 'free' : editPlan,
          action: editAction,
          startDate: new Date(`${editStart}T00:00:00.000Z`).toISOString(),
          extendMonths: useDuration && editExtendMonths > 0 ? Number(editExtendMonths) : undefined,
          extendDays: useDuration && editExtendMonths <= 0 && editExtendDays > 0 ? Number(editExtendDays) : undefined,
          endDate:
            editAction === 'revoke' ||
            editAction === 'cancel' ||
            useDuration ||
            editPlan === 'free'
              ? null
              : new Date(`${editEnd}T23:59:59.000Z`).toISOString(),
          note: editNote.trim() || undefined,
          cancellationReason:
            editAction === 'revoke' || editAction === 'cancel'
              ? editNote.trim() || undefined
              : undefined,
        }),
      });
      const data = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) {
        setError(data.error ?? 'Could not update subscription.');
      } else {
        setNotice(data.message ?? 'Subscription updated.');
        setEditNote('');
        window.dispatchEvent(new Event('seo-doctor:subscription-updated'));
        await loadSubscriptions();
      }
    } finally {
      setBusyAction(false);
    }
  }

  async function handleAdjustQuota(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!adjUserId) {
      setError('Select a user to adjust quota.');
      return;
    }
    setError(null);
    setNotice(null);
    setBusyAction(true);
    try {
      const res = await fetch('/api/admin/subscriptions/quota', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: adjUserId,
          siteScansDelta: Number(adjScansDelta) || 0,
          aiSuggestionsDelta: Number(adjAiDelta) || 0,
          reason: adjReason.trim(),
        }),
      });
      const data = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) {
        setError(data.error ?? 'Could not adjust quota.');
      } else {
        setNotice(data.message ?? 'Quota adjusted.');
        setAdjScansDelta(0);
        setAdjAiDelta(0);
        setAdjReason('');
        window.dispatchEvent(new Event('seo-doctor:subscription-updated'));
        await loadSubscriptions();
      }
    } finally {
      setBusyAction(false);
    }
  }

  function handleAddAsset() {
    const id = `asset-${Date.now()}`;
    setManualAssets((prev) => [
      ...prev,
      {
        id,
        symbol: 'USDT',
        network: 'trc20',
        receivingAddress: '',
        instructions: '',
        minConfirmations: 1,
        enabled: true,
      },
    ]);
  }

  function handleUpdateAsset(index: number, patch: Partial<ManualAssetEditorRow>) {
    setManualAssets((prev) =>
      prev.map((row, idx) => (idx === index ? { ...row, ...patch } : row))
    );
  }

  function handleRemoveAsset(index: number) {
    setManualAssets((prev) => prev.filter((_, idx) => idx !== index));
  }

  async function handleSaveSettings(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBtcpayTestResult(null);
    setBusyAction(true);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          manualCryptoEnabled,
          btcpayEnabled,
          manualAssets: manualAssets.map((a) => ({
            id: a.id,
            symbol: a.symbol,
            network: a.network,
            receivingAddress: a.receivingAddress,
            instructions: a.instructions,
            minConfirmations: Number(a.minConfirmations) || 1,
            enabled: a.enabled,
          })),
          btcpay: {
            serverUrl: btcpayServerUrl.trim(),
            storeId: btcpayStoreId.trim(),
            network: btcpayNetwork,
            ...(btcpayApiKeyInput.trim() ? { apiKey: btcpayApiKeyInput.trim() } : {}),
            ...(btcpayWebhookInput.trim() ? { webhookSecret: btcpayWebhookInput.trim() } : {}),
          },
          paymentInstructions: instructions.trim(),
          minConfirmations: Number(minConf),
          quoteValidityMinutes: Number(quoteMins),
        }),
      });
      const data = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) {
        setError(data.error ?? 'Could not save payment settings.');
      } else {
        setNotice(data.message ?? 'Payment settings saved.');
        await loadSettings();
      }
    } finally {
      setBusyAction(false);
    }
  }

  async function handleTestBtcpay() {
    setBtcpayTestResult(null);
    setTestingBtcpay(true);
    try {
      const res = await fetch('/api/admin/btcpay/test', { method: 'POST' });
      const data = (await res.json()) as { ok?: boolean; message?: string; error?: string };
      if (res.ok && data.ok) {
        setBtcpayTestResult({ ok: true, text: data.message ?? 'Connected to BTCPay Server.' });
      } else {
        setBtcpayTestResult({ ok: false, text: data.error ?? 'BTCPay connection failed.' });
      }
    } catch {
      setBtcpayTestResult({ ok: false, text: 'Network error testing BTCPay connectivity.' });
    } finally {
      setTestingBtcpay(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Tabs */}
      <div className="flex flex-wrap gap-1 border-b border-[#D8D8D0] pb-3" role="tablist">
        {(
          [
            { id: 'payments', label: 'Payment Verification', icon: ShieldAlert },
            { id: 'subscriptions', label: 'Subscriptions', icon: Users },
            { id: 'wallet', label: 'Payment & Wallet Settings', icon: Settings },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setError(null);
                setNotice(null);
                setTab(item.id);
              }}
              className={`inline-flex items-center gap-2 border px-4 py-2 font-mono text-xs font-semibold uppercase tracking-wider transition motion-reduce:transition-none ${
                active
                  ? 'border-[#0A0A0A] bg-[#0A0A0A] text-white'
                  : 'border-[#D8D8D0] bg-white text-[#5A5A55] hover:border-[#0A0A0A] hover:text-[#0A0A0A]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              {item.label}
            </button>
          );
        })}
      </div>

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

      {/* TAB 1: UNIFIED PAYMENT HISTORY & VERIFICATION */}
      {tab === 'payments' && (
        <div className="space-y-6">
          <section className="border border-[#D8D8D0] bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8E8E0] pb-4">
              <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
                Unified Payment Requests
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={methodFilter}
                  onChange={(e) => {
                    setMethodFilter(e.target.value as MethodFilter);
                    setSelected(null);
                  }}
                  aria-label="Filter payments by method"
                  className="border border-[#D8D8D0] bg-[#F5F5F2] px-2.5 py-1 font-mono text-[10px] font-semibold uppercase"
                >
                  <option value="all">All Methods</option>
                  <option value="manual_crypto">Manual Crypto</option>
                  <option value="btcpay">BTCPay Server</option>
                </select>
                <div className="flex flex-wrap gap-1">
                  {(
                    ['all', 'pending', 'approved', 'settled', 'underpaid', 'needs_review', 'rejected', 'expired'] as const
                  ).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setFilter(f)}
                      className={`border px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider ${
                        filter === f
                          ? 'border-[#0A0A0A] bg-[#0A0A0A] text-white'
                          : 'border-[#D8D8D0] bg-[#F5F5F2] text-[#5A5A55] hover:border-[#0A0A0A]'
                      }`}
                    >
                      {f.replace('_', ' ')}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {payments.length === 0 ? (
              <p className="mt-4 border border-dashed border-[#D8D8D0] p-6 text-center text-sm text-[#5A5A55]">
                No payment records match this filter.
              </p>
            ) : (
              <div className="mt-4 overflow-x-auto border border-[#D8D8D0]">
                <table className="min-w-full divide-y divide-[#E8E8E0] text-left text-xs">
                  <thead className="bg-[#F5F5F2] font-mono text-[10px] font-semibold uppercase tracking-widest text-[#5A5A55]">
                    <tr>
                      <th className="px-3 py-2.5">Ref / Invoice</th>
                      <th className="px-3 py-2.5">Method</th>
                      <th className="px-3 py-2.5">Customer</th>
                      <th className="px-3 py-2.5">Plan</th>
                      <th className="px-3 py-2.5">Crypto (sent / exp)</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5">Created</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E8E8E0] bg-white">
                    {payments.map((p) => (
                      <tr key={`${p.paymentMethod}-${p.id}`} className="hover:bg-[#F5F5F2]/60">
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono">
                          <button
                            type="button"
                            onClick={() => openPaymentDetail(p)}
                            className="font-semibold text-[#0A0A0A] underline decoration-[#D8D8D0] underline-offset-2 hover:text-[#FF3E00]"
                          >
                            {p.paymentReference.length > 18
                              ? `${p.paymentReference.slice(0, 14)}…`
                              : p.paymentReference}
                          </button>
                        </td>
                        <td className="px-3 py-2.5">
                          <span className="border border-[#D8D8D0] bg-[#F5F5F2] px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase text-[#0A0A0A]">
                            {p.paymentMethod === 'btcpay' ? 'BTCPay' : 'Manual'}
                          </span>
                          <div className="mt-0.5 font-mono text-[10px] text-[#767670]">
                            {p.cryptoAsset} · {p.networkLabel}
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-[#0A0A0A]">
                            {p.customerName ?? '—'}
                          </div>
                          <div className="font-mono text-[10px] text-[#767670]">
                            {p.customerEmail ?? p.userId}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono uppercase text-[#5A5A55]">
                          {p.subscriptionPlanId} ({p.duration})
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono tabular-nums text-[#0A0A0A]">
                          {p.submittedAmountBtc ?? '—'} / {p.expectedAmountBtc} {p.cryptoAsset}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5">
                          <div className="flex flex-wrap items-center gap-1">
                            {(() => {
                              const pm = mapPaymentStatus(p.status);
                              return <StatusBadge tone={pm.tone} label={pm.label} />;
                            })()}
                            {p.activated && <StatusBadge tone="success" label="Active" />}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[10px] text-[#767670]">
                          {new Date(p.submittedAt ?? p.createdAt).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* READ-ONLY BTCPAY INVOICE REVIEW PANEL (kept strictly separate from manual workflow) */}
          {selected && selected.paymentMethod === 'btcpay' && (
            <section className="border-2 border-[#0A0A0A] bg-white p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8E8E0] pb-4">
                <div>
                  <span className="font-mono text-[10px] uppercase tracking-widest text-[#FF3E00]">
                    BTCPay Invoice Review (Read-Only · Automated Workflow)
                  </span>
                  <h3 className="text-xl font-bold text-[#0A0A0A]">{selected.invoiceId}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="border border-[#D8D8D0] px-3 py-1 font-mono text-[10px] uppercase tracking-wider text-[#5A5A55]"
                >
                  Close
                </button>
              </div>
              <div className="mt-4 grid gap-3 border border-[#D8D8D0] bg-[#F5F5F2] p-4 text-xs sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <div className="font-mono text-[10px] uppercase text-[#767670]">Customer</div>
                  <div className="mt-0.5 font-semibold text-[#0A0A0A]">
                    {selected.customerName ?? '—'} ({selected.customerEmail ?? '—'})
                  </div>
                </div>
                <div>
                  <div className="font-mono text-[10px] uppercase text-[#767670]">Plan / INR</div>
                  <div className="mt-0.5 font-mono uppercase text-[#0A0A0A]">
                    {selected.subscriptionPlanId} ({selected.duration} · ₹{selected.expectedAmountInr})
                  </div>
                </div>
                <div>
                  <div className="font-mono text-[10px] uppercase text-[#767670]">BTCPay Status</div>
                  <div className="mt-0.5 font-mono text-[#0A0A0A]">
                    {selected.btcpayStatus ?? '—'} ({selected.additionalStatus ?? 'None'})
                  </div>
                </div>
                <div>
                  <div className="font-mono text-[10px] uppercase text-[#767670]">Flags</div>
                  <div className="mt-0.5 font-mono text-[#0A0A0A]">
                    Late: {selected.paidLate ? 'YES' : 'no'} · Over: {selected.paidOver ? 'YES' : 'no'} · Partial: {selected.paidPartial ? 'YES' : 'no'}
                  </div>
                </div>
                <div>
                  <div className="font-mono text-[10px] uppercase text-[#767670]">Expected / Paid BTC</div>
                  <div className="mt-0.5 font-mono tabular-nums text-[#0A0A0A]">
                    {selected.expectedAmountBtc} / {selected.submittedAmountBtc ?? '0'} BTC
                  </div>
                </div>
                <div>
                  <div className="font-mono text-[10px] uppercase text-[#767670]">Activated</div>
                  <div className="mt-0.5 font-mono text-[#0A0A0A]">
                    {selected.activated ? 'Yes (via signed webhook / CLI)' : 'No'}
                  </div>
                </div>
                {selected.reviewReason && (
                  <div className="sm:col-span-2 lg:col-span-3">
                    <div className="font-mono text-[10px] uppercase text-[#7C4A03]">Review Reason</div>
                    <div className="mt-0.5 text-[#7C4A03]">{selected.reviewReason}</div>
                  </div>
                )}
              </div>
              <p className="mt-3 text-xs text-[#5A5A55]">
                BTCPay invoices are verified automatically via signed webhooks and re-fetched
                server-side. Manual review holds (<code>needs_review</code> / <code>underpaid</code>)
                must be resolved via CLI script <code>scripts/review-payment.ts</code>.
              </p>
              {selected.checkoutUrl && (
                <a
                  href={selected.checkoutUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 inline-flex items-center gap-1 border border-[#0A0A0A] bg-white px-3 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#0A0A0A] hover:bg-[#0A0A0A] hover:text-white"
                >
                  Open BTCPay Invoice <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              )}
            </section>
          )}

          {/* MANUAL CRYPTO VERIFICATION DETAIL */}
          {selected && selected.paymentMethod === 'manual_crypto' && (
            <section className="border-2 border-[#0A0A0A] bg-white p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8E8E0] pb-4">
                <div>
                  <span className="font-mono text-[10px] uppercase tracking-widest text-[#FF3E00]">
                    Manual Crypto Verification Detail
                  </span>
                  <h3 className="text-xl font-bold text-[#0A0A0A]">{selected.paymentReference}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="border border-[#D8D8D0] px-3 py-1 font-mono text-[10px] uppercase tracking-wider text-[#5A5A55]"
                >
                  Close
                </button>
              </div>

              <div className="mt-5 grid gap-6 lg:grid-cols-12">
                <div className="space-y-4 lg:col-span-7">
                  <div className="grid gap-3 border border-[#D8D8D0] bg-[#F5F5F2] p-4 text-xs sm:grid-cols-2">
                    <div>
                      <div className="font-mono text-[10px] uppercase text-[#767670]">Customer</div>
                      <div className="mt-0.5 font-semibold text-[#0A0A0A]">
                        {selected.customerName ?? '—'} ({selected.customerEmail ?? '—'})
                      </div>
                    </div>
                    <div>
                      <div className="font-mono text-[10px] uppercase text-[#767670]">Selected Plan</div>
                      <div className="mt-0.5 font-mono uppercase text-[#0A0A0A]">
                        {selected.subscriptionPlanId} ({selected.duration} · ₹{selected.expectedAmountInr}
                        {selected.usdEquivalent != null ? ` / $${selected.usdEquivalent.toFixed(2)}` : ''})
                      </div>
                    </div>
                    <div>
                      <div className="font-mono text-[10px] uppercase text-[#767670]">
                        Expected / Submitted {selected.cryptoAsset}
                      </div>
                      <div className="mt-0.5 font-mono font-bold tabular-nums text-[#0A0A0A]">
                        {selected.expectedAmountBtc} / {selected.submittedAmountBtc ?? '—'}{' '}
                        {selected.cryptoAsset}
                      </div>
                    </div>
                    <div>
                      <div className="font-mono text-[10px] uppercase text-[#767670]">Network / Min Conf</div>
                      <div className="mt-0.5 font-mono text-[#0A0A0A]">
                        {selected.networkLabel} · {selected.minConfirmations}+ conf
                      </div>
                    </div>
                    <div className="sm:col-span-2">
                      <div className="font-mono text-[10px] uppercase text-[#767670]">Receiving Address</div>
                      <div className="mt-0.5 break-all font-mono text-[#0A0A0A]">
                        {selected.btcReceivingAddress}
                      </div>
                    </div>
                    <div className="sm:col-span-2">
                      <div className="font-mono text-[10px] uppercase text-[#767670]">TXID</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2">
                        <code className="break-all font-mono text-[#0A0A0A]">
                          {selected.transactionId ?? 'Not submitted'}
                        </code>
                        {selected.explorerUrl && (
                          <a
                            href={selected.explorerUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 border border-[#0A0A0A] bg-white px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#FF3E00] hover:bg-[#0A0A0A] hover:text-white"
                          >
                            Verify on Explorer <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </a>
                        )}
                      </div>
                    </div>
                    {selected.customerNotes && (
                      <div className="sm:col-span-2">
                        <div className="font-mono text-[10px] uppercase text-[#767670]">Customer Notes</div>
                        <div className="mt-0.5 text-[#0A0A0A]">{selected.customerNotes}</div>
                      </div>
                    )}
                  </div>

                  {/* Mandatory manual checklist */}
                  <div className="border border-[#E5A50A]/60 bg-[#E5A50A]/10 p-4 text-xs text-[#7C4A03]">
                    <div className="font-mono text-[10px] font-bold uppercase tracking-widest">
                      Independent Blockchain Checklist (Screenshots alone are NOT proof)
                    </div>
                    <ol className="mt-2 list-decimal space-y-1 pl-4">
                      <li>Transaction exists on the explorer.</li>
                      <li>Correct asset &amp; network ({selected.cryptoAsset} · {selected.networkLabel}).</li>
                      <li>Receiving address matches the configured wallet address above.</li>
                      <li>Amount received meets or exceeds {selected.expectedAmountBtc} {selected.cryptoAsset}.</li>
                      <li>Confirmations meet or exceed {selected.minConfirmations}.</li>
                      <li>TXID has not been used for another payment request.</li>
                    </ol>
                  </div>

                  {(selected.status === 'pending' || selected.status === 'awaiting_payment') && (
                    <div className="space-y-3 border border-[#D8D8D0] p-4">
                      <div>
                        <label className="block font-mono text-[10px] font-semibold uppercase tracking-widest text-[#5A5A55]">
                          Verification Note (internal)
                        </label>
                        <input
                          type="text"
                          value={adminNote}
                          onChange={(e) => setAdminNote(e.target.value)}
                          placeholder="e.g. Verified confirmations on block explorer"
                          className="mt-1 w-full border border-[#D8D8D0] px-3 py-2 text-xs focus:border-[#0A0A0A] focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="block font-mono text-[10px] font-semibold uppercase tracking-widest text-[#5A5A55]">
                          Rejection Reason (required to reject)
                        </label>
                        <input
                          type="text"
                          value={rejectReason}
                          onChange={(e) => setRejectReason(e.target.value)}
                          placeholder="e.g. Underpaid amount or TXID not found"
                          className="mt-1 w-full border border-[#D8D8D0] px-3 py-2 text-xs focus:border-[#0A0A0A] focus:outline-none"
                        />
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {selected.status === 'pending' && (
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => void handleApprove()}
                            className="inline-flex items-center gap-1.5 bg-[#008A40] px-4 py-2 font-mono text-xs font-semibold uppercase tracking-wider text-white hover:bg-[#006B31] disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Approve Payment
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => void handleReject()}
                          className="inline-flex items-center gap-1.5 border border-[#FF3E00] bg-white px-4 py-2 font-mono text-xs font-semibold uppercase tracking-wider text-[#B82D00] hover:bg-[#FF3E00] hover:text-white disabled:opacity-50"
                        >
                          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          Reject Payment
                        </button>
                      </div>
                    </div>
                  )}

                  {selected.status === 'approved' && (
                    <form
                      onSubmit={handleAssignFromPayment}
                      className="space-y-3 border border-[#008A40]/40 bg-[#00D664]/5 p-4"
                    >
                      <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#006B31]">
                        Separate Step: Assign Subscription
                      </div>
                      <div className="grid gap-3 sm:grid-cols-3">
                        <select
                          value={assignPlan}
                          onChange={(e) => setAssignPlan(e.target.value as 'pro' | 'agency' | 'free')}
                          className="border border-[#D8D8D0] bg-white px-2 py-2 font-mono text-xs"
                        >
                          <option value="pro">Pro</option>
                          <option value="agency">Agency</option>
                          <option value="free">Free</option>
                        </select>
                        <input
                          type="date"
                          value={assignStart}
                          onChange={(e) => setAssignStart(e.target.value)}
                          className="border border-[#D8D8D0] bg-white px-2 py-2 font-mono text-xs"
                        />
                        <input
                          type="date"
                          value={assignEnd}
                          onChange={(e) => setAssignEnd(e.target.value)}
                          className="border border-[#D8D8D0] bg-white px-2 py-2 font-mono text-xs"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={busyAction}
                        className="bg-[#0A0A0A] px-4 py-2 font-mono text-xs font-semibold uppercase tracking-wider text-white hover:bg-[#FF3E00] disabled:opacity-50"
                      >
                        {selected.subscriptionAssigned ? 'Re-assign Subscription' : 'Assign Subscription'}
                      </button>
                    </form>
                  )}
                </div>

                {/* Screenshot preview */}
                <div className="lg:col-span-5">
                  <div className="border border-[#D8D8D0] bg-[#F5F5F2] p-4">
                    <div className="mb-2 font-mono text-[10px] font-semibold uppercase tracking-widest text-[#767670]">
                      Uploaded Screenshot (Untrusted)
                    </div>
                    {selected.hasScreenshot ? (
                      <a
                        href={`/api/payments/manual/${encodeURIComponent(selected.id)}/screenshot`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={`/api/payments/manual/${encodeURIComponent(selected.id)}/screenshot`}
                          alt={`Payment proof screenshot for ${selected.paymentReference}`}
                          className="max-h-96 w-full border border-[#D8D8D0] bg-white object-contain"
                        />
                      </a>
                    ) : (
                      <p className="py-10 text-center font-mono text-xs text-[#767670]">
                        No screenshot uploaded yet.
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </section>
          )}
        </div>
      )}

      {/* TAB 2: SUBSCRIPTIONS */}
      {tab === 'subscriptions' && (
        <div className="space-y-6">
          <section className="border border-[#D8D8D0] bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8E8E0] pb-4">
              <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
                Manual Subscription Management
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={subStatusFilter}
                  onChange={(e) => setSubStatusFilter(e.target.value)}
                  aria-label="Filter subscriptions by status"
                  className="border border-[#D8D8D0] bg-[#F5F5F2] px-2.5 py-1.5 font-mono text-[11px]"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="PENDING">PENDING</option>
                  <option value="EXPIRED">EXPIRED</option>
                  <option value="CANCELLED">CANCELLED</option>
                  <option value="REVOKED">REVOKED</option>
                </select>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#767670]" aria-hidden="true" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Search email or name…"
                    className="border border-[#D8D8D0] bg-[#F5F5F2] py-1.5 pl-8 pr-3 text-xs focus:border-[#0A0A0A] focus:bg-white focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void loadSubscriptions()}
                  className="border border-[#0A0A0A] px-3 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider"
                >
                  Search
                </button>
              </div>
            </div>

            <form onSubmit={handleManageSubscription} className="mt-5 grid gap-3 border border-[#D8D8D0] bg-[#F5F5F2] p-4 sm:grid-cols-2 lg:grid-cols-6">
              <select
                value={editUserId}
                onChange={(e) => setEditUserId(e.target.value)}
                required
                className="border border-[#D8D8D0] bg-white px-2.5 py-2 font-mono text-xs lg:col-span-2"
              >
                <option value="">Select user…</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.email ?? u.name ?? u.id} ({u.effectivePlan})
                  </option>
                ))}
              </select>
              <select
                value={editAction}
                onChange={(e) =>
                  setEditAction(
                    e.target.value as
                      | 'assign'
                      | 'change'
                      | 'extend'
                      | 'shorten'
                      | 'renew'
                      | 'cancel'
                      | 'revoke'
                  )
                }
                className="border border-[#D8D8D0] bg-white px-2.5 py-2 font-mono text-xs"
              >
                <option value="assign">Activate / Assign</option>
                <option value="change">Change Plan</option>
                <option value="extend">Extend (from expiry)</option>
                <option value="shorten">Shorten Expiry</option>
                <option value="renew">Renew</option>
                <option value="cancel">Cancel</option>
                <option value="revoke">Revoke</option>
              </select>
              <select
                value={editPlan}
                disabled={editAction === 'revoke' || editAction === 'cancel'}
                onChange={(e) => setEditPlan(e.target.value as UserPlan)}
                className="border border-[#D8D8D0] bg-white px-2.5 py-2 font-mono text-xs disabled:opacity-50"
              >
                <option value="free">Free</option>
                <option value="pro">Pro</option>
                <option value="agency">Agency</option>
              </select>
              {editAction === 'extend' || editAction === 'renew' ? (
                <>
                  <input
                    type="number"
                    min={0}
                    max={120}
                    value={editExtendMonths}
                    onChange={(e) => setEditExtendMonths(Number(e.target.value))}
                    aria-label="Months to add"
                    placeholder="Months (e.g. 3)"
                    className="border border-[#D8D8D0] bg-white px-2.5 py-2 font-mono text-xs"
                  />
                  <input
                    type="number"
                    min={0}
                    max={3650}
                    value={editExtendDays}
                    onChange={(e) => setEditExtendDays(Number(e.target.value))}
                    aria-label="Days to add (used if months is 0)"
                    placeholder="Or days (0 = use mo)"
                    className="border border-[#D8D8D0] bg-white px-2.5 py-2 font-mono text-xs"
                  />
                </>
              ) : (
                <>
                  <input
                    type="date"
                    value={editStart}
                    onChange={(e) => setEditStart(e.target.value)}
                    aria-label="Start date"
                    className="border border-[#D8D8D0] bg-white px-2.5 py-2 font-mono text-xs"
                  />
                  <input
                    type="date"
                    value={editEnd}
                    disabled={editAction === 'revoke' || editAction === 'cancel' || editPlan === 'free'}
                    onChange={(e) => setEditEnd(e.target.value)}
                    aria-label="Expiration date"
                    className="border border-[#D8D8D0] bg-white px-2.5 py-2 font-mono text-xs disabled:opacity-50"
                  />
                </>
              )}
              <input
                type="text"
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                placeholder="Audit note (optional)"
                className="border border-[#D8D8D0] bg-white px-2.5 py-2 text-xs sm:col-span-2 lg:col-span-4"
              />
              <button
                type="submit"
                disabled={busyAction}
                className="bg-[#0A0A0A] px-4 py-2 font-mono text-xs font-semibold uppercase tracking-wider text-white hover:bg-[#FF3E00] disabled:opacity-50 sm:col-span-2 lg:col-span-2"
              >
                Apply Change
              </button>
            </form>

            <div className="mt-5 overflow-x-auto border border-[#D8D8D0]">
              <table className="min-w-full divide-y divide-[#E8E8E0] text-left text-xs">
                <thead className="bg-[#F5F5F2] font-mono text-[10px] font-semibold uppercase tracking-widest text-[#5A5A55]">
                  <tr>
                    <th className="px-3 py-2.5">User</th>
                    <th className="px-3 py-2.5">Plan (Effective)</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Expires (UTC)</th>
                    <th className="px-3 py-2.5">Scans (Used / Rem / Lim)</th>
                    <th className="px-3 py-2.5">AI (Used / Rem / Lim)</th>
                    <th className="px-3 py-2.5">Allocated / Next Reset</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8E8E0] bg-white">
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-[#0A0A0A]">{u.name ?? '—'}</div>
                        <div className="font-mono text-[10px] text-[#767670]">{u.email ?? u.id}</div>
                      </td>
                      <td className="px-3 py-2.5 font-mono uppercase text-[#0A0A0A]">
                        {u.storedPlan} ({u.effectivePlan})
                      </td>
                      <td className="px-3 py-2.5">
                        {(() => {
                          const sm = mapSubscriptionStatus(u.subscriptionStatus, {
                            planId: u.storedPlan,
                            isExpired: u.planExpired,
                          });
                          return <StatusBadge tone={sm.tone} label={sm.label} />;
                        })()}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[#5A5A55]">
                        <div>{u.formattedEndDate ?? '—'}</div>
                        <div className="text-[10px] text-[#767670]">{u.remainingLabel ?? '—'}</div>
                      </td>
                      <td className="px-3 py-2.5 font-mono tabular-nums text-[#0A0A0A]">
                        {u.quota
                          ? `${u.quota.siteScansUsed} / ${u.quota.siteScansRemaining} / ${u.quota.siteScansLimit}${u.quota.siteScansBonus ? ` (${u.quota.siteScansBonus > 0 ? '+' : ''}${u.quota.siteScansBonus})` : ''}`
                          : '—'}
                      </td>
                      <td className="px-3 py-2.5 font-mono tabular-nums text-[#0A0A0A]">
                        {u.quota
                          ? `${u.quota.aiUsed} / ${u.quota.aiRemaining} / ${u.quota.aiLimit}${u.quota.aiBonus ? ` (${u.quota.aiBonus > 0 ? '+' : ''}${u.quota.aiBonus})` : ''}`
                          : '—'}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[10px] text-[#5A5A55]">
                        <div>
                          {u.quota && u.quota.totalAllocatedMonths > 0
                            ? `${u.quota.totalAllocatedMonths} mo (${u.quota.totalSiteScansEntitled} scans)`
                            : 'Default'}
                        </div>
                        <div className="text-[#767670]">
                          Reset: {u.quota ? u.quota.nextResetAt.slice(0, 10) : '—'}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Manual Quota Adjustment (logged to audit history & quota_allocations) */}
            <form
              onSubmit={handleAdjustQuota}
              className="mt-5 grid gap-3 border border-[#D8D8D0] bg-[#F5F5F2] p-4 sm:grid-cols-2 lg:grid-cols-6"
            >
              <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#0A0A0A] sm:col-span-2 lg:col-span-6">
                Manual Current-Cycle Quota Adjustment (Audited)
              </div>
              <select
                value={adjUserId}
                onChange={(e) => setAdjUserId(e.target.value)}
                required
                className="border border-[#D8D8D0] bg-white px-2.5 py-2 font-mono text-xs lg:col-span-2"
              >
                <option value="">Select user…</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.email ?? u.name ?? u.id} ({u.effectivePlan})
                  </option>
                ))}
              </select>
              <input
                type="number"
                value={adjScansDelta}
                onChange={(e) => setAdjScansDelta(Number(e.target.value))}
                aria-label="Site scans delta"
                placeholder="Scans +/-"
                className="border border-[#D8D8D0] bg-white px-2.5 py-2 font-mono text-xs"
              />
              <input
                type="number"
                value={adjAiDelta}
                onChange={(e) => setAdjAiDelta(Number(e.target.value))}
                aria-label="AI suggestions delta"
                placeholder="AI +/-"
                className="border border-[#D8D8D0] bg-white px-2.5 py-2 font-mono text-xs"
              />
              <input
                type="text"
                required
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
                placeholder="Reason (required for audit log)"
                className="border border-[#D8D8D0] bg-white px-2.5 py-2 text-xs lg:col-span-2"
              />
              <button
                type="submit"
                disabled={busyAction}
                className="bg-[#0A0A0A] px-4 py-2 font-mono text-xs font-semibold uppercase tracking-wider text-white hover:bg-[#FF3E00] disabled:opacity-50 sm:col-span-2 lg:col-span-2"
              >
                Adjust Quota
              </button>
            </form>
          </section>

          <section className="border border-[#D8D8D0] bg-white p-6">
            <h2 className="border-b border-[#E8E8E0] pb-3 font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
              Quota Allocation History ({quotaAllocations.length})
            </h2>
            {quotaAllocations.length === 0 ? (
              <p className="mt-3 font-mono text-xs text-[#767670]">
                No quota allocations recorded yet.
              </p>
            ) : (
              <div className="mt-4 overflow-x-auto border border-[#D8D8D0]">
                <table className="min-w-full divide-y divide-[#E8E8E0] text-left text-xs font-mono">
                  <thead className="bg-[#F5F5F2] text-[10px] uppercase tracking-widest text-[#5A5A55]">
                    <tr>
                      <th className="px-3 py-2">User</th>
                      <th className="px-3 py-2">Source</th>
                      <th className="px-3 py-2">Plan / Mo</th>
                      <th className="px-3 py-2">Scans Allocated</th>
                      <th className="px-3 py-2">AI Allocated</th>
                      <th className="px-3 py-2">Cycle Window (UTC)</th>
                      <th className="px-3 py-2">Payment Ref</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E8E8E0] bg-white">
                    {quotaAllocations.map((a) => (
                      <tr key={a.id}>
                        <td className="px-3 py-2">{a.userLabel}</td>
                        <td className="px-3 py-2 uppercase">{a.source}</td>
                        <td className="px-3 py-2 uppercase">
                          {a.planId} ({a.billingMonths > 0 ? `${a.billingMonths} mo` : 'adj'})
                        </td>
                        <td className="px-3 py-2 tabular-nums">
                          {a.totalSiteScansAllocated}
                          {a.billingMonths > 1 ? ` (${a.monthlySiteScansQuota}/mo)` : ''}
                        </td>
                        <td className="px-3 py-2 tabular-nums">
                          {a.totalAiSuggestionsAllocated}
                          {a.billingMonths > 1 ? ` (${a.monthlyAiSuggestionsQuota}/mo)` : ''}
                        </td>
                        <td className="px-3 py-2 text-[#5A5A55]">
                          {a.cycleStart.slice(0, 10)} → {a.cycleEnd.slice(0, 10)}
                        </td>
                        <td className="px-3 py-2 text-[#767670]">
                          {a.paymentReference ?? a.allocationRef.slice(0, 18)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="border border-[#D8D8D0] bg-white p-6">
            <h2 className="border-b border-[#E8E8E0] pb-3 font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
              Subscription History &amp; Audit Log
            </h2>
            <div className="mt-4 overflow-x-auto border border-[#D8D8D0]">
              <table className="min-w-full divide-y divide-[#E8E8E0] text-left text-xs font-mono">
                <thead className="bg-[#F5F5F2] text-[10px] uppercase tracking-widest text-[#5A5A55]">
                  <tr>
                    <th className="px-3 py-2">User</th>
                    <th className="px-3 py-2">Plan</th>
                    <th className="px-3 py-2">Action</th>
                    <th className="px-3 py-2">Payment Ref</th>
                    <th className="px-3 py-2">Range</th>
                    <th className="px-3 py-2">Admin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8E8E0] bg-white">
                  {history.map((h) => (
                    <tr key={h.id}>
                      <td className="px-3 py-2">{h.userLabel}</td>
                      <td className="px-3 py-2 uppercase">{h.planId}</td>
                      <td className="px-3 py-2 uppercase">{h.status}</td>
                      <td className="px-3 py-2">{h.paymentReference ?? '—'}</td>
                      <td className="px-3 py-2">
                        {new Date(h.startDate).toLocaleDateString()} →{' '}
                        {h.endDate ? new Date(h.endDate).toLocaleDateString() : '∞'}
                      </td>
                      <td className="px-3 py-2 text-[#767670]">{h.assignedByEmail ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {auditLogs.length > 0 && (
              <div className="mt-5">
                <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#767670]">
                  Recent Admin Audit Entries
                </div>
                <ul className="mt-2 space-y-1 font-mono text-[11px] text-[#5A5A55]">
                  {auditLogs.slice(0, 10).map((l) => (
                    <li key={l.id} className="border border-[#E8E8E0] bg-[#F5F5F2] px-3 py-1.5">
                      {new Date(l.createdAt).toLocaleString()} · <strong>{l.action}</strong> by{' '}
                      {l.actorEmail ?? 'admin'}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 3: DUAL PAYMENT & WALLET SETTINGS */}
      {tab === 'wallet' && (
        <form onSubmit={handleSaveSettings} className="space-y-6">
          {/* Enable/Disable Toggles */}
          <section className="border border-[#D8D8D0] bg-white p-6">
            <div className="border-b border-[#E8E8E0] pb-3">
              <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
                Payment Method Availability
              </h2>
              <p className="mt-1 text-xs text-[#5A5A55]">
                Both payment methods operate independently. Disabling one does not affect the other.
              </p>
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="flex cursor-pointer items-start gap-3 border border-[#D8D8D0] bg-[#F5F5F2] p-4">
                <input
                  type="checkbox"
                  checked={manualCryptoEnabled}
                  onChange={(e) => setManualCryptoEnabled(e.target.checked)}
                  className="mt-0.5 h-4 w-4"
                />
                <div>
                  <span className="block font-mono text-xs font-bold uppercase text-[#0A0A0A]">
                    Enable Manual Crypto Payment
                  </span>
                  <span className="mt-0.5 block text-xs text-[#5A5A55]">
                    Customers pay configured wallet addresses (BTC, USDT, USDC, ETH, etc.) and
                    submit TXID + screenshot for manual verification.
                  </span>
                </div>
              </label>
              <label className="flex cursor-pointer items-start gap-3 border border-[#D8D8D0] bg-[#F5F5F2] p-4">
                <input
                  type="checkbox"
                  checked={btcpayEnabled}
                  onChange={(e) => setBtcpayEnabled(e.target.checked)}
                  className="mt-0.5 h-4 w-4"
                />
                <div>
                  <span className="block font-mono text-xs font-bold uppercase text-[#0A0A0A]">
                    Enable BTCPay Server
                  </span>
                  <span className="mt-0.5 block text-xs text-[#5A5A55]">
                    Optional automated Bitcoin invoice checkout (testnet/regtest only). Credentials
                    are encrypted at rest with AES-256-GCM.
                  </span>
                </div>
              </label>
            </div>
          </section>

          {/* Manual Crypto Assets Editor */}
          <section className="border border-[#D8D8D0] bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8E8E0] pb-3">
              <div>
                <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
                  Manual Crypto Assets &amp; Wallets
                </h2>
                <p className="mt-1 text-xs text-[#5A5A55]">
                  Public receiving addresses only. Never enter private keys, xprv keys, or seed
                  phrases.
                </p>
              </div>
              <button
                type="button"
                onClick={handleAddAsset}
                className="inline-flex items-center gap-1.5 border border-[#0A0A0A] bg-[#F5F5F2] px-3 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider hover:bg-[#0A0A0A] hover:text-white"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add Asset / Network
              </button>
            </div>

            {manualAssets.length === 0 ? (
              <p className="mt-4 border border-dashed border-[#D8D8D0] p-4 text-xs text-[#5A5A55]">
                No custom multi-asset rows configured yet. Click &ldquo;Add Asset / Network&rdquo;
                above (e.g. BTC Mainnet, USDT TRC20, USDT BEP20, USDC ERC20, Polygon).
              </p>
            ) : (
              <div className="mt-4 space-y-4">
                {manualAssets.map((asset, idx) => (
                  <div
                    key={asset.id}
                    className="grid gap-3 border border-[#D8D8D0] bg-[#F5F5F2] p-4 lg:grid-cols-12"
                  >
                    <div className="space-y-3 lg:col-span-9">
                      <div className="grid gap-3 sm:grid-cols-4">
                        <div>
                          <label className="block font-mono text-[9px] uppercase text-[#767670]">
                            Asset
                          </label>
                          <input
                            type="text"
                            value={asset.symbol}
                            onChange={(e) =>
                              handleUpdateAsset(idx, { symbol: e.target.value.toUpperCase() })
                            }
                            placeholder="USDT"
                            className="mt-1 w-full border border-[#D8D8D0] bg-white px-2.5 py-1.5 font-mono text-xs"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block font-mono text-[9px] uppercase text-[#767670]">
                            Network
                          </label>
                          <select
                            value={asset.network}
                            onChange={(e) =>
                              handleUpdateAsset(idx, { network: e.target.value as NetworkKey })
                            }
                            className="mt-1 w-full border border-[#D8D8D0] bg-white px-2.5 py-1.5 font-mono text-xs"
                          >
                            {NETWORK_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block font-mono text-[9px] uppercase text-[#767670]">
                            Min Conf
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={64}
                            value={asset.minConfirmations}
                            onChange={(e) =>
                              handleUpdateAsset(idx, {
                                minConfirmations: Number(e.target.value) || 1,
                              })
                            }
                            className="mt-1 w-full border border-[#D8D8D0] bg-white px-2.5 py-1.5 font-mono text-xs"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block font-mono text-[9px] uppercase text-[#767670]">
                          Receiving Wallet Address
                        </label>
                        <input
                          type="text"
                          value={asset.receivingAddress}
                          onChange={(e) =>
                            handleUpdateAsset(idx, { receivingAddress: e.target.value })
                          }
                          placeholder={
                            asset.network.startsWith('bitcoin')
                              ? 'bc1q...'
                              : asset.network === 'trc20'
                                ? 'T...'
                                : '0x...'
                          }
                          className="mt-1 w-full border border-[#D8D8D0] bg-white px-2.5 py-1.5 font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label className="block font-mono text-[9px] uppercase text-[#767670]">
                          Instructions (optional override)
                        </label>
                        <input
                          type="text"
                          value={asset.instructions}
                          onChange={(e) =>
                            handleUpdateAsset(idx, { instructions: e.target.value })
                          }
                          placeholder="Leave blank to use default instructions below"
                          className="mt-1 w-full border border-[#D8D8D0] bg-white px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-2 font-mono text-[10px] font-semibold uppercase text-[#0A0A0A]">
                          <input
                            type="checkbox"
                            checked={asset.enabled}
                            onChange={(e) =>
                              handleUpdateAsset(idx, { enabled: e.target.checked })
                            }
                          />
                          Enabled at checkout
                        </label>
                        <button
                          type="button"
                          onClick={() => handleRemoveAsset(idx)}
                          className="inline-flex items-center gap-1 font-mono text-[10px] uppercase text-[#B82D00] hover:underline"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                          Remove
                        </button>
                      </div>
                    </div>
                    <div className="flex flex-col items-center justify-center border border-[#D8D8D0] bg-white p-3 lg:col-span-3">
                      {asset.qrDataUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={asset.qrDataUrl}
                          alt={`${asset.symbol} QR preview`}
                          className="h-28 w-28"
                        />
                      ) : (
                        <span className="text-center font-mono text-[10px] text-[#767670]">
                          Save valid address for QR
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-5 grid gap-4 border-t border-[#E8E8E0] pt-4 sm:grid-cols-2">
              <div>
                <label className="block font-mono text-[10px] font-semibold uppercase tracking-widest text-[#5A5A55]">
                  Default Min Confirmations
                </label>
                <input
                  type="number"
                  min={1}
                  max={64}
                  value={minConf}
                  onChange={(e) => setMinConf(Number(e.target.value))}
                  className="mt-1 w-full border border-[#D8D8D0] bg-white px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="block font-mono text-[10px] font-semibold uppercase tracking-widest text-[#5A5A55]">
                  Quote Validity (Minutes)
                </label>
                <input
                  type="number"
                  min={5}
                  max={1440}
                  value={quoteMins}
                  onChange={(e) => setQuoteMins(Number(e.target.value))}
                  className="mt-1 w-full border border-[#D8D8D0] bg-white px-3 py-2 font-mono text-xs"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-mono text-[10px] font-semibold uppercase tracking-widest text-[#5A5A55]">
                  Default Payment Instructions
                </label>
                <textarea
                  rows={3}
                  required
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  className="mt-1 w-full border border-[#D8D8D0] bg-white px-3 py-2 text-xs focus:border-[#0A0A0A] focus:outline-none"
                />
              </div>
            </div>
          </section>

          {/* BTCPay Server Encrypted Config */}
          <section className="border border-[#D8D8D0] bg-white p-6">
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#E8E8E0] pb-3">
              <div>
                <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
                  BTCPay Server Connection (Encrypted at Rest)
                </h2>
                <p className="mt-1 text-xs text-[#5A5A55]">
                  API keys and webhook secrets are encrypted with AES-256-GCM before storage and are
                  never returned to the browser. Leave secret fields blank to keep existing values.
                </p>
              </div>
              <button
                type="button"
                disabled={testingBtcpay}
                onClick={() => void handleTestBtcpay()}
                className="inline-flex items-center gap-1.5 border border-[#0A0A0A] bg-[#F5F5F2] px-3 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider hover:bg-[#0A0A0A] hover:text-white disabled:opacity-50"
              >
                {testingBtcpay && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
                Test Connectivity
              </button>
            </div>

            {btcpayTestResult && (
              <div className="mt-3">
                <AlertBanner
                  tone={btcpayTestResult.ok ? 'success' : 'error'}
                  title={btcpayTestResult.ok ? 'Connection OK' : 'Connection Failed'}
                >
                  {btcpayTestResult.text}
                </AlertBanner>
              </div>
            )}

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block font-mono text-[10px] font-semibold uppercase tracking-widest text-[#5A5A55]">
                  BTCPay Server URL
                </label>
                <input
                  type="url"
                  value={btcpayServerUrl}
                  onChange={(e) => setBtcpayServerUrl(e.target.value)}
                  placeholder="https://testnet.demo.btcpayserver.org"
                  className="mt-1 w-full border border-[#D8D8D0] bg-white px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="block font-mono text-[10px] font-semibold uppercase tracking-widest text-[#5A5A55]">
                  Store ID
                </label>
                <input
                  type="text"
                  value={btcpayStoreId}
                  onChange={(e) => setBtcpayStoreId(e.target.value)}
                  placeholder="BTCPay Store ID"
                  className="mt-1 w-full border border-[#D8D8D0] bg-white px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="block font-mono text-[10px] font-semibold uppercase tracking-widest text-[#5A5A55]">
                  Network (Test Only)
                </label>
                <select
                  value={btcpayNetwork}
                  onChange={(e) => setBtcpayNetwork(e.target.value as 'testnet' | 'regtest')}
                  className="mt-1 w-full border border-[#D8D8D0] bg-white px-3 py-2 font-mono text-xs"
                >
                  <option value="testnet">Testnet</option>
                  <option value="regtest">Regtest</option>
                </select>
              </div>
              <div>
                <label className="block font-mono text-[10px] font-semibold uppercase tracking-widest text-[#5A5A55]">
                  Active Source
                </label>
                <div className="mt-1 border border-[#D8D8D0] bg-[#F5F5F2] px-3 py-2 font-mono text-xs text-[#5A5A55]">
                  {settings?.btcpay.resolvedConfigured
                    ? `Configured (${settings.btcpay.resolvedSource})`
                    : 'Not configured'}
                </div>
              </div>
              <div>
                <label className="block font-mono text-[10px] font-semibold uppercase tracking-widest text-[#5A5A55]">
                  API Key {settings?.btcpay.hasApiKey ? '(Encrypted & Stored)' : '(Not set)'}
                </label>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={btcpayApiKeyInput}
                  onChange={(e) => setBtcpayApiKeyInput(e.target.value)}
                  placeholder={
                    settings?.btcpay.hasApiKey
                      ? 'Leave blank to keep existing key'
                      : 'Enter BTCPay API key'
                  }
                  className="mt-1 w-full border border-[#D8D8D0] bg-white px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="block font-mono text-[10px] font-semibold uppercase tracking-widest text-[#5A5A55]">
                  Webhook Secret{' '}
                  {settings?.btcpay.hasWebhookSecret ? '(Encrypted & Stored)' : '(Not set)'}
                </label>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={btcpayWebhookInput}
                  onChange={(e) => setBtcpayWebhookInput(e.target.value)}
                  placeholder={
                    settings?.btcpay.hasWebhookSecret
                      ? 'Leave blank to keep existing secret'
                      : 'Enter BTCPay webhook secret'
                  }
                  className="mt-1 w-full border border-[#D8D8D0] bg-white px-3 py-2 font-mono text-xs"
                />
              </div>
            </div>
            <p className="mt-3 font-mono text-[10px] text-[#767670]">
              Note: Save settings first before clicking &ldquo;Test Connectivity&rdquo;.
            </p>
          </section>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <button
              type="submit"
              disabled={busyAction}
              className="inline-flex items-center gap-2 bg-[#0A0A0A] px-6 py-3 font-mono text-xs font-semibold uppercase tracking-widest text-white hover:bg-[#FF3E00] disabled:opacity-50"
            >
              {busyAction && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
              Save Payment Settings
            </button>
            {settings?.updatedByEmail && (
              <span className="font-mono text-[10px] text-[#767670]">
                Last saved by {settings.updatedByEmail} ·{' '}
                {new Date(settings.updatedAt).toLocaleString()}
              </span>
            )}
          </div>

          <section className="border border-[#D8D8D0] bg-white p-5">
            <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#767670]">
              Configuration Change Log
            </div>
            {settingsAudit.length === 0 ? (
              <p className="mt-2 font-mono text-xs text-[#767670]">No changes recorded yet.</p>
            ) : (
              <ul className="mt-2 space-y-1.5 font-mono text-[10px] text-[#5A5A55]">
                {settingsAudit.slice(0, 10).map((l) => (
                  <li key={l.id} className="border border-[#E8E8E0] bg-[#F5F5F2] px-2.5 py-1.5">
                    {new Date(l.createdAt).toLocaleString()} · {l.actorEmail ?? 'admin'} ·{' '}
                    <strong>{l.action}</strong>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </form>
      )}
    </div>
  );
}
