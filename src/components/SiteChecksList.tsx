'use client';

import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import type { CheckSeverity, CheckStatus, SiteCheckResultDoc } from '@/lib/models/Scan';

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

export function SiteChecksList({ siteChecks }: { siteChecks: SiteCheckResultDoc[] }) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const toggle = (id: string) => {
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <section className="border border-[#D8D8D0] bg-white p-6">
      <div className="border-b border-[#E8E8E0] pb-3">
        <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
          Site-Wide Findings (Grouped by Check)
        </h2>
        <p className="mt-1.5 text-xs text-[#5A5A55]">
          Duplicate titles/descriptions exclude <code className="font-mono">noindex</code> and
          canonicalized-elsewhere pages. These findings are separate from the start-page score.
        </p>
      </div>

      <div className="mt-5 space-y-3">
        {siteChecks.map((check) => {
          const isOpen = Boolean(expanded[check.id]);
          const statusStyle = STATUS_BADGE[check.status];
          const hasItems = check.affectedItems.length > 0;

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
                    <h3 className="text-sm font-semibold text-[#0A0A0A]">{check.label}</h3>
                    <p className="mt-0.5 text-xs text-[#5A5A55]">{check.summary}</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {check.isPartial && (
                    <span className="border border-[#E5A50A]/60 bg-[#E5A50A]/15 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#7C4A03]">
                      Partial
                    </span>
                  )}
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

              {hasItems && (
                <div className="mt-3">
                  <button
                    type="button"
                    onClick={() => toggle(check.id)}
                    aria-expanded={isOpen}
                    className="inline-flex items-center gap-1.5 border border-[#D8D8D0] bg-[#F5F5F2] px-3 py-1.5 font-mono text-[11px] font-medium uppercase tracking-wider text-[#0A0A0A] transition hover:border-[#0A0A0A] hover:bg-[#0A0A0A] hover:text-white motion-reduce:transition-none"
                  >
                    {isOpen ? (
                      <>
                        <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                        Hide affected URLs ({check.affectedItems.length})
                      </>
                    ) : (
                      <>
                        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                        Show affected URLs ({check.affectedItems.length})
                      </>
                    )}
                  </button>

                  {isOpen && (
                    <ul className="mt-3 space-y-2">
                      {check.affectedItems.map((item, idx) => (
                        <li
                          key={`${check.id}-${idx}-${item.url}`}
                          className="border border-[#D8D8D0] bg-[#F5F5F2] p-3 text-xs"
                        >
                          <div className="break-all font-mono font-medium text-[#0A0A0A]">
                            {item.url}
                          </div>
                          <div className="mt-1 text-[#5A5A55]">{item.detail}</div>
                          {item.relatedUrls.length > 0 && (
                            <div className="mt-2">
                              <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#767670]">
                                {check.id === 'broken-internal-links'
                                  ? 'Linked from:'
                                  : check.id === 'sitemap-url-health'
                                    ? 'Final URL:'
                                    : 'Pages in group:'}
                              </div>
                              <ul className="mt-1 space-y-0.5 pl-3">
                                {item.relatedUrls.map((rel) => (
                                  <li
                                    key={rel}
                                    className="list-disc break-all font-mono text-[11px] text-[#5A5A55]"
                                  >
                                    {rel}
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
