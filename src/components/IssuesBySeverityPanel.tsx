'use client';

import { ChevronDown, ChevronUp, Info, Sparkles, Wrench } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { SuggestFixPanel } from '@/components/SuggestFixPanel';
import { getStaticFixGuide, type FixStack } from '@/lib/checks/fixGuides';
import type { CheckSeverity } from '@/lib/models/Scan';

interface AffectedPageRow {
  pageId: string | null;
  url: string;
  status: string;
  evidence: string;
  imagesMissingAlt?: string[];
}

interface IssueGroup {
  checkId: string;
  label: string;
  source: 'page' | 'site';
  severity: CheckSeverity;
  failCount: number;
  warnCount: number;
  affectedCount: number;
  affectedPages: AffectedPageRow[];
}

const SEVERITY_STYLES: Record<CheckSeverity, string> = {
  critical: 'border border-[#FF3E00]/40 bg-[#FF3E00]/10 text-[#B82D00]',
  high: 'border border-[#FF3E00]/30 bg-[#FF3E00]/5 text-[#C92A00]',
  medium: 'border border-[#E5A50A]/60 bg-[#E5A50A]/15 text-[#7C4A03]',
  low: 'border border-[#D8D8D0] bg-[#F5F5F2] text-[#5A5A55]',
  info: 'border border-[#D8D8D0] bg-white text-[#5A5A55]',
};

const STACK_LABELS: Array<{ id: FixStack; label: string }> = [
  { id: 'wordpress', label: 'WordPress' },
  { id: 'nextjs', label: 'Next.js' },
  { id: 'html', label: 'Plain HTML' },
];

const SHARED_TEMPLATE_THRESHOLD = 3;

