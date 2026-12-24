'use client';

import { AlertTriangle } from 'lucide-react';
import { ScoreGauge } from '@/components/ScoreGauge';
import type { CrawlSummaryDoc, SiteHealthBreakdownDoc } from '@/lib/models/Scan';

export function SiteHealthCard({
  score,
  breakdown,
  summary,
}: {
  score: number | null;
  breakdown: SiteHealthBreakdownDoc | null;
  summary: CrawlSummaryDoc | null;
}) {
  const isPartial = breakdown?.isPartial || summary?.isPartial || false;
  const pagesChecked = summary?.totalPages ?? breakdown?.pagesScored ?? 0;
  const pagesFound = summary?.pagesDiscovered ?? pagesChecked;
  const legacyUnscored =
    (summary?.healthyPages ?? 0) > 0 && (breakdown?.pagesScored ?? 0) === 0;

  return (
    <div className="grid gap-4 md:grid-cols-[240px_1fr]">
      <ScoreGauge
        score={score}
        label={isPartial ? 'Site Health (Partial)' : 'Site Health Score'}
        subtitle="SEO Doctor's own measure (not a Google score). Formula: 70% avg page score + 30% site checks."
      />
      <div className="border border-[#D8D8D0] bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8E8E0] pb-3">
          <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
            Score Breakdown (SEO Doctor Measure — Not a Google Score)
          </h2>
          {isPartial && (
            <span className="inline-flex items-center gap-1 border border-[#E5A50A]/60 bg-[#E5A50A]/15 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#7C4A03]">
              <AlertTriangle className="h-3 w-3" aria-hidden="true" />
              Partial
            </span>
          )}
        </div>

        <p className="mt-3 text-xs leading-relaxed text-[#5A5A55]">
          Calculated as <code className="border border-[#E8E8E0] bg-[#F5F5F2] px-1 py-0.5 font-mono text-[#0A0A0A]">round(0.70 × avgPageScore + 0.30 × siteChecksScore)</code>.
          Checks marked <em>not checked</em> (including HTTP 403, 429, 5xx, timeouts, and skipped
          JS-rendered shells) are excluded so they never lower scores.
        </p>

        {legacyUnscored && (
          <div className="mt-3 flex items-start gap-2 border border-[#E5A50A]/60 bg-[#E5A50A]/10 p-3 text-xs text-[#7C4A03]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              This scan recorded {summary?.healthyPages} healthy page(s) with{' '}
              <strong>0 pages scored</strong>. That happens when a scan was executed by an older
              worker process predating per-page scoring. Restart{' '}
              <code className="font-mono">npm run worker</code> and run a fresh scan to score every
              page.
            </span>
          </div>
        )}

        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="border border-[#D8D8D0] bg-[#F5F5F2] p-4">
            <div className="font-mono text-[10px] uppercase tracking-widest text-[#767670]">
              Avg page score (70%)
            </div>
            <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[#0A0A0A]">
              {breakdown?.avgPageScore ?? '—'}
            </div>
            <div className="mt-1 font-mono text-[11px] text-[#5A5A55]">
              {breakdown?.pagesScored ?? 0} page(s) scored
            </div>
          </div>

          <div className="border border-[#D8D8D0] bg-[#F5F5F2] p-4">
            <div className="font-mono text-[10px] uppercase tracking-widest text-[#767670]">
              Site-wide checks (30%)
            </div>
            <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[#0A0A0A]">
              {breakdown?.siteChecksScore ?? '—'}
            </div>
            <div className="mt-1 font-mono text-[11px] text-[#5A5A55]">
              Duplicates, links, sitemaps, orphans
            </div>
          </div>

          <div className="border border-[#D8D8D0] bg-[#F5F5F2] p-4">
            <div className="font-mono text-[10px] uppercase tracking-widest text-[#767670]">
              Pages checked vs found
            </div>
            <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[#0A0A0A]">
              {pagesChecked} / {pagesFound}
            </div>
            <div className="mt-1 font-mono text-[11px] text-[#5A5A55]">
              {pagesFound > pagesChecked
                ? `${pagesFound - pagesChecked} unchecked (not assumed passed)`
                : 'All discovered pages checked'}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
