'use client';

import { ChevronLeft, ChevronRight, Layers, Globe, ListFilter, Share2 } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { UsageSummary } from '@/lib/services/usageQuota';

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
  createdAt: string;
}

export function MyScansClient() {
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [scans, setScans] = useState<MyScanRow[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const [uRes, sRes] = await Promise.all([
          fetch('/api/account/usage', { cache: 'no-store' }),
          fetch(`/api/account/scans?page=${page}&pageSize=20`, { cache: 'no-store' }),
        ]);
        if (!active) return;
        if (!uRes.ok || !sRes.ok) {
          setError('Could not load account history or usage.');
          setLoading(false);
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
      } catch {
        if (active) setError('Network error while loading your scans.');
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [page]);

  if (loading && !usage) {
    return (
      <p className="font-mono text-xs uppercase tracking-widest text-[#5A5A55]">
        Loading your scans and usage…
      </p>
    );
  }

  if (error) {
    return (
      <p className="border border-[#FF3E00]/40 bg-[#FF3E00]/10 p-4 text-sm text-[#B82D00]">
        {error}
      </p>
    );
  }

  return (
    <div className="space-y-6">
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
                    Site / list scans reset monthly on{' '}
                    <strong className="text-[#0A0A0A]">{usage.scanResetAt.slice(0, 10)} (UTC)</strong> (
                    <code className="font-mono">{usage.scanPeriod}</code>).{' '}
                  </>
                )}
                AI suggestions reset monthly on{' '}
                <strong className="text-[#0A0A0A]">{usage.aiResetAt.slice(0, 10)} (UTC)</strong> (
                <code className="font-mono">{usage.aiPeriod}</code>). Failed scans or scans where
                no page could be checked are automatically refunded to their original period.
              </p>
            </div>
            <span className="border border-[#0A0A0A] bg-[#0A0A0A] px-3 py-1 font-mono text-[10px] font-semibold uppercase tracking-widest text-white">
              {usage.planLabel} Plan
            </span>
          </div>

          <div className="mt-5 grid gap-px border border-[#D8D8D0] bg-[#D8D8D0] sm:grid-cols-3">
            <div className="bg-[#F5F5F2] p-4">
              <div className="font-mono text-[10px] uppercase tracking-widest text-[#767670]">
                Site / list scans ({usage.siteScansWindow === 'week' ? 'this week' : 'this month'})
              </div>
              <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[#0A0A0A]">
                {usage.remaining.siteScans}{' '}
                <span className="text-sm font-normal text-[#5A5A55]">
                  / {usage.limits.siteScans}
                </span>
              </div>
              <div className="mt-1 font-mono text-[11px] text-[#5A5A55]">
                {usage.used.siteScans} used ({usage.scanPeriod})
              </div>
            </div>

            <div className="bg-[#F5F5F2] p-4">
              <div className="font-mono text-[10px] uppercase tracking-widest text-[#767670]">
                AI suggestions (this month)
              </div>
              <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[#0A0A0A]">
                {usage.remaining.aiSuggestions}{' '}
                <span className="text-sm font-normal text-[#5A5A55]">
                  / {usage.limits.aiSuggestionsPerMonth}
                </span>
              </div>
              <div className="mt-1 font-mono text-[11px] text-[#5A5A55]">
                {usage.used.aiSuggestions} used ({usage.aiPeriod}; cache hits free)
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
                Larger sites stop cleanly and are labeled partial
              </div>
            </div>
          </div>
        </section>
      )}

      <section className="border border-[#D8D8D0] bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8E8E0] pb-4">
          <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
            My Scans ({total})
          </h2>
          <Link
            href="/"
            className="bg-[#0A0A0A] px-3.5 py-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-white transition hover:bg-[#FF3E00] motion-reduce:transition-none"
          >
            New Audit
          </Link>
        </div>

        {scans.length === 0 ? (
          <p className="mt-4 border border-dashed border-[#D8D8D0] p-8 text-center text-sm text-[#5A5A55]">
            No scans yet. Start your first single-page or full-site audit from the home page.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto border border-[#D8D8D0]">
            <table className="min-w-full divide-y divide-[#E8E8E0] text-left text-sm">
              <thead className="bg-[#F5F5F2] font-mono text-[10px] font-semibold uppercase tracking-widest text-[#5A5A55]">
                <tr>
                  <th className="px-3 py-2.5">URL</th>
                  <th className="px-3 py-2.5">Scope</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Score</th>
                  <th className="px-3 py-2.5">Pages</th>
                  <th className="px-3 py-2.5">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8E8E0] bg-white text-xs">
                {scans.map((s) => (
                  <tr key={s.id} className="hover:bg-[#F5F5F2]/70">
                    <td className="max-w-[280px] truncate px-3 py-2.5 font-mono">
                      <Link
                        href={`/scans/${encodeURIComponent(s.id)}`}
                        className="font-medium text-[#0A0A0A] underline decoration-[#D8D8D0] underline-offset-2 hover:text-[#FF3E00] hover:decoration-[#FF3E00]"
                      >
                        {s.url}
                      </Link>
                      {s.shareEnabled && (
                        <span className="ml-1.5 inline-flex items-center gap-0.5 border border-[#0A0A0A] bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#0A0A0A]">
                          <Share2 className="h-2.5 w-2.5" aria-hidden="true" /> Shared
                        </span>
                      )}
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
                      <span className="border border-[#D8D8D0] bg-[#F5F5F2] px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-[#0A0A0A]">
                        {s.status}
                        {s.isPartial ? ' (partial)' : ''}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono font-bold tabular-nums text-[#0A0A0A]">
                      {s.score ?? '—'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono tabular-nums text-[#5A5A55]">
                      {s.pagesChecked} / {s.pagesDiscovered}
                      {s.pagesLeftOut > 0 && (
                        <span className="ml-1 text-[#92400E]">({s.pagesLeftOut} left out)</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-[#767670]">
                      {new Date(s.createdAt).toLocaleString()}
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
    </div>
  );
}
