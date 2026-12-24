'use client';

import { ArrowUpDown, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { SerializedCrawlPageSummary } from '@/lib/api/scanTypes';

type SortField = 'url' | 'httpStatus' | 'pageScore' | 'issueCount' | 'title' | 'depth';

interface PagesResponse {
  items: SerializedCrawlPageSummary[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

const STATUS_BADGE: Record<string, string> = {
  ok: 'border border-[#008A40]/30 bg-[#00D664]/10 text-[#006B31]',
  redirect: 'border border-[#E5A50A]/60 bg-[#E5A50A]/15 text-[#7C4A03]',
  failed: 'border border-[#FF3E00]/40 bg-[#FF3E00]/10 text-[#B82D00]',
  unverifiable: 'border border-[#D8D8D0] bg-[#F5F5F2] text-[#5A5A55]',
  robots_blocked: 'border border-[#D8D8D0] bg-[#F5F5F2] text-[#5A5A55]',
};

export function CrawledPagesTable({
  scanId,
  shareToken = null,
}: {
  scanId: string;
  shareToken?: string | null;
}) {
  const [data, setData] = useState<PagesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<25 | 50 | 100>(25);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [extraFilter, setExtraFilter] = useState('');
  const [sortBy, setSortBy] = useState<SortField>('issueCount');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  // Debounce literal search input.
  useEffect(() => {
    const timer = setTimeout(() => {
      setPage(1);
      setSearch(searchInput.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          page: String(page),
          pageSize: String(pageSize),
          sortBy,
          sortDir,
        });
        if (search) params.set('search', search);
        if (statusFilter) params.set('status', statusFilter);
        if (extraFilter) params.set('filter', extraFilter);
        if (shareToken) params.set('share', shareToken);

        const res = await fetch(
          `/api/scans/${encodeURIComponent(scanId)}/pages?${params.toString()}`,
          { cache: 'no-store' }
        );
        const payload = (await res.json()) as PagesResponse & { error?: string };
        if (!active) return;
        if (!res.ok) {
          setError(payload.error ?? 'Failed to load crawled pages.');
        } else {
          setData(payload);
        }
      } catch {
        if (active) setError('Network error while loading crawled pages.');
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [scanId, page, pageSize, search, statusFilter, extraFilter, sortBy, sortDir, shareToken]);

  const toggleSort = (field: SortField) => {
    setPage(1);
    if (sortBy === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortDir(field === 'url' || field === 'title' || field === 'depth' ? 'asc' : 'desc');
    }
  };

  return (
    <section className="border border-[#D8D8D0] bg-white p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8E8E0] pb-4">
        <div>
          <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
            Crawled Pages
          </h2>
          <p className="mt-1 text-xs text-[#5A5A55]">
            Click any URL for full check evidence, fix steps, rescan, and on-demand CrUX/PageSpeed.
          </p>
        </div>
        <div className="flex items-center gap-1.5 text-xs">
          <span className="font-mono text-[10px] uppercase tracking-widest text-[#767670]">
            Rows:
          </span>
          {([25, 50, 100] as const).map((size) => (
            <button
              key={size}
              type="button"
              onClick={() => {
                setPage(1);
                setPageSize(size);
              }}
              className={`border px-2 py-1 font-mono text-[11px] font-medium tabular-nums transition motion-reduce:transition-none ${
                pageSize === size
                  ? 'border-[#0A0A0A] bg-[#0A0A0A] text-white'
                  : 'border-[#D8D8D0] bg-[#F5F5F2] text-[#5A5A55] hover:border-[#0A0A0A] hover:text-[#0A0A0A]'
              }`}
            >
              {size}
            </button>
          ))}
        </div>
      </div>

      {/* Filters */}
      <div className="mt-4 grid gap-2 sm:grid-cols-[1fr_auto_auto]">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#767670]"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search URL or title…"
            className="w-full border border-[#D8D8D0] bg-[#F5F5F2] py-2 pl-9 pr-3 text-sm text-[#0A0A0A] placeholder:text-[#767670] focus:border-[#0A0A0A] focus:bg-white focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => {
            setPage(1);
            setStatusFilter(e.target.value);
          }}
          aria-label="Filter by status"
          className="border border-[#D8D8D0] bg-[#F5F5F2] px-3 py-2 font-mono text-xs text-[#0A0A0A] focus:border-[#0A0A0A] focus:bg-white focus:outline-none"
        >
          <option value="">All statuses</option>
          <option value="ok">OK (2xx)</option>
          <option value="redirect">Redirect (3xx)</option>
          <option value="failed">Failed (4xx)</option>
          <option value="unverifiable">Could not verify</option>
          <option value="robots_blocked">robots.txt blocked</option>
        </select>
        <select
          value={extraFilter}
          onChange={(e) => {
            setPage(1);
            setExtraFilter(e.target.value);
          }}
          aria-label="Filter by issue type"
          className="border border-[#D8D8D0] bg-[#F5F5F2] px-3 py-2 font-mono text-xs text-[#0A0A0A] focus:border-[#0A0A0A] focus:bg-white focus:outline-none"
        >
          <option value="">All pages</option>
          <option value="has_issues">Has issues</option>
          <option value="fails_only">Has failures</option>
          <option value="warnings_only">Has warnings</option>
          <option value="noindex">noindex</option>
          <option value="in_sitemap">In sitemap</option>
          <option value="orphan">Possible orphan</option>
          <option value="js_skipped">JS render skipped</option>
        </select>
      </div>

      {/* Table */}
      <div className="mt-4 overflow-x-auto border border-[#D8D8D0]">
        <table className="min-w-full divide-y divide-[#E8E8E0] text-left text-sm">
          <thead className="bg-[#F5F5F2] font-mono text-[10px] font-semibold uppercase tracking-widest text-[#5A5A55]">
            <tr>
              <th className="px-3 py-2.5">
                <button type="button" onClick={() => toggleSort('url')} className="inline-flex items-center gap-1 hover:text-[#0A0A0A]">
                  URL <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                </button>
              </th>
              <th className="px-3 py-2.5">
                <button type="button" onClick={() => toggleSort('httpStatus')} className="inline-flex items-center gap-1 hover:text-[#0A0A0A]">
                  Status <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                </button>
              </th>
              <th className="px-3 py-2.5">
                <button type="button" onClick={() => toggleSort('pageScore')} className="inline-flex items-center gap-1 hover:text-[#0A0A0A]">
                  Score <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                </button>
              </th>
              <th className="px-3 py-2.5">
                <button type="button" onClick={() => toggleSort('issueCount')} className="inline-flex items-center gap-1 hover:text-[#0A0A0A]">
                  Issues <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                </button>
              </th>
              <th className="px-3 py-2.5">
                <button type="button" onClick={() => toggleSort('title')} className="inline-flex items-center gap-1 hover:text-[#0A0A0A]">
                  Title <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                </button>
              </th>
              <th className="px-3 py-2.5">
                <button type="button" onClick={() => toggleSort('depth')} className="inline-flex items-center gap-1 hover:text-[#0A0A0A]">
                  Depth <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                </button>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E8E8E0] bg-white">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-3 py-8 text-center font-mono text-xs uppercase tracking-wider text-[#5A5A55]">
                  Loading pages…
                </td>
              </tr>
            ) : error ? (
              <tr>
                <td colSpan={6} className="px-3 py-8 text-center text-sm text-[#B82D00]">
                  {error}
                </td>
              </tr>
            ) : !data || data.items.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-8 text-center text-sm text-[#5A5A55]">
                  No crawled pages match the current filters.
                </td>
              </tr>
            ) : (
              data.items.map((row) => (
                <tr key={row.id} className="hover:bg-[#F5F5F2]/70">
                  <td className="max-w-[280px] truncate px-3 py-2.5 font-mono text-xs">
                    <Link
                      href={`/scans/${encodeURIComponent(scanId)}/pages/${encodeURIComponent(row.id)}${shareToken ? `?share=${encodeURIComponent(shareToken)}` : ''}`}
                      className="text-[#0A0A0A] underline decoration-[#D8D8D0] underline-offset-2 hover:text-[#FF3E00] hover:decoration-[#FF3E00]"
                      title={row.url}
                    >
                      {row.url}
                    </Link>
                    {row.jsRenderSkipped && (
                      <span className="ml-1.5 border border-[#E5A50A]/60 bg-[#E5A50A]/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#7C4A03]">
                        JS skipped
                      </span>
                    )}
                    {row.status === 'failed' && (
                      <div className="mt-0.5 truncate font-sans text-[11px] text-[#B82D00]" title={row.error ?? undefined}>
                        Site error: {row.error ?? `HTTP ${row.httpStatus ?? 'error'}`} — affects SEO analysis
                      </div>
                    )}
                    {row.status === 'unverifiable' && (
                      <div className="mt-0.5 truncate font-sans text-[11px] text-[#5A5A55]" title={row.error ?? undefined}>
                        Could not verify: {row.error ?? `HTTP ${row.httpStatus ?? 'timeout'}`} — excluded from score
                      </div>
                    )}
                    {row.status === 'robots_blocked' && (
                      <div className="mt-0.5 truncate font-sans text-[11px] text-[#5A5A55]">
                        Blocked by robots.txt — excluded from score
                      </div>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px]">
                    <span
                      className={`inline-flex px-2 py-0.5 font-medium uppercase ${STATUS_BADGE[row.status] ?? 'border border-[#D8D8D0] bg-[#F5F5F2] text-[#5A5A55]'}`}
                    >
                      {row.httpStatus ?? row.status}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 font-mono text-xs font-bold tabular-nums text-[#0A0A0A]">
                    {row.pageScore ?? '—'}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 font-mono text-xs tabular-nums">
                    {row.issueCounts.fail > 0 && (
                      <span className="mr-2 font-semibold text-[#C92A00]">
                        {row.issueCounts.fail}F
                      </span>
                    )}
                    {row.issueCounts.warn > 0 && (
                      <span className="mr-2 font-semibold text-[#92400E]">
                        {row.issueCounts.warn}W
                      </span>
                    )}
                    {row.issueCounts.total === 0 && (
                      <span className="text-[#767670]">0</span>
                    )}
                    {row.issueCounts.notChecked > 0 && (
                      <span className="ml-1 text-[10px] text-[#767670]">
                        ({row.issueCounts.notChecked} NC)
                      </span>
                    )}
                  </td>
                  <td className="max-w-[220px] truncate px-3 py-2.5 text-xs text-[#5A5A55]" title={row.title ?? ''}>
                    {row.title ?? <span className="text-[#767670]">—</span>}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 font-mono text-xs tabular-nums text-[#5A5A55]">
                    {row.depth ?? '—'}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {data && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-[#5A5A55]">
          <span className="tabular-nums">
            Showing {(data.page - 1) * data.pageSize + (data.items.length > 0 ? 1 : 0)}–
            {(data.page - 1) * data.pageSize + data.items.length} of {data.total} crawled page(s)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={data.page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 border border-[#D8D8D0] bg-[#F5F5F2] px-2.5 py-1.5 font-mono text-[11px] font-medium uppercase tracking-wider text-[#0A0A0A] hover:border-[#0A0A0A] disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Prev
            </button>
            <span className="tabular-nums">
              Page {data.page} / {data.totalPages}
            </span>
            <button
              type="button"
              disabled={data.page >= data.totalPages}
              onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
              className="inline-flex items-center gap-1 border border-[#D8D8D0] bg-[#F5F5F2] px-2.5 py-1.5 font-mono text-[11px] font-medium uppercase tracking-wider text-[#0A0A0A] hover:border-[#0A0A0A] disabled:opacity-40"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
