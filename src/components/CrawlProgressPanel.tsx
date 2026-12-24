'use client';

import { AlertTriangle, Clock, ShieldAlert, XCircle } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { SerializedCrawlProgress } from '@/lib/api/scanTypes';
import { categorizeCrawlReasons } from '@/lib/checks/site/types';
import { computeCrawlProgressPercent } from '@/lib/crawler/progress';
import type { ScanStatus } from '@/lib/models/Scan';

function formatEta(etaSeconds: number | null | undefined): string {
  if (etaSeconds === null || etaSeconds === undefined) return 'Calculating…';
  if (etaSeconds <= 0) return 'Finishing…';
  if (etaSeconds < 60) return `~${etaSeconds}s left`;
  const mins = Math.floor(etaSeconds / 60);
  const secs = etaSeconds % 60;
  if (mins < 60) return secs > 0 ? `~${mins}m ${secs}s left` : `~${mins}m left`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `~${hrs}h ${remMins}m left` : `~${hrs}h left`;
}

export function CrawlProgressPanel({
  progress,
  status,
  createdAt,
  canCancel = false,
  cancelling = false,
  onCancel,
}: {
  progress: SerializedCrawlProgress;
  status?: ScanStatus;
  createdAt?: string;
  canCancel?: boolean;
  cancelling?: boolean;
  onCancel?: () => void;
}) {
  const checked = progress.pagesCrawled;
  const found = progress.pagesDiscovered;
  const isActive = status === 'queued' || status === 'running';
  const isCompleted = status === 'completed';
  const maxSeenRef = useRef<number>(0);

  // Reset monotonic watermark when a new crawl starts or finishes.
  useEffect(() => {
    if (checked === 0 && (status === 'queued' || status === 'running')) {
      maxSeenRef.current = 0;
    }
  }, [checked, status]);

  const stepLower = (progress.currentStep ?? '').toLowerCase();
  const inDiscoveryStep =
    stepLower.includes('robots.txt') || stepLower.includes('collecting sitemap');
  const effectiveDiscoveryComplete =
    Boolean(progress.discoveryComplete) || (!inDiscoveryStep && found > 0 && checked > 0);

  const calc = computeCrawlProgressPercent({
    pagesDiscovered: found,
    pagesCrawled: checked,
    discoveryComplete: effectiveDiscoveryComplete,
    isActive,
    isCompleted,
    previousMaxPercent: Math.max(maxSeenRef.current, progress.progressPercent ?? 0),
  });

  if (calc.percent !== null && isActive && calc.percent > maxSeenRef.current) {
    maxSeenRef.current = Math.min(99, calc.percent);
  }

  const pct = calc.percent;
  const indeterminate = calc.indeterminate || (isActive && inDiscoveryStep && checked === 0);
  const categorizedReasons = categorizeCrawlReasons(progress.limitsHit);
  const finalizing = status === 'running' && found > 0 && checked >= found;
  const sitemapLabel =
    progress.sitemapFound === false && effectiveDiscoveryComplete && progress.sitemapUrlsFound === 0
      ? 'No sitemap'
      : `${progress.sitemapUrlsChecked} / ${progress.sitemapUrlsFound}`;

  const stats = [
    {
      label: 'Pages checked / found',
      value: `${checked} / ${found}`,
    },
    {
      label:
        (progress.sitemapFilesFetched ?? 0) > 0
          ? `Sitemap URLs (${progress.sitemapFilesFetched} files)`
          : 'Sitemap checked / found',
      value: sitemapLabel,
    },
    { label: 'Queued', value: progress.pagesQueued },
    { label: 'Failed', value: progress.pagesFailed },
    {
      label: 'Est. time left',
      value: formatEta(progress.etaSeconds),
      icon: true,
    },
  ];

  const queuedMs =
    status === 'queued' && createdAt ? Math.max(0, Date.now() - Date.parse(createdAt)) : 0;
  const queuedTooLong = status === 'queued' && queuedMs > 10_000;

  return (
    <div className="mt-5 space-y-3 border border-[#282828] bg-[#0A0A0A] p-4 text-[#F5F5F2]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {progress.currentStep && (
          <div className="min-w-0 flex-1 border border-[#282828] bg-[#141414] px-3 py-2.5">
            <div className="flex items-center justify-between gap-2 font-mono text-[10px] font-medium uppercase tracking-widest text-[#8A8A82]">
              <span className="inline-flex items-center gap-2">
                <span className="status-beacon inline-block h-2 w-2 rounded-full bg-[#00D664]" aria-hidden="true" />
                Current step
              </span>
              <span className="tabular-nums text-[#00D664]">
                {indeterminate || pct === null ? 'Discovering…' : `${pct}%`}
              </span>
            </div>
            <div className="mt-1 text-sm font-medium text-[#F5F5F2]">
              {finalizing ? 'Finalizing site-wide checks and saving report…' : progress.currentStep}
            </div>
            {progress.currentUrl && (
              <div className="mt-0.5 truncate font-mono text-xs text-[#8A8A82]">
                {progress.currentUrl}
              </div>
            )}
          </div>
        )}

        {(status === 'queued' || status === 'running') &&
          (canCancel && onCancel ? (
            <button
              type="button"
              onClick={onCancel}
              disabled={cancelling}
              className="inline-flex items-center gap-1.5 border border-[#FF3E00] bg-transparent px-3.5 py-2 font-mono text-xs font-medium uppercase tracking-wider text-[#FF3E00] transition hover:bg-[#FF3E00] hover:text-white disabled:opacity-60 motion-reduce:transition-none"
            >
              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
              {cancelling ? 'Cancelling…' : 'Cancel crawl'}
            </button>
          ) : (
            <span className="border border-[#282828] bg-[#141414] px-3 py-1.5 font-mono text-[10px] uppercase tracking-wider text-[#8A8A82]">
              View-only link (owner token required to cancel)
            </span>
          ))}
      </div>

      {(found > 0 || isActive) && (
        <div className="h-1.5 w-full overflow-hidden bg-[#282828]">
          {indeterminate || pct === null ? (
            <div
              className="h-full w-1/3 animate-pulse bg-[#FF3E00] motion-reduce:animate-none"
              role="progressbar"
              aria-label="Discovering pages to crawl"
            />
          ) : (
            <div
              className="h-full bg-[#FF3E00] transition-all duration-300 motion-reduce:transition-none"
              style={{ width: `${pct}%` }}
              role="progressbar"
              aria-valuenow={checked}
              aria-valuemin={0}
              aria-valuemax={found}
              aria-label="Crawl progress"
            />
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-px border border-[#282828] bg-[#282828] sm:grid-cols-5">
        {stats.map((stat) => (
          <div key={stat.label} className="bg-[#141414] px-3 py-2.5">
            <div className="flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-[#8A8A82]">
              {stat.icon && <Clock className="h-3 w-3 text-[#00D664]" aria-hidden="true" />}
              <span>{stat.label}</span>
            </div>
            <div className="mt-1 font-mono text-base font-bold tabular-nums text-[#F5F5F2] sm:text-lg">
              {stat.value}
            </div>
          </div>
        ))}
      </div>

      {progress.urlTrapsStopped > 0 && (
        <div className="flex items-start gap-2 border border-[#E5A50A]/50 bg-[#E5A50A]/10 p-3 text-xs text-[#FDE68A]">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">
              Stopped {progress.urlTrapsStopped} potential URL trap link(s)
            </p>
            {progress.urlTrapSamples.length > 0 && (
              <ul className="mt-1 list-disc space-y-0.5 pl-4 font-mono text-[11px]">
                {progress.urlTrapSamples.map((sample) => (
                  <li key={sample}>{sample}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {(progress.sitemapErrors?.length ?? 0) > 0 && (
        <div className="flex items-start gap-2 border border-[#DC2626]/50 bg-[#DC2626]/10 p-3 text-xs text-[#FCA5A5]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">Sitemap discovery errors ({progress.sitemapErrors!.length})</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4 font-mono text-[11px]">
              {progress.sitemapErrors!.slice(0, 5).map((err) => (
                <li key={err}>{err}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {queuedTooLong && (
        <div className="flex items-start gap-2 border border-[#E5A50A]/50 bg-[#E5A50A]/10 p-3 text-xs text-[#FDE68A]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            This scan has been waiting in the queue for over 10 seconds. Confirm{' '}
            <code className="font-mono">npm run worker</code> is running so it consumes{' '}
            <code className="font-mono">seo-doctor-site-scans</code>.
          </span>
        </div>
      )}

      {categorizedReasons.length > 0 && (
        <div className="space-y-2 border border-[#282828] bg-[#141414] p-3 text-xs">
          <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#FDE68A]">
            Audit Notes ({categorizedReasons.length})
          </div>
          <ul className="space-y-1.5">
            {categorizedReasons.map((item) => (
              <li key={item.key} className="leading-relaxed text-[#E5E5DF]">
                <span
                  className={`mr-2 inline-block border px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider ${
                    item.category === 'subscription_limit'
                      ? 'border-[#FF3E00]/60 bg-[#FF3E00]/15 text-[#FF8A66]'
                      : item.category === 'page_error'
                        ? 'border-[#DC2626]/60 bg-[#DC2626]/15 text-[#FCA5A5]'
                        : item.category === 'crawler_access'
                          ? 'border-[#38BDF8]/50 bg-[#0369A1]/20 text-[#BAE6FD]'
                          : 'border-[#E5A50A]/50 bg-[#E5A50A]/15 text-[#FDE68A]'
                  }`}
                >
                  {item.category === 'subscription_limit'
                    ? 'Plan Limit'
                    : item.category === 'page_error'
                      ? 'Site Error'
                      : item.category === 'crawler_access'
                        ? 'Access / Block'
                        : 'Protection'}
                </span>
                <strong className="text-[#F5F5F2]">{item.label}:</strong> {item.description}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
