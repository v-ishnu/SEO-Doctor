'use client';

import {
  ChevronLeft,
  ChevronRight,
  Globe,
  Layers,
  ListFilter,
  Loader2,
  Search,
  Share2,
  Trash2,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { AlertBanner, StatusBadge } from '@/components/StatusUI';
import type { UsageSummary } from '@/lib/services/usageQuota';
import { mapCycleStatus, mapScanStatus } from '@/lib/ui/statusConfig';

interface MyScanRow {
  id: string;
  url: string;
  mode: 'single' | 'list' | 'site';
  status: string;
  score: number | null;
  pagesChecked: number;
  pagesDiscovered: number;
  pagesLeftOut: number;
  isPartial: boolean;
  shareEnabled: boolean;
  executionCount?: number;
  summary?: string;
  createdAt: string;
  firstScannedAt?: string;
  lastScannedAt?: string;
  completedAt?: string | null;
}

type ConfirmState =
  | { type: 'single'; scan: MyScanRow }
  | { type: 'bulk'; ids: string[] }
  | null;

export function MyScansClient() {
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [scans, setScans] = useState<MyScanRow[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Search, filter & sort
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');

  // Selection & deletion state
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmState, setConfirmState] = useState<ConfirmState>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: '20',
        status: statusFilter,
        sort: sortOrder,
      });
      if (appliedSearch.trim()) qs.set('q', appliedSearch.trim());

      const [uRes, sRes] = await Promise.all([
        fetch('/api/account/usage', { cache: 'no-store' }),
        fetch(`/api/account/scans?${qs.toString()}`, { cache: 'no-store' }),
      ]);
      if (!uRes.ok || !sRes.ok) {
        setError('Could not load account history or usage.');
        return;
      }
      const uData = (await uRes.json()) as UsageSummary;
      const sData = (await sRes.json()) as {
        items: MyScanRow[];
        total: number;
        totalPages: number;
      };
      setUsage(uData);
      setScans(sData.items);
      setTotal(sData.total);
      setTotalPages(sData.totalPages);
      setSelectedIds((prev) => prev.filter((id) => sData.items.some((item) => item.id === id)));
      setError(null);
    } catch {
      setError('Network error while loading your scans.');
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, sortOrder, appliedSearch]);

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

  function handleToggleSelect(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function handleToggleSelectAll() {
    if (scans.length > 0 && selectedIds.length === scans.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(scans.map((s) => s.id));
    }
  }

  async function handleConfirmDelete() {
    if (!confirmState) return;
    setDeleting(true);
    setError(null);
    setNotice(null);
    try {
      if (confirmState.type === 'single') {
        const res = await fetch(`/api/scans/${encodeURIComponent(confirmState.scan.id)}`, {
          method: 'DELETE',
        });
        const payload = (await res.json()) as { message?: string; error?: string };
        if (!res.ok) {
          setError(payload.error ?? 'Could not delete scan.');
          return;
        }
        setNotice(payload.message ?? 'Scan deleted. Consumed monthly scan quota is unchanged.');
        setSelectedIds((prev) => prev.filter((id) => id !== confirmState.scan.id));
      } else {
        const res = await fetch('/api/scans/bulk-delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ scanIds: confirmState.ids }),
        });
        const payload = (await res.json()) as {
          message?: string;
          deletedCount?: number;
          error?: string;
        };
        if (!res.ok) {
          setError(payload.error ?? 'Could not delete selected scans.');
          return;
        }
        setNotice(
          payload.message ??
            `Deleted ${payload.deletedCount ?? confirmState.ids.length} scan(s). Consumed quota is unchanged.`
        );
        setSelectedIds([]);
      }
      setConfirmState(null);
      await load();
    } catch {
      setError('Network error while deleting scan(s).');
    } finally {
      setDeleting(false);
    }
  }

  function handleSearchSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPage(1);
    setAppliedSearch(searchInput.trim());
  }

  if (loading && !usage) {
    return (
      <p className="font-mono text-xs uppercase tracking-widest text-[#5A5A55]">
        Loading your scans and usage…
      </p>
    );
  }

  const allSelected = scans.length > 0 && selectedIds.length === scans.length;

  return (
    <div className="space-y-6">
      {error && (
        <AlertBanner tone="error" title="Error">
          {error}
        </AlertBanner>
      )}
      {notice && (
        <AlertBanner tone="success" title="Updated">
          {notice}
        </AlertBanner>
      )}

      {usage && (
        <section className="border border-[#D8D8D0] bg-white p-6">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E8E8E0] pb-4">
            <div>
              <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
                Usage &amp; Plan Limits
              </h2>
              <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-[#5A5A55]">
                {usage.siteScansWindow === 'week' ? (
                  <>
                    Site / list scans reset weekly on{' '}
                    <strong className="text-[#0A0A0A]">Monday, {usage.scanResetAt.slice(0, 10)} 00:00 UTC</strong> (
                    <code className="font-mono">{usage.scanPeriod}</code>).{' '}
                  </>
                ) : (
                  <>
                    Site / list scans reset at cycle end on{' '}
                    <strong className="text-[#0A0A0A]">{usage.scanResetAt.slice(0, 10)} (UTC)</strong> (
                    <code className="font-mono">{usage.scanPeriod}</code>).{' '}
                  </>
                )}
                AI suggestions reset on{' '}
                <strong className="text-[#0A0A0A]">{usage.aiResetAt.slice(0, 10)} (UTC)</strong>.
                Deleting saved scans does <strong>not</strong> restore consumed quota.
              </p>
            </div>
            <span className="border border-[#0A0A0A] bg-[#0A0A0A] px-3 py-1 font-mono text-[10px] font-semibold uppercase tracking-widest text-white">
              {usage.planLabel} Plan
            </span>
          </div>

          <div className="mt-5 grid gap-px border border-[#D8D8D0] bg-[#D8D8D0] sm:grid-cols-3">
            <div className="bg-[#F5F5F2] p-4">
              <div className="font-mono text-[10px] uppercase tracking-widest text-[#767670]">
                Site / list scans ({usage.siteScansWindow === 'week' ? 'this week' : 'current cycle'})
              </div>
              <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[#0A0A0A]">
                {usage.remaining.siteScans}{' '}
                <span className="text-sm font-normal text-[#5A5A55]">
                  / {usage.limits.siteScans}
                </span>
              </div>
              <div className="mt-1 font-mono text-[11px] text-[#5A5A55]">
                {usage.used.siteScans} used
                {usage.bonus && usage.bonus.siteScans !== 0
                  ? ` · adj ${usage.bonus.siteScans > 0 ? '+' : ''}${usage.bonus.siteScans}`
                  : ''}
              </div>
            </div>

            <div className="bg-[#F5F5F2] p-4">
              <div className="font-mono text-[10px] uppercase tracking-widest text-[#767670]">
                AI suggestions (current cycle)
              </div>
              <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[#0A0A0A]">
                {usage.remaining.aiSuggestions}{' '}
                <span className="text-sm font-normal text-[#5A5A55]">
                  / {usage.limits.aiSuggestionsPerMonth}
                </span>
              </div>
              <div className="mt-1 font-mono text-[11px] text-[#5A5A55]">
                {usage.used.aiSuggestions} used (cache hits free)
                {usage.bonus && usage.bonus.aiSuggestions !== 0
                  ? ` · adj ${usage.bonus.aiSuggestions > 0 ? '+' : ''}${usage.bonus.aiSuggestions}`
                  : ''}
              </div>
            </div>

            <div className="bg-[#F5F5F2] p-4">
              <div className="font-mono text-[10px] uppercase tracking-widest text-[#767670]">
                Max pages per site scan
              </div>
              <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[#0A0A0A]">
                {usage.limits.maxPagesPerScan.toLocaleString()}
              </div>
              <div className="mt-1 text-[11px] text-[#5A5A55]">
                {usage.allocation && usage.allocation.totalAllocatedMonths > 0
                  ? `${usage.allocation.totalAllocatedMonths} mo allocated (${usage.allocation.totalSiteScansEntitled} total scans / ${usage.allocation.totalAiSuggestionsEntitled} AI)`
                  : 'Larger sites stop cleanly and are labeled partial'}
              </div>
            </div>
          </div>

          {usage.allocation?.cycleStart && usage.allocation?.cycleEnd && (
            <div className="mt-3 font-mono text-[11px] text-[#5A5A55]">
              Current billing cycle:{' '}
              <strong className="text-[#0A0A0A]">
                {usage.allocation.cycleStart.slice(0, 10)} → {usage.allocation.cycleEnd.slice(0, 10)} (UTC)
              </strong>
              {' · '}Unused monthly quota expires at cycle end (no rollover).
            </div>
          )}

          {usage.allocation?.historicalCycles && usage.allocation.historicalCycles.length > 0 && (
            <div className="mt-4 overflow-x-auto border border-[#D8D8D0]">
              <table className="min-w-full divide-y divide-[#E8E8E0] text-left text-xs font-mono">
                <thead className="bg-[#F5F5F2] text-[10px] uppercase tracking-widest text-[#5A5A55]">
                  <tr>
                    <th className="px-3 py-2">Quota Type</th>
                    <th className="px-3 py-2">Billing Cycle (UTC)</th>
                    <th className="px-3 py-2">Allocated</th>
                    <th className="px-3 py-2">Used</th>
                    <th className="px-3 py-2">Remaining</th>
                    <th className="px-3 py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8E8E0] bg-white">
                  {usage.allocation.historicalCycles.slice(0, 12).map((c) => (
                    <tr key={c.cycleId} className={c.isCurrent ? 'bg-[#00D664]/5' : ''}>
                      <td className="px-3 py-2 uppercase text-[#0A0A0A]">
                        {c.quotaType === 'site_scans' ? 'Site Scans' : 'AI Suggestions'}
                      </td>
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
          )}
        </section>
      )}

      <section className="border border-[#D8D8D0] bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8E8E0] pb-4">
          <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
            My Scans ({total})
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            {selectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmState({ type: 'bulk', ids: selectedIds })}
                className="inline-flex items-center gap-1.5 border border-[#FF3E00] bg-[#FF3E00]/10 px-3 py-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#B82D00] hover:bg-[#FF3E00] hover:text-white"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Delete Selected ({selectedIds.length})
              </button>
            )}
            <Link
              href="/"
              className="bg-[#0A0A0A] px-3.5 py-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-white transition hover:bg-[#FF3E00] motion-reduce:transition-none"
            >
              New Audit
            </Link>
          </div>
        </div>

        {/* Search, Status Filter & Sort */}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <form onSubmit={handleSearchSubmit} className="flex flex-1 min-w-[220px] gap-1.5">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#767670]"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search website URL…"
                aria-label="Search scans by URL"
                className="w-full border border-[#D8D8D0] bg-[#F5F5F2] py-2 pl-8 pr-3 text-xs text-[#0A0A0A] focus:border-[#0A0A0A] focus:bg-white focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="border border-[#0A0A0A] bg-white px-3 py-2 font-mono text-[10px] font-semibold uppercase tracking-wider hover:bg-[#0A0A0A] hover:text-white"
            >
              Search
            </button>
          </form>

          <select
            value={statusFilter}
            onChange={(e) => {
              setPage(1);
              setStatusFilter(e.target.value);
            }}
            aria-label="Filter scans by status"
            className="border border-[#D8D8D0] bg-[#F5F5F2] px-3 py-2 font-mono text-[11px]"
          >
            <option value="all">All Statuses</option>
            <option value="completed">Completed</option>
            <option value="running">Running</option>
            <option value="queued">Queued</option>
            <option value="failed">Failed</option>
            <option value="cancelled">Cancelled</option>
          </select>

          <select
            value={sortOrder}
            onChange={(e) => {
              setPage(1);
              setSortOrder(e.target.value as 'newest' | 'oldest');
            }}
            aria-label="Sort scans by date"
            className="border border-[#D8D8D0] bg-[#F5F5F2] px-3 py-2 font-mono text-[11px]"
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
          </select>
        </div>

        {scans.length === 0 ? (
          <p className="mt-4 border border-dashed border-[#D8D8D0] p-8 text-center text-sm text-[#5A5A55]">
            {appliedSearch || statusFilter !== 'all'
              ? 'No scans match your search or filter.'
              : 'No scans yet. Start your first single-page or full-site audit from the home page.'}
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto border border-[#D8D8D0]">
            <table className="min-w-full divide-y divide-[#E8E8E0] text-left text-sm">
              <thead className="bg-[#F5F5F2] font-mono text-[10px] font-semibold uppercase tracking-widest text-[#5A5A55]">
                <tr>
                  <th className="w-9 px-3 py-2.5">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={handleToggleSelectAll}
                      aria-label="Select all scans on this page"
                    />
                  </th>
                  <th className="px-3 py-2.5">Scan / URL</th>
                  <th className="px-3 py-2.5">Type</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Score</th>
                  <th className="px-3 py-2.5">Summary</th>
                  <th className="px-3 py-2.5">Dates</th>
                  <th className="px-3 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8E8E0] bg-white text-xs">
                {scans.map((s) => (
                  <tr key={s.id} className="hover:bg-[#F5F5F2]/70">
                    <td className="px-3 py-2.5">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(s.id)}
                        onChange={() => handleToggleSelect(s.id)}
                        aria-label={`Select scan ${s.url}`}
                      />
                    </td>
                    <td className="max-w-[260px] px-3 py-2.5 font-mono">
                      <div className="truncate">
                        <Link
                          href={`/scans/${encodeURIComponent(s.id)}`}
                          className="font-medium text-[#0A0A0A] underline decoration-[#D8D8D0] underline-offset-2 hover:text-[#FF3E00] hover:decoration-[#FF3E00]"
                        >
                          {s.url}
                        </Link>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-[#767670]">
                        <span title={s.id}>ID: {s.id.slice(-8)}</span>
                        {(s.executionCount ?? 1) > 1 && (
                          <span
                            title={`Scanned ${s.executionCount} times`}
                            className="border border-[#D8D8D0] bg-[#F5F5F2] px-1 py-0.5 font-mono text-[9px] font-semibold uppercase text-[#0A0A0A]"
                          >
                            ×{s.executionCount} runs
                          </span>
                        )}
                        {s.shareEnabled && (
                          <span className="inline-flex items-center gap-0.5 border border-[#0A0A0A] bg-white px-1 py-0.5 font-mono text-[9px] font-semibold uppercase text-[#0A0A0A]">
                            <Share2 className="h-2.5 w-2.5" aria-hidden="true" /> Shared
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] uppercase text-[#5A5A55]">
                      <span className="inline-flex items-center gap-1">
                        {s.mode === 'site' ? (
                          <Layers className="h-3 w-3" aria-hidden="true" />
                        ) : s.mode === 'list' ? (
                          <ListFilter className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <Globe className="h-3 w-3" aria-hidden="true" />
                        )}
                        {s.mode}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <div className="flex flex-wrap items-center gap-1">
                        {(() => {
                          const sm = mapScanStatus(s.status);
                          return <StatusBadge tone={sm.tone} label={sm.label} />;
                        })()}
                        {s.isPartial && <StatusBadge tone="warning" label="Partial" />}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono font-bold tabular-nums text-[#0A0A0A]">
                      {s.score ?? '—'}
                    </td>
                    <td className="max-w-[180px] truncate px-3 py-2.5 font-mono text-[10px] text-[#5A5A55]">
                      {s.summary ?? `${s.pagesChecked} / ${s.pagesDiscovered} pages`}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[10px] text-[#767670]">
                      <div>Last: {new Date(s.lastScannedAt ?? s.createdAt).toLocaleDateString()}</div>
                      <div>First: {new Date(s.firstScannedAt ?? s.createdAt).toLocaleDateString()}</div>
                      {s.completedAt && (
                        <div>Done: {new Date(s.completedAt).toLocaleDateString()}</div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Link
                          href={`/scans/${encodeURIComponent(s.id)}`}
                          className="border border-[#D8D8D0] bg-white px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#0A0A0A] hover:border-[#0A0A0A]"
                        >
                          Report
                        </Link>
                        <button
                          type="button"
                          onClick={() => setConfirmState({ type: 'single', scan: s })}
                          aria-label={`Delete scan ${s.url}`}
                          className="inline-flex items-center border border-[#FF3E00]/40 bg-white px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#B82D00] hover:bg-[#FF3E00] hover:text-white"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {totalPages > 1 && (
          <div className="mt-4 flex items-center justify-between font-mono text-[11px] text-[#5A5A55]">
            <span className="tabular-nums">
              Page {page} / {totalPages}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 border border-[#D8D8D0] bg-[#F5F5F2] px-2.5 py-1.5 font-mono text-[11px] font-medium uppercase tracking-wider text-[#0A0A0A] hover:border-[#0A0A0A] disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" /> Prev
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 border border-[#D8D8D0] bg-[#F5F5F2] px-2.5 py-1.5 font-mono text-[11px] font-medium uppercase tracking-wider text-[#0A0A0A] hover:border-[#0A0A0A] disabled:opacity-40"
              >
                Next <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Accessible Confirmation Dialog for Single & Bulk Deletion */}
      {confirmState && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-scan-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A0A0A]/60 p-4"
        >
          <div className="w-full max-w-md border-2 border-[#0A0A0A] bg-white p-6">
            <h3
              id="delete-scan-dialog-title"
              className="font-mono text-xs font-bold uppercase tracking-widest text-[#B82D00]"
            >
              {confirmState.type === 'single'
                ? 'Confirm Scan Deletion'
                : `Confirm Bulk Deletion (${confirmState.ids.length} scans)`}
            </h3>
            <p className="mt-3 text-sm leading-relaxed text-[#0A0A0A]">
              {confirmState.type === 'single'
                ? 'Are you sure you want to delete this scan? This action cannot be undone.'
                : `Are you sure you want to delete ${confirmState.ids.length} selected scan(s)? This action cannot be undone.`}
            </p>
            {confirmState.type === 'single' && (
              <div className="mt-3 border border-[#D8D8D0] bg-[#F5F5F2] p-3 font-mono text-[11px]">
                <div className="truncate font-semibold text-[#0A0A0A]">{confirmState.scan.url}</div>
                <div className="mt-0.5 text-[#767670]">ID: {confirmState.scan.id}</div>
              </div>
            )}
            <p className="mt-3 border border-[#E5A50A]/60 bg-[#E5A50A]/10 p-2.5 text-xs text-[#7C4A03]">
              Deleting scan records removes their reports, crawled pages, and AI suggestion cache.
              It does <strong>not</strong> restore consumed monthly scan quota.
            </p>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmState(null)}
                className="border border-[#D8D8D0] px-4 py-2 font-mono text-xs font-semibold uppercase tracking-wider text-[#5A5A55] hover:border-[#0A0A0A] hover:text-[#0A0A0A] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="inline-flex items-center gap-1.5 bg-[#FF3E00] px-4 py-2 font-mono text-xs font-semibold uppercase tracking-wider text-white hover:bg-[#B82D00] disabled:opacity-50"
              >
                {deleting && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                {deleting ? 'Deleting…' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
