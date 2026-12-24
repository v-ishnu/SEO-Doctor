'use client';

import { AlertTriangle, CheckCircle2, HelpCircle, XCircle } from 'lucide-react';
import { useState } from 'react';
import { SuggestFixPanel } from '@/components/SuggestFixPanel';
import { CATEGORY_LABELS, CHECK_METADATA } from '@/lib/checks/metadata';
import type { CheckResultDoc, CheckSeverity, CheckStatus } from '@/lib/models/Scan';

type FilterKey = 'all' | 'issues' | 'not_checked' | 'pass';

const SEVERITY_BADGE: Record<CheckSeverity, string> = {
  critical: 'border border-[#FF3E00]/40 bg-[#FF3E00]/10 text-[#B82D00]',
  high: 'border border-[#FF3E00]/30 bg-[#FF3E00]/5 text-[#C92A00]',
  medium: 'border border-[#E5A50A]/60 bg-[#E5A50A]/15 text-[#7C4A03]',
  low: 'border border-[#D8D8D0] bg-[#F5F5F2] text-[#5A5A55]',
  info: 'border border-[#D8D8D0] bg-white text-[#5A5A55]',
};

const STATUS_BADGE: Record<CheckStatus, { label: string; className: string }> = {
  pass: { label: 'Pass', className: 'border border-[#008A40]/30 bg-[#00D664]/10 text-[#006B31]' },
  warn: { label: 'Warning', className: 'border border-[#E5A50A]/60 bg-[#E5A50A]/15 text-[#7C4A03]' },
  fail: { label: 'Fail', className: 'border border-[#FF3E00]/40 bg-[#FF3E00]/10 text-[#B82D00]' },
  not_checked: { label: 'Not checked', className: 'border border-[#D8D8D0] bg-[#F5F5F2] text-[#5A5A55]' },
};

function StatusIcon({ status }: { status: CheckStatus }) {
  switch (status) {
    case 'pass':
      return <CheckCircle2 className="h-4 w-4 shrink-0 text-[#008A40]" aria-hidden="true" />;
    case 'warn':
      return <AlertTriangle className="h-4 w-4 shrink-0 text-[#B45309]" aria-hidden="true" />;
    case 'fail':
      return <XCircle className="h-4 w-4 shrink-0 text-[#FF3E00]" aria-hidden="true" />;
    case 'not_checked':
      return <HelpCircle className="h-4 w-4 shrink-0 text-[#767670]" aria-hidden="true" />;
  }
}

export interface SuggestFixContext {
  scanId: string;
  pageId: string | null;
  ownerToken?: string | null;
  imagesMissingAlt?: string[];
}

export function IssueList({
  checks,
  heading = 'Audit Checks (Sorted by Priority & Fixed Severity)',
  suggestFixContext,
}: {
  checks: CheckResultDoc[];
  heading?: string;
  suggestFixContext?: SuggestFixContext;
}) {
  const [filter, setFilter] = useState<FilterKey>('all');

  const counts = {
    all: checks.length,
    issues: checks.filter((c) => c.status === 'fail' || c.status === 'warn').length,
    not_checked: checks.filter((c) => c.status === 'not_checked').length,
    pass: checks.filter((c) => c.status === 'pass').length,
  };

  const visible = checks.filter((check) => {
    if (filter === 'all') return true;
    if (filter === 'issues') return check.status === 'fail' || check.status === 'warn';
    if (filter === 'not_checked') return check.status === 'not_checked';
    return check.status === 'pass';
  });

  const tabs: Array<{ key: FilterKey; label: string }> = [
    { key: 'all', label: `All (${counts.all})` },
    { key: 'issues', label: `Issues (${counts.issues})` },
    { key: 'not_checked', label: `Not checked (${counts.not_checked})` },
    { key: 'pass', label: `Passed (${counts.pass})` },
  ];

  return (
    <section className="border border-[#D8D8D0] bg-white p-6">
      <div className="flex flex-col justify-between gap-3 border-b border-[#E8E8E0] pb-4 sm:flex-row sm:items-center">
        <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
          {heading}
        </h2>
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="Filter checks">
          {tabs.map((tab) => {
            const active = filter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(tab.key)}
                className={`border px-2.5 py-1.5 font-mono text-[11px] font-medium uppercase tracking-wider transition motion-reduce:transition-none ${
                  active
                    ? 'border-[#0A0A0A] bg-[#0A0A0A] text-white'
                    : 'border-[#D8D8D0] bg-[#F5F5F2] text-[#5A5A55] hover:border-[#0A0A0A] hover:text-[#0A0A0A]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-5 space-y-3">
        {visible.length === 0 ? (
          <p className="border border-dashed border-[#D8D8D0] p-6 text-center font-mono text-xs uppercase tracking-wider text-[#5A5A55]">
            No checks match this filter.
          </p>
        ) : (
          visible.map((check) => {
            const meta = CHECK_METADATA[check.id];
            const statusStyle = STATUS_BADGE[check.status];
            return (
              <article
                key={check.id}
                className="border border-[#D8D8D0] p-4 transition hover:border-[#0A0A0A] motion-reduce:transition-none"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <div className="mt-0.5">
                      <StatusIcon status={check.status} />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-[#0A0A0A]">
                        {meta?.label ?? check.id}
                      </h3>
                      <p className="mt-0.5 font-mono text-[11px] text-[#767670]">
                        {CATEGORY_LABELS[check.category]} · {check.id}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${SEVERITY_BADGE[check.severity]}`}
                    >
                      {check.severity}
                    </span>
                    <span
                      className={`px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${statusStyle.className}`}
                    >
                      {statusStyle.label}
                    </span>
                  </div>
                </div>

                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div className="border border-[#E8E8E0] bg-[#F5F5F2] p-3">
                    <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#767670]">
                      Evidence
                    </div>
                    <p className="mt-1 break-words text-sm text-[#0A0A0A]">{check.evidence}</p>
                  </div>
                  <div className="border border-[#D8D8D0] bg-white p-3">
                    <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#FF3E00]">
                      How to Fix
                    </div>
                    <p className="mt-1 break-words text-sm text-[#0A0A0A]">{check.howToFix}</p>
                  </div>
                </div>

                {suggestFixContext && (check.status === 'fail' || check.status === 'warn') && (
                  <SuggestFixPanel
                    scanId={suggestFixContext.scanId}
                    pageId={suggestFixContext.pageId}
                    checkId={check.id}
                    ownerToken={suggestFixContext.ownerToken}
                    imagesMissingAlt={suggestFixContext.imagesMissingAlt}
                  />
                )}
              </article>
            );
          })
        )}
      </div>
    </section>
  );
}
