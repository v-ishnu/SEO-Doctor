'use client';

import { AlertTriangle } from 'lucide-react';
import { categorizeCrawlReasons } from '@/lib/checks/site/types';
import type { CrawlSummaryDoc } from '@/lib/models/Scan';

export function SiteSummaryCard({ summary }: { summary: CrawlSummaryDoc }) {
  const pagesFound = Math.max(summary.pagesDiscovered ?? 0, summary.totalPages);
  const pagesUnchecked = Math.max(0, pagesFound - summary.totalPages);
  const serverErrors = summary.serverErrorPages ?? 0;
  const non5xxUnverifiable = Math.max(0, (summary.unverifiablePages ?? 0) - serverErrors);
  const sitemapMissing =
    summary.sitemapFound === false && summary.sitemapUrlsFound === 0;

  const metrics = [
    {
      label: 'Pages checked / found',
      value: `${summary.totalPages} / ${pagesFound}`,
      tone: pagesUnchecked > 0 ? 'text-[#92400E]' : 'text-[#0A0A0A]',
    },
    { label: 'Healthy (2xx)', value: summary.healthyPages, tone: 'text-[#008A40]' },
    { label: 'Redirects', value: summary.redirectPages, tone: 'text-[#92400E]' },
    { label: 'Failed (4xx)', value: summary.failedPages, tone: 'text-[#C92A00]' },
    { label: 'Server errors (5xx)', value: serverErrors, tone: serverErrors > 0 ? 'text-[#C92A00]' : 'text-[#5A5A55]' },
    {
      label: 'Could not verify',
      value: non5xxUnverifiable,
      tone: 'text-[#5A5A55]',
    },
    { label: 'noindex pages', value: summary.noindexPages, tone: 'text-[#92400E]' },
    {
      label:
        (summary.sitemapFilesFetched ?? 0) > 0
          ? `Sitemap URLs (${summary.sitemapFilesFetched} files)`
          : 'Sitemap checked / found',
      value: sitemapMissing
        ? 'No sitemap'
        : `${summary.sitemapUrlsChecked} / ${summary.sitemapUrlsFound}`,
      tone: summary.sitemapUrlsUnchecked > 0 ? 'text-[#92400E]' : 'text-[#0A0A0A]',
    },
  ];

  return (
    <section className="border border-[#D8D8D0] bg-white p-6">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8E8E0] pb-3">
        <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
          Site Crawl Summary
        </h2>
        {summary.isPartial && (
          <span className="inline-flex items-center gap-1 border border-[#E5A50A]/60 bg-[#E5A50A]/15 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#7C4A03]">
            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
            Partial crawl
          </span>
        )}
      </div>

      {summary.isPartial && (
        <div className="mt-4 space-y-2 border border-[#D97706]/50 bg-[#FEF3C7]/80 p-3.5 text-xs text-[#92400E]">
          <div>
            <strong>Partial audit result:</strong> This audit analysed{' '}
            <strong>{summary.totalPages}</strong> of <strong>{pagesFound}</strong> discovered
            page(s).
            {(summary.pagesLeftOut ?? 0) > 0 && (
              <>
                {' '}
                <strong>{summary.pagesLeftOut} discovered page(s) were left out</strong>.
              </>
            )}{' '}
            Unchecked pages are never assumed to have passed.
          </div>
          {summary.partialReasons.length > 0 && (
            <ul className="space-y-1 border-t border-[#D97706]/30 pt-2">
              {categorizeCrawlReasons(summary.partialReasons).map((item) => (
                <li key={item.key}>
                  <span className="font-mono text-[10px] font-bold uppercase tracking-wider">
                    [{item.category === 'subscription_limit'
                      ? 'Plan Limit'
                      : item.category === 'page_error'
                        ? 'Site Error'
                        : item.category === 'crawler_access'
                          ? 'Access / Block'
                          : 'Protection'}]
                  </span>{' '}
                  <strong>{item.label}:</strong> {item.description}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {(summary.urlTrapsStopped ?? 0) > 0 && (
        <div className="mt-3 border border-[#E5A50A]/60 bg-[#E5A50A]/10 p-3 text-xs text-[#7C4A03]">
          <strong>URL trap protection:</strong> Stopped {summary.urlTrapsStopped} endless query,
          calendar, or repeating-path link(s) to keep the crawl finite.
          {summary.urlTrapSamples && summary.urlTrapSamples.length > 0 && (
            <ul className="mt-1 list-disc space-y-0.5 pl-4 font-mono text-[11px]">
              {summary.urlTrapSamples.map((sample) => (
                <li key={sample}>{sample}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 font-mono text-[11px] text-[#5A5A55]">
        {sitemapMissing && (
          <span>No valid XML sitemap was found; pages were discovered by following internal links.</span>
        )}
        {summary.sitemapUrlsFound > 0 && summary.sitemapUrlsUnchecked > 0 && (
          <span className="font-semibold text-[#7C4A03]">
            Sitemap: {summary.sitemapUrlsChecked} of {summary.sitemapUrlsFound} checked (
            {summary.sitemapUrlsUnchecked} unchecked).
          </span>
        )}
        {(summary.jsSkippedPages ?? 0) > 0 && (
          <span className="font-semibold text-[#7C4A03]">
            JS render skipped: {summary.jsSkippedPages}.
          </span>
        )}
        {(summary.externalLinksChecked ?? 0) > 0 || (summary.externalLinksUnchecked ?? 0) > 0 ? (
          <span>
            External links checked once &amp; cached: {summary.externalLinksChecked ?? 0} checked
            {(summary.externalLinksUnchecked ?? 0) > 0
              ? ` (${summary.externalLinksUnchecked} unchecked due to per-scan cap)`
              : ''}
            .
          </span>
        ) : null}
        {(summary.robotsBlockedPages ?? 0) > 0 && (
          <span>robots.txt blocked: {summary.robotsBlockedPages}.</span>
        )}
      </div>

      {(summary.sitemapErrors?.length ?? 0) > 0 && (
        <div className="mt-3 border border-[#FF3E00]/40 bg-[#FF3E00]/5 p-3 text-xs text-[#B82D00]">
          <strong>Sitemap discovery errors ({summary.sitemapErrors!.length}):</strong>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 font-mono text-[11px]">
            {summary.sitemapErrors!.slice(0, 5).map((err) => (
              <li key={err}>{err}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-4 grid grid-cols-2 gap-px border border-[#D8D8D0] bg-[#D8D8D0] sm:grid-cols-4">
        {metrics.map((metric) => (
          <div key={metric.label} className="bg-[#F5F5F2] p-3.5">
            <div className="font-mono text-[10px] uppercase tracking-widest text-[#767670]">
              {metric.label}
            </div>
            <div className={`mt-1.5 font-mono text-xl font-bold tabular-nums ${metric.tone}`}>
              {metric.value}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
