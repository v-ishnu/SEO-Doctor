'use client';

import { ArrowLeft, Check, Copy, Download, Globe, Layers, Link2Off, ListFilter, Loader2, Share2, AlertCircle } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { CategoryBreakdown } from '@/components/CategoryBreakdown';
import { CoreWebVitalsCard } from '@/components/CoreWebVitalsCard';
import { CrawledPagesTable } from '@/components/CrawledPagesTable';
import { CrawlProgressPanel } from '@/components/CrawlProgressPanel';
import { IssueList } from '@/components/IssueList';
import { IssuesBySeverityPanel } from '@/components/IssuesBySeverityPanel';
import { ScoreGauge } from '@/components/ScoreGauge';
import { SiteChecksList } from '@/components/SiteChecksList';
import { SiteHealthCard } from '@/components/SiteHealthCard';
import { SiteSummaryCard } from '@/components/SiteSummaryCard';
import type { SerializedScan } from '@/lib/api/scanTypes';
import { getOwnerToken, OWNER_TOKEN_HEADER } from '@/lib/client/ownerTokenStorage';
import { getShareTokenFromWindow, SHARE_TOKEN_HEADER } from '@/lib/client/shareToken';

export function ScanReportClient({ scanId }: { scanId: string }) {
  const [scan, setScan] = useState<SerializedScan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pollWarning, setPollWarning] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [ownerToken, setOwnerToken] = useState<string | null>(null);
  const [shareToken, setShareToken] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [shareBusy, setShareBusy] = useState(false);
  const [createdShareUrl, setCreatedShareUrl] = useState<string | null>(null);
  const [copiedShare, setCopiedShare] = useState(false);

  useEffect(() => {
    setOwnerToken(getOwnerToken(scanId));
    setShareToken(getShareTokenFromWindow());
  }, [scanId]);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let consecutiveFailures = 0;

    const scheduleRetry = (isActiveScan: boolean) => {
      consecutiveFailures += 1;
      // Exponential backoff (2s, 4s, 6s, 8s, capped at 10s) so transient blips never freeze progress.
      const delayMs = Math.min(10_000, 2000 * consecutiveFailures);
      if (isActiveScan || consecutiveFailures <= 6) {
        setPollWarning(
          `Connection interrupted while checking live audit status. Retrying in ${Math.round(delayMs / 1000)}s…`
        );
        timer = setTimeout(() => {
          void poll();
        }, delayMs);
      } else {
        setPollWarning(null);
        setError('Could not reach the server to check scan status. Refresh the page to reconnect.');
        setLoading(false);
      }
    };

    async function poll() {
      try {
        const headers: Record<string, string> = {};
        const localOwner = getOwnerToken(scanId);
        const queryShare = getShareTokenFromWindow();
        if (localOwner) headers[OWNER_TOKEN_HEADER] = localOwner;
        if (queryShare) headers[SHARE_TOKEN_HEADER] = queryShare;

        const res = await fetch(`/api/scans/${encodeURIComponent(scanId)}`, {
          cache: 'no-store',
          headers,
        });

        // Retry transient server/rate-limit errors instead of stopping polling permanently.
        if (res.status >= 500 || res.status === 429) {
          if (!active) return;
          scheduleRetry(true);
          return;
        }

        const data = (await res.json()) as SerializedScan & { error?: string };
        if (!active) return;

        if (!res.ok) {
          setPollWarning(null);
          setError(data.error ?? 'Failed to load scan report.');
          setLoading(false);
          return;
        }

        consecutiveFailures = 0;
        setPollWarning(null);
        setError(null);
        setScan(data);
        setLoading(false);

        if (data.status === 'queued' || data.status === 'running') {
          timer = setTimeout(() => {
            void poll();
          }, 2000);
        }
      } catch {
        if (!active) return;
        scheduleRetry(true);
      }
    }

    void poll();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [scanId]);

  const isEffectiveOwner = Boolean(scan?.isOwner || ownerToken);

  async function handleCancel() {
    if (!isEffectiveOwner) return;
    setCancelling(true);
    try {
      const headers: Record<string, string> = {};
      if (ownerToken) headers[OWNER_TOKEN_HEADER] = ownerToken;
      const res = await fetch(`/api/scans/${encodeURIComponent(scanId)}/cancel`, {
        method: 'POST',
        headers,
      });
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        setError(data.error ?? 'Could not cancel scan.');
      }
    } finally {
      setCancelling(false);
    }
  }

  async function handleCreateShare() {
    setShareBusy(true);
    try {
      const res = await fetch(`/api/scans/${encodeURIComponent(scanId)}/share`, {
        method: 'POST',
      });
      const data = (await res.json()) as { sharePath?: string; shareEnabled?: boolean; error?: string };
      if (!res.ok || !data.sharePath) {
        setError(data.error ?? 'Could not create share link.');
      } else {
        setCreatedShareUrl(`${window.location.origin}${data.sharePath}`);
        setScan((prev) => (prev ? { ...prev, shareEnabled: true } : prev));
      }
    } finally {
      setShareBusy(false);
    }
  }

  async function handleRevokeShare() {
    setShareBusy(true);
    try {
      const res = await fetch(`/api/scans/${encodeURIComponent(scanId)}/share`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        setError(data.error ?? 'Could not revoke share link.');
      } else {
        setCreatedShareUrl(null);
        setScan((prev) => (prev ? { ...prev, shareEnabled: false } : prev));
      }
    } finally {
      setShareBusy(false);
    }
  }

  async function handleCopyShare() {
    if (!createdShareUrl) return;
    try {
      await navigator.clipboard.writeText(createdShareUrl);
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 1500);
    } catch {
      // ignore clipboard errors
    }
  }

  if (loading) {
    return (
      <div className="py-8 sm:py-10">
        <div className="flex flex-col items-center justify-center border border-[#D8D8D0] bg-white p-12 text-center">
          <Loader2 className="h-7 w-7 animate-spin text-[#FF3E00] motion-reduce:animate-none" aria-hidden="true" />
          <p className="mt-3 font-mono text-xs uppercase tracking-widest text-[#5A5A55]">
            Loading scan report…
          </p>
        </div>
      </div>
    );
  }

  if (error || !scan) {
    return (
      <div className="py-8 sm:py-10">
        <div className="border border-[#FF3E00]/40 bg-[#FF3E00]/5 p-8 text-center">
          <AlertCircle className="mx-auto h-8 w-8 text-[#FF3E00]" aria-hidden="true" />
          <h1 className="mt-3 text-lg font-bold text-[#0A0A0A]">Unable to load report</h1>
          <p className="mt-1 text-sm text-[#B82D00]">{error ?? 'Scan not found.'}</p>
          <Link
            href="/"
            className="mt-5 inline-flex items-center gap-2 border border-[#0A0A0A] bg-white px-4 py-2 font-mono text-xs font-medium uppercase tracking-wider text-[#0A0A0A] transition hover:bg-[#0A0A0A] hover:text-white motion-reduce:transition-none"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to SEO Doctor
          </Link>
        </div>
      </div>
    );
  }

  const isMultiPage = scan.mode === 'site' || scan.mode === 'list';
  const showMultiResults = scan.status === 'completed' || scan.status === 'cancelled';

  return (
    <div className="space-y-6 py-8 sm:py-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 font-mono text-xs font-medium uppercase tracking-wider text-[#5A5A55] hover:text-[#FF3E00]"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Run another audit
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          {!isEffectiveOwner && (
            <span className="border border-[#D8D8D0] bg-[#F5F5F2] px-2.5 py-1 font-mono text-[10px] font-medium uppercase tracking-wider text-[#5A5A55]">
              View-only shared report
            </span>
          )}
          {scan.isOwner && !scan.isLegacyScan && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={shareBusy}
                onClick={() => void handleCreateShare()}
                className="inline-flex items-center gap-1 border border-[#0A0A0A] bg-white px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#0A0A0A] transition hover:bg-[#0A0A0A] hover:text-white disabled:opacity-50 motion-reduce:transition-none"
              >
                <Share2 className="h-3 w-3" aria-hidden="true" />
                {scan.shareEnabled ? 'Rotate share link' : 'Share view-only link'}
              </button>
              {scan.shareEnabled && (
                <button
                  type="button"
                  disabled={shareBusy}
                  onClick={() => void handleRevokeShare()}
                  className="inline-flex items-center gap-1 border border-[#FF3E00]/50 bg-[#FF3E00]/10 px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#B82D00] transition hover:bg-[#FF3E00] hover:text-white disabled:opacity-50 motion-reduce:transition-none"
                >
                  <Link2Off className="h-3 w-3" aria-hidden="true" />
                  Revoke link
                </button>
              )}
            </div>
          )}
          <span className="font-mono text-[11px] text-[#767670]">
            ID: <code className="font-mono text-[#0A0A0A]">{scan.id}</code>
          </span>
        </div>
      </div>

      {createdShareUrl && (
        <div className="flex flex-wrap items-center justify-between gap-2 border border-[#0A0A0A] bg-[#0A0A0A] px-4 py-3 text-xs text-[#F5F5F2]">
          <div className="min-w-0 flex-1">
            <p className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#00D664]">
              View-only share link created (shown once):
            </p>
            <p className="mt-1 break-all font-mono text-[11px] text-[#F5F5F2]">{createdShareUrl}</p>
          </div>
          <button
            type="button"
            onClick={() => void handleCopyShare()}
            className="inline-flex items-center gap-1 border border-[#282828] bg-[#141414] px-3 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-white hover:border-[#FF3E00] hover:text-[#FF3E00]"
          >
            {copiedShare ? (
              <>
                <Check className="h-3.5 w-3.5" aria-hidden="true" /> Copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" /> Copy link
              </>
            )}
          </button>
        </div>
      )}

      {/* Header card */}
      <section className="border border-[#D8D8D0] bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-1.5">
            <div className="flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-widest text-[#FF3E00]">
              {scan.mode === 'site' ? (
                <>
                  <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                  {scan.crawlStrategy === 'sitemap' ? 'All sitemap pages report' : 'Site crawl report'}{' '}
                  ({scan.pageLimit === null ? 'unlimited' : `limit: ${scan.pageLimit} pages`})
                </>
              ) : scan.mode === 'list' ? (
                <>
                  <ListFilter className="h-3.5 w-3.5" aria-hidden="true" />
                  Chosen URLs report ({scan.pageLimit ?? 0} URLs)
                </>
              ) : (
                <>
                  <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                  Single-page audit report
                </>
              )}
            </div>
            <h1 className="break-all text-xl font-bold tracking-tight text-[#0A0A0A] sm:text-2xl">
              {scan.finalUrl ?? scan.normalizedUrl}
            </h1>
            <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] uppercase tracking-wider text-[#5A5A55]">
              <span>Status: {scan.status}</span>
              {scan.httpStatus !== null && <span>HTTP {scan.httpStatus}</span>}
              {scan.renderMode && <span>Mode: {scan.renderMode}</span>}
              {scan.meta.responseTimeMs !== null && (
                <span className="tabular-nums">Fetch time: {scan.meta.responseTimeMs} ms</span>
              )}
              {scan.meta.robotsAllowed !== null && (
                <span>robots.txt: {scan.meta.robotsAllowed ? 'allowed' : 'disallowed'}</span>
              )}
            </div>
          </div>

          {isMultiPage && showMultiResults && (
            <div className="flex flex-wrap gap-2">
              <a
                href={`/api/scans/${encodeURIComponent(scan.id)}/export?scope=pages${shareToken ? `&share=${encodeURIComponent(shareToken)}` : ''}`}
                className="inline-flex items-center gap-1.5 border border-[#0A0A0A] bg-white px-3 py-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#0A0A0A] transition hover:bg-[#0A0A0A] hover:text-white motion-reduce:transition-none"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Pages CSV
              </a>
              <a
                href={`/api/scans/${encodeURIComponent(scan.id)}/export?scope=issues${shareToken ? `&share=${encodeURIComponent(shareToken)}` : ''}`}
                className="inline-flex items-center gap-1.5 border border-[#0A0A0A] bg-white px-3 py-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#0A0A0A] transition hover:bg-[#0A0A0A] hover:text-white motion-reduce:transition-none"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Issues CSV
              </a>
            </div>
          )}
        </div>

        {(scan.status === 'queued' || scan.status === 'running') && (
          <>
            {pollWarning && (
              <div className="mt-4 border border-[#D97706]/50 bg-[#FEF3C7]/80 px-3 py-2 font-mono text-[11px] text-[#92400E]">
                {pollWarning}
              </div>
            )}
            <div className="mt-5 flex items-center gap-3 border border-[#D8D8D0] bg-[#F5F5F2] p-4 text-sm text-[#0A0A0A]">
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#FF3E00] motion-reduce:animate-none" aria-hidden="true" />
              <span>
                {scan.status === 'queued'
                  ? isMultiPage
                    ? 'Your scan is queued on the dedicated crawl queue…'
                    : 'Your audit is queued and waiting for an available worker…'
                  : isMultiPage
                    ? 'Crawling pages politely, running per-page checks, and analyzing site-wide signals…'
                    : 'Auditing page safely, checking robots.txt, links, and Core Web Vitals…'}
              </span>
            </div>
            {isMultiPage && scan.crawlProgress && (
              <CrawlProgressPanel
                progress={scan.crawlProgress}
                status={scan.status}
                createdAt={scan.createdAt}
                canCancel={isEffectiveOwner}
                cancelling={cancelling}
                onCancel={() => void handleCancel()}
              />
            )}
          </>
        )}

        {scan.status === 'failed' && (
          <div className="mt-5 border border-[#FF3E00]/40 bg-[#FF3E00]/10 p-4 text-sm text-[#B82D00]">
            <p className="font-mono text-xs font-semibold uppercase tracking-wider">Audit failed</p>
            <p className="mt-1">{scan.error ?? 'An unknown error occurred.'}</p>
          </div>
        )}

        {(scan.status === 'completed' || scan.status === 'cancelled') && scan.error && (
          <div className="mt-4 border border-[#E5A50A]/60 bg-[#E5A50A]/10 p-3 text-xs text-[#7C4A03]">
            {scan.error}
          </div>
        )}
      </section>

      {showMultiResults && isMultiPage && (
        <>
          <SiteHealthCard
            score={scan.siteHealthScore}
            breakdown={scan.siteHealthBreakdown}
            summary={scan.crawlSummary}
          />

          {scan.crawlSummary && <SiteSummaryCard summary={scan.crawlSummary} />}

          <IssuesBySeverityPanel
            scanId={scan.id}
            isOwner={isEffectiveOwner}
            ownerToken={ownerToken}
            shareToken={shareToken}
          />

          <CrawledPagesTable scanId={scan.id} shareToken={shareToken} />

          {scan.siteChecks.length > 0 && <SiteChecksList siteChecks={scan.siteChecks} />}
        </>
      )}

      {scan.status === 'completed' && !isMultiPage && (
        <>
          <div className="grid gap-6 md:grid-cols-[240px_1fr]">
            <ScoreGauge score={scan.overallScore} />
            <CategoryBreakdown categories={scan.categoryScores} />
          </div>

          <CoreWebVitalsCard vitals={scan.coreWebVitals} />

          <IssueList
            checks={scan.checks}
            suggestFixContext={
              isEffectiveOwner
                ? {
                    scanId: scan.id,
                    pageId: null,
                    ownerToken,
                    imagesMissingAlt: scan.imagesMissingAlt,
                  }
                : undefined
            }
          />
        </>
      )}
    </div>
  );
}
