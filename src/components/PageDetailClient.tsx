'use client';

import { AlertCircle, ArrowLeft, Gauge, Loader2, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { CategoryBreakdown } from '@/components/CategoryBreakdown';
import { CoreWebVitalsCard } from '@/components/CoreWebVitalsCard';
import { IssueList } from '@/components/IssueList';
import { ScoreGauge } from '@/components/ScoreGauge';
import type { SerializedCoreWebVitals, SerializedCrawlPageDetail, SerializedScan } from '@/lib/api/scanTypes';
import { getOwnerToken, OWNER_TOKEN_HEADER } from '@/lib/client/ownerTokenStorage';
import { getShareTokenFromWindow, SHARE_TOKEN_HEADER } from '@/lib/client/shareToken';

export function PageDetailClient({
  scanId,
  pageId,
}: {
  scanId: string;
  pageId: string;
}) {
  const [page, setPage] = useState<SerializedCrawlPageDetail | null>(null);
  const [isOwner, setIsOwner] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [ownerToken, setOwnerToken] = useState<string | null>(null);
  const [shareToken, setShareToken] = useState<string | null>(null);
  const [rescanning, setRescanning] = useState(false);
  const [loadingVitals, setLoadingVitals] = useState(false);

  useEffect(() => {
    setOwnerToken(getOwnerToken(scanId));
    setShareToken(getShareTokenFromWindow());
  }, [scanId]);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const headers: Record<string, string> = {};
        const localOwner = getOwnerToken(scanId);
        const queryShare = getShareTokenFromWindow();
        if (localOwner) headers[OWNER_TOKEN_HEADER] = localOwner;
        if (queryShare) headers[SHARE_TOKEN_HEADER] = queryShare;

        const [pageRes, scanRes] = await Promise.all([
          fetch(
            `/api/scans/${encodeURIComponent(scanId)}/pages/${encodeURIComponent(pageId)}`,
            { cache: 'no-store', headers }
          ),
          fetch(`/api/scans/${encodeURIComponent(scanId)}`, { cache: 'no-store', headers }),
        ]);
        const data = (await pageRes.json()) as SerializedCrawlPageDetail & { error?: string };
        const scanData = scanRes.ok ? ((await scanRes.json()) as SerializedScan) : null;
        if (!active) return;
        if (!pageRes.ok) {
          setError(data.error ?? 'Failed to load page details.');
        } else {
          setPage(data);
          setIsOwner(Boolean(scanData?.isOwner || localOwner));
        }
      } catch {
        if (active) setError('Network error while loading page details.');
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [scanId, pageId]);

  async function handleRescan() {
    if (!isOwner) return;
    setActionError(null);
    setRescanning(true);
    try {
      const headers: Record<string, string> = {};
      if (ownerToken) headers[OWNER_TOKEN_HEADER] = ownerToken;
      const res = await fetch(
        `/api/scans/${encodeURIComponent(scanId)}/pages/${encodeURIComponent(pageId)}/rescan`,
        {
          method: 'POST',
          headers,
        }
      );
      const data = (await res.json()) as { page?: SerializedCrawlPageDetail; error?: string };
      if (!res.ok || !data.page) {
        setActionError(data.error ?? 'Failed to rescan page.');
      } else {
        setPage(data.page);
      }
    } catch {
      setActionError('Network error while rescanning page.');
    } finally {
      setRescanning(false);
    }
  }

  async function handleLoadVitals() {
    if (!isOwner) return;
    setActionError(null);
    setLoadingVitals(true);
    try {
      const headers: Record<string, string> = {};
      if (ownerToken) headers[OWNER_TOKEN_HEADER] = ownerToken;
      const res = await fetch(
        `/api/scans/${encodeURIComponent(scanId)}/pages/${encodeURIComponent(pageId)}/vitals`,
        {
          method: 'POST',
          headers,
        }
      );
      const data = (await res.json()) as {
        coreWebVitals?: SerializedCoreWebVitals | null;
        error?: string;
      };
      if (!res.ok) {
        setActionError(data.error ?? 'Failed to load Core Web Vitals.');
      } else if (data.coreWebVitals) {
        setPage((prev) => (prev ? { ...prev, coreWebVitals: data.coreWebVitals ?? null } : prev));
      }
    } catch {
      setActionError('Network error while loading Core Web Vitals.');
    } finally {
      setLoadingVitals(false);
    }
  }

  if (loading) {
    return (
      <div className="py-8 sm:py-10">
        <div className="flex flex-col items-center justify-center border border-[#D8D8D0] bg-white p-12">
          <Loader2 className="h-7 w-7 animate-spin text-[#FF3E00] motion-reduce:animate-none" aria-hidden="true" />
          <p className="mt-3 font-mono text-xs uppercase tracking-widest text-[#5A5A55]">
            Loading page audit…
          </p>
        </div>
      </div>
    );
  }

  if (error || !page) {
    return (
      <div className="py-8 sm:py-10">
        <div className="border border-[#FF3E00]/40 bg-[#FF3E00]/5 p-8 text-center">
          <AlertCircle className="mx-auto h-8 w-8 text-[#FF3E00]" aria-hidden="true" />
          <p className="mt-2 text-sm text-[#B82D00]">{error ?? 'Page not found.'}</p>
          <Link
            href={`/scans/${encodeURIComponent(scanId)}`}
            className="mt-4 inline-flex items-center gap-1.5 border border-[#0A0A0A] bg-white px-4 py-2 font-mono text-xs font-medium uppercase tracking-wider text-[#0A0A0A] hover:bg-[#0A0A0A] hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to site report
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 py-8 sm:py-10">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href={`/scans/${encodeURIComponent(scanId)}${shareToken ? `?share=${encodeURIComponent(shareToken)}` : ''}`}
          className="inline-flex items-center gap-1.5 font-mono text-xs font-medium uppercase tracking-wider text-[#5A5A55] hover:text-[#FF3E00]"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to site report
        </Link>
        {!isOwner && (
          <span className="border border-[#D8D8D0] bg-[#F5F5F2] px-2.5 py-1 font-mono text-[10px] font-medium uppercase tracking-wider text-[#5A5A55]">
            View-only shared page (owner sign-in required for rescan / vitals / AI)
          </span>
        )}
      </div>

      <section className="border border-[#D8D8D0] bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-1.5">
            <div className="font-mono text-[11px] font-semibold uppercase tracking-widest text-[#FF3E00]">
              Page audit detail
            </div>
            <h1 className="break-all text-xl font-bold tracking-tight text-[#0A0A0A]">
              {page.url}
            </h1>
            <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] uppercase tracking-wider text-[#5A5A55]">
              <span>Status: {page.status}</span>
              {page.httpStatus !== null && <span>HTTP {page.httpStatus}</span>}
              {page.depth !== null && <span>Depth: {page.depth}</span>}
              {page.renderMode && <span>Mode: {page.renderMode}</span>}
              {page.lastRescannedAt && <span>Rescanned: {new Date(page.lastRescannedAt).toLocaleString()}</span>}
            </div>
          </div>

          {isOwner && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleRescan()}
                disabled={rescanning}
                className="inline-flex items-center gap-1.5 bg-[#0A0A0A] px-3.5 py-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-white transition hover:bg-[#FF3E00] disabled:opacity-60 motion-reduce:transition-none"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${rescanning ? 'animate-spin motion-reduce:animate-none' : ''}`} aria-hidden="true" />
                {rescanning ? 'Rescanning…' : 'Rescan this page'}
              </button>
              <button
                type="button"
                onClick={() => void handleLoadVitals()}
                disabled={loadingVitals}
                className="inline-flex items-center gap-1.5 border border-[#0A0A0A] bg-white px-3.5 py-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#0A0A0A] transition hover:bg-[#0A0A0A] hover:text-white disabled:opacity-60 motion-reduce:transition-none"
              >
                <Gauge className={`h-3.5 w-3.5 ${loadingVitals ? 'animate-pulse motion-reduce:animate-none' : ''}`} aria-hidden="true" />
                {loadingVitals ? 'Fetching vitals…' : 'Load CrUX & PageSpeed'}
              </button>
            </div>
          )}
        </div>

        {actionError && (
          <p role="alert" className="mt-3 text-xs font-medium text-[#B82D00]">
            {actionError}
          </p>
        )}

        {page.jsRenderSkipped && (
          <div className="mt-4 border border-[#E5A50A]/60 bg-[#E5A50A]/10 p-3 text-xs text-[#7C4A03]">
            Content checks were marked <strong>not checked</strong> because this page appears to
            require JavaScript rendering and the Playwright budget was exhausted.
            {isOwner ? ' Click "Rescan this page" to audit the rendered DOM.' : ''}
          </div>
        )}

        {page.inboundLinks.length > 0 && (
          <div className="mt-4 border border-[#D8D8D0] bg-[#F5F5F2] p-3">
            <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#767670]">
              Linked from ({page.inboundLinks.length})
            </div>
            <ul className="mt-1.5 space-y-0.5 font-mono text-xs text-[#0A0A0A]">
              {page.inboundLinks.slice(0, 15).map((src) => (
                <li key={src} className="truncate">{src}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <div className="grid gap-6 md:grid-cols-[240px_1fr]">
        <ScoreGauge score={page.pageScore} label="Page Score" />
        <CategoryBreakdown categories={page.categoryScores} />
      </div>

      {page.coreWebVitals ? (
        <CoreWebVitalsCard vitals={page.coreWebVitals} />
      ) : (
        <section className="border border-dashed border-[#D8D8D0] bg-white p-6 text-center text-sm text-[#5A5A55]">
          CrUX &amp; PageSpeed are loaded on demand per page to save API quota.
          {isOwner ? ' Click "Load CrUX & PageSpeed" above to fetch them for this URL.' : ''}
        </section>
      )}

      <IssueList
        checks={page.checks}
        heading="Page-Level SEO Checks"
        suggestFixContext={
          isOwner
            ? {
                scanId,
                pageId,
                ownerToken,
                imagesMissingAlt: page.imagesMissingAlt,
              }
            : undefined
        }
      />
    </div>
  );
}
