'use client';

import { ChevronDown, ChevronUp } from 'lucide-react';
import { useState } from 'react';
import { StatusBadge, ToneIcon } from '@/components/StatusUI';
import type { CheckSeverity, SiteCheckResultDoc } from '@/lib/models/Scan';
import { mapCheckStatus, STATUS_TOKENS } from '@/lib/ui/statusConfig';

const SEVERITY_BADGE: Record<CheckSeverity, string> = {
  critical: 'border border-[#DC2626]/40 bg-[#FEE2E2]/70 text-[#991B1B]',
  high: 'border border-[#DC2626]/30 bg-[#FEE2E2]/40 text-[#991B1B]',
  medium: 'border border-[#D97706]/50 bg-[#FEF3C7]/80 text-[#92400E]',
  low: 'border border-[#D8D8D0] bg-[#F5F5F2] text-[#5A5A55]',
  info: 'border border-[#2563EB]/30 bg-[#EFF6FF] text-[#1E40AF]',
};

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
          const mapped = mapCheckStatus(check.status);
          const token = STATUS_TOKENS[mapped.tone];
          const hasItems = check.affectedItems.length > 0;

          return (
            <article
              key={check.id}
              className={`border border-[#D8D8D0] ${token.leftBorderClass} p-4 transition hover:border-[#0A0A0A] motion-reduce:transition-none`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <div className="mt-0.5">
                    <ToneIcon tone={mapped.tone} className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-[#0A0A0A]">{check.label}</h3>
                    <p className="mt-0.5 text-xs text-[#5A5A55]">{check.summary}</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {check.isPartial && <StatusBadge tone="warning" label="Partial" />}
                  <span
                    className={`px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${SEVERITY_BADGE[check.severity]}`}
                  >
                    {check.severity}
                  </span>
                  <StatusBadge tone={mapped.tone} label={mapped.label} />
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