export function IssuesBySeverityPanel({
  scanId,
  isOwner = false,
  ownerToken = null,
  shareToken = null,
}: {
  scanId: string;
  isOwner?: boolean;
  ownerToken?: string | null;
  shareToken?: string | null;
}) {
  const [groups, setGroups] = useState<IssueGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedPages, setExpandedPages] = useState<Record<string, boolean>>({});
  const [expandedFix, setExpandedFix] = useState<Record<string, boolean>>({});
  const [selectedStack, setSelectedStack] = useState<Record<string, FixStack>>({});
  const [openSuggestRow, setOpenSuggestRow] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const qs = shareToken ? `?share=${encodeURIComponent(shareToken)}` : '';
        const res = await fetch(`/api/scans/${encodeURIComponent(scanId)}/issues${qs}`, {
          cache: 'no-store',
        });
        const data = (await res.json()) as { groups?: IssueGroup[]; error?: string };
        if (!active) return;
        if (!res.ok) {
          setError(data.error ?? 'Could not load grouped issues.');
        } else {
          setGroups(data.groups ?? []);
        }
      } catch {
        if (active) setError('Network error while loading grouped issues.');
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [scanId, shareToken]);

  const togglePages = (key: string) =>
    setExpandedPages((prev) => ({ ...prev, [key]: !prev[key] }));
  const toggleFix = (key: string) =>
    setExpandedFix((prev) => ({ ...prev, [key]: prev[key] === undefined ? false : !prev[key] }));
  const toggleSuggestRow = (rowKey: string) =>
    setOpenSuggestRow((prev) => ({ ...prev, [rowKey]: !prev[rowKey] }));

  return (
    <section className="border border-[#D8D8D0] bg-white p-6">
      <div className="border-b border-[#E8E8E0] pb-3">
        <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
          Issues Grouped by Severity
        </h2>
        <p className="mt-1.5 text-xs text-[#5A5A55]">
          Aggregated across checked pages and site-wide checks. Each issue includes static,
          no-AI-cost fix steps for WordPress, Next.js, and plain HTML.
        </p>
      </div>

      {loading ? (
        <p className="mt-4 font-mono text-xs uppercase tracking-wider text-[#5A5A55]">
          Loading grouped issues…
        </p>
      ) : error ? (
        <p className="mt-4 text-sm text-[#B82D00]">{error}</p>
      ) : groups.length === 0 ? (
        <p className="mt-4 border border-dashed border-[#D8D8D0] p-4 text-center text-sm text-[#5A5A55]">
          No failing or warning issues recorded across the checked pages.
        </p>
      ) : (
        <div className="mt-5 space-y-3">
          {groups.map((group) => {
            const key = `${group.source}:${group.checkId}`;
            const isPagesOpen = Boolean(expandedPages[key]);
            // Open static "How to fix" by default so users immediately see actionable steps.
            const isFixOpen = expandedFix[key] ?? true;
            const activeStack: FixStack = selectedStack[key] ?? 'wordpress';
            const guide = getStaticFixGuide(group.checkId);
            const looksSharedTemplate = group.affectedCount >= SHARED_TEMPLATE_THRESHOLD;

            return (
              <div key={key} className="border border-[#D8D8D0] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${SEVERITY_STYLES[group.severity]}`}
                    >
                      {group.severity}
                    </span>
                    <span className="text-sm font-semibold text-[#0A0A0A]">{group.label}</span>
                    <span className="border border-[#D8D8D0] bg-[#F5F5F2] px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[#5A5A55]">
                      {group.source === 'site' ? 'Site-wide' : 'Page check'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {group.failCount > 0 && (
                      <span className="font-mono font-semibold tabular-nums text-[#C92A00]">
                        {group.failCount} fail
                      </span>
                    )}
                    {group.warnCount > 0 && (
                      <span className="font-mono font-semibold tabular-nums text-[#92400E]">
                        {group.warnCount} warn
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => toggleFix(key)}
                      className="inline-flex items-center gap-1 border border-[#D8D8D0] bg-[#F5F5F2] px-2.5 py-1 font-mono text-[11px] font-medium uppercase tracking-wider text-[#0A0A0A] transition hover:border-[#0A0A0A] hover:bg-[#0A0A0A] hover:text-white motion-reduce:transition-none"
                    >
                      <Wrench className="h-3 w-3" aria-hidden="true" />
                      {isFixOpen ? 'Hide fix' : 'How to fix'}
                    </button>
                    <button
                      type="button"
                      onClick={() => togglePages(key)}
                      className="inline-flex items-center gap-1 border border-[#0A0A0A] bg-white px-2.5 py-1 font-mono text-[11px] font-medium uppercase tracking-wider text-[#0A0A0A] transition hover:bg-[#0A0A0A] hover:text-white motion-reduce:transition-none"
                    >
                      {isPagesOpen ? (
                        <>
                          Hide pages <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                        </>
                      ) : (
                        <>
                          Pages ({group.affectedCount}){' '}
                          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {isFixOpen && (
                  <div className="mt-3 border border-[#E8E8E0] bg-[#F5F5F2] p-3.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#0A0A0A]">
                        How to fix (standard guide — no AI call)
                      </span>
                      <div
                        className="inline-flex border border-[#D8D8D0] bg-white"
                        role="tablist"
                        aria-label={`Fix steps stack for ${group.label}`}
                      >
                        {STACK_LABELS.map((tab) => (
                          <button
                            key={tab.id}
                            type="button"
                            role="tab"
                            aria-selected={activeStack === tab.id}
                            onClick={() =>
                              setSelectedStack((prev) => ({ ...prev, [key]: tab.id }))
                            }
                            className={`px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider transition motion-reduce:transition-none ${
                              activeStack === tab.id
                                ? 'bg-[#0A0A0A] text-white'
                                : 'text-[#5A5A55] hover:text-[#0A0A0A]'
                            }`}
                          >
                            {tab.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <p className="mt-2.5 text-[#5A5A55]">
                      <strong className="text-[#0A0A0A]">Likely cause:</strong> {guide.likelyCause}
                    </p>

                    {looksSharedTemplate && (
                      <p className="mt-2 flex items-start gap-1.5 border border-[#D8D8D0] bg-white px-2.5 py-2 text-[11px] text-[#0A0A0A]">
                        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#FF3E00]" aria-hidden="true" />
                        <span>
                          <strong>{group.affectedCount} pages share this issue.</strong> Check your
                          shared template, theme header/footer, global layout, or SEO plugin
                          defaults first—one change there can often resolve all of them together.
                        </span>
                      </p>
                    )}

                    <ol className="mt-2.5 list-decimal space-y-1 pl-4 text-[#0A0A0A]">
                      {guide.steps[activeStack].map((step, idx) => (
                        <li key={idx}>{step}</li>
                      ))}
                    </ol>
                  </div>
                )}

                {isPagesOpen && (
                  <ul className="mt-3 space-y-2 border-t border-[#E8E8E0] pt-3">
                    {group.affectedPages.map((p, idx) => {
                      const rowKey = `${key}:${p.pageId ?? p.url}:${idx}`;
                      const canSuggest =
                        (isOwner || Boolean(ownerToken)) &&
                        group.source === 'page' &&
                        Boolean(p.pageId);
                      const suggestOpen = Boolean(openSuggestRow[rowKey]);
                      const pageHref = `/scans/${encodeURIComponent(scanId)}/pages/${encodeURIComponent(p.pageId ?? '')}${shareToken ? `?share=${encodeURIComponent(shareToken)}` : ''}`;

                      return (
                        <li
                          key={rowKey}
                          className="border border-[#D8D8D0] bg-[#F5F5F2] px-3 py-2.5 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            {p.pageId ? (
                              <Link
                                href={pageHref}
                                className="break-all font-mono font-medium text-[#0A0A0A] underline decoration-[#D8D8D0] underline-offset-2 hover:text-[#FF3E00] hover:decoration-[#FF3E00]"
                              >
                                {p.url}
                              </Link>
                            ) : (
                              <span className="break-all font-mono font-medium text-[#0A0A0A]">
                                {p.url}
                              </span>
                            )}
                            <div className="flex items-center gap-2">
                              <span className="border border-[#D8D8D0] bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#5A5A55]">
                                {p.status}
                              </span>
                              {canSuggest && (
                                <button
                                  type="button"
                                  onClick={() => toggleSuggestRow(rowKey)}
                                  className="inline-flex items-center gap-1 bg-[#0A0A0A] px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-white transition hover:bg-[#FF3E00] motion-reduce:transition-none"
                                >
                                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                                  {suggestOpen ? 'Hide AI' : 'Suggest fix'}
                                </button>
                              )}
                            </div>
                          </div>
                          <p className="mt-1 break-words text-[#5A5A55]">
                            <span className="font-semibold text-[#0A0A0A]">Evidence:</span>{' '}
                            {p.evidence}
                          </p>
                          {canSuggest && suggestOpen && p.pageId && (
                            <SuggestFixPanel
                              scanId={scanId}
                              pageId={p.pageId}
                              checkId={group.checkId}
                              ownerToken={ownerToken}
                              imagesMissingAlt={p.imagesMissingAlt ?? []}
                            />
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
