'use client';

import { ArrowRight, Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { CoreWebVitalsCard } from '@/components/CoreWebVitalsCard';
import { AlertBanner, ResultSummaryBar, StatusBadge, ToneIcon } from '@/components/StatusUI';
import type { InteractiveToolSlug, ToolRunResponse } from '@/lib/services/toolRunner';
import { mapCheckStatus, STATUS_TOKENS } from '@/lib/ui/statusConfig';

export function ToolRunnerClient({
  toolSlug,
  toolName,
  requiresSignIn = false,
  isSignedIn = false,
  limitNote,
}: {
  toolSlug: InteractiveToolSlug;
  toolName: string;
  requiresSignIn?: boolean;
  isSignedIn?: boolean;
  limitNote: string;
}) {
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ToolRunResponse | null>(null);
  const [authKnown, setAuthKnown] = useState(!requiresSignIn || isSignedIn);
  const [clientSignedIn, setClientSignedIn] = useState(isSignedIn);

  useEffect(() => {
    if (!requiresSignIn || isSignedIn) return;
    let active = true;
    void fetch('/api/account/subscription', { cache: 'no-store' })
      .then((res) => {
        if (!active) return;
        setClientSignedIn(res.ok);
        setAuthKnown(true);
      })
      .catch(() => {
        if (active) setAuthKnown(true);
      });
    return () => {
      active = false;
    };
  }, [requiresSignIn, isSignedIn]);

  const effectiveSignedIn = isSignedIn || clientSignedIn;

  const fullAuditHref = url.trim()
    ? `/?url=${encodeURIComponent(url.trim())}#audit-form`
    : '/#audit-form';

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setResult(null);

    if (requiresSignIn && !effectiveSignedIn) {
      setError('Please sign in with Google to run Core Web Vitals checks.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/tools/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tool: toolSlug, url: url.trim() }),
      });
      const data = (await res.json()) as ToolRunResponse & { error?: string };
      if (!res.ok) {
        setError(data.error ?? 'Could not run this tool check.');
        return;
      }
      setResult(data);
    } catch {
      setError('Network error while running tool check.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="mt-8 border-2 border-[#0A0A0A] bg-white p-6" aria-label={`${toolName} runner`}>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E8E8E0] pb-4">
        <div>
          <p className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#FF3E00]">
            Live Tool Runner {'//'} Real Backend Check
          </p>
          <p className="mt-1 text-xs text-[#5A5A55]">{limitNote}</p>
        </div>
        <Link
          href={fullAuditHref}
          className="inline-flex items-center gap-1.5 border border-[#0A0A0A] bg-[#F5F5F2] px-3 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#0A0A0A] transition-colors hover:bg-[#0A0A0A] hover:text-white motion-reduce:transition-none"
        >
          Run full audit <ArrowRight className="h-3 w-3" aria-hidden="true" />
        </Link>
      </div>

      {requiresSignIn && authKnown && !effectiveSignedIn ? (
        <div className="mt-5">
          <AlertBanner tone="warning" title="Sign-in Required">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p>
                Core Web Vitals uses live CrUX and PageSpeed Insights API calls and is available to
                signed-in users only (rate-limited per account).
              </p>
              <Link
                href="/scans"
                className="shrink-0 bg-[#0A0A0A] px-4 py-2 font-mono text-[10px] font-semibold uppercase tracking-wider text-white hover:bg-[#FF3E00]"
              >
                Sign in with Google
              </Link>
            </div>
          </AlertBanner>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="mt-5 flex flex-col gap-3 sm:flex-row">
          <input
            type="url"
            required
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://example.com"
            aria-label={`URL to check with ${toolName}`}
            className="flex-1 border border-[#D8D8D0] bg-[#F5F5F2] px-4 py-3 font-mono text-sm text-[#0A0A0A] focus:border-[#0A0A0A] focus:bg-white focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 bg-[#0A0A0A] px-6 py-3 font-mono text-xs font-semibold uppercase tracking-widest text-white transition-colors hover:bg-[#FF3E00] disabled:opacity-50 motion-reduce:transition-none"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                Checking…
              </>
            ) : (
              'Run Check'
            )}
          </button>
        </form>
      )}

      {error && (
        <div className="mt-4">
          <AlertBanner tone="error" title="Check Error">
            {error}
          </AlertBanner>
        </div>
      )}

      {result && (
        <div className="mt-6 space-y-5 border-t border-[#E8E8E0] pt-5">
          <ResultSummaryBar checks={result.checks} />

          <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-[#5A5A55]">
            <span>
              Checked: <strong className="text-[#0A0A0A]">{result.finalUrl ?? result.inputUrl}</strong>
              {result.httpStatus !== null ? ` · HTTP ${result.httpStatus}` : ''}
            </span>
            <span>{result.durationMs} ms</span>
          </div>

          {result.blockedMessage && (
            <AlertBanner
              tone={result.robotsBlocked ? 'warning' : 'error'}
              title={result.robotsBlocked ? 'Blocked by robots.txt' : 'Could not fetch page'}
            >
              {result.blockedMessage}
            </AlertBanner>
          )}

          {result.limitsApplied?.maxBrokenLinkChecks !== undefined && (
            <AlertBanner tone="info" title="Link Sample Limit">
              Up to <strong>{result.limitsApplied.maxBrokenLinkChecks}</strong> links are checked
              per request. Unchecked or blocked links are reported as <code>not_checked</code> /
              could not verify.
            </AlertBanner>
          )}

          {/* Reused Check Results */}
          {result.checks.length > 0 && (
            <div className="space-y-3">
              {result.checks.map((chk) => {
                const mapped = mapCheckStatus(chk.status);
                const token = STATUS_TOKENS[mapped.tone];
                return (
                  <div
                    key={chk.id}
                    className={`border border-[#D8D8D0] ${token.leftBorderClass} bg-[#F5F5F2] p-4 text-xs`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="inline-flex items-center gap-2 font-mono font-bold uppercase text-[#0A0A0A]">
                        <ToneIcon tone={mapped.tone} className="h-4 w-4" />
                        <span>{chk.id}</span>
                      </div>
                      <div className="flex items-center gap-2 font-mono text-[10px] uppercase">
                        <StatusBadge tone={mapped.tone} label={mapped.label} />
                        <span className="border border-[#D8D8D0] bg-white px-2 py-0.5 text-[#5A5A55]">
                          {chk.severity}
                        </span>
                      </div>
                    </div>
                    <p className="mt-2 leading-relaxed text-[#0A0A0A]">{chk.evidence}</p>
                    {chk.status !== 'pass' && (
                      <p className="mt-2 border-t border-[#E8E8E0] pt-2 text-[#5A5A55]">
                        <strong className="font-mono text-[10px] uppercase tracking-wider text-[#0A0A0A]">
                          How to fix:{' '}
                        </strong>
                        {chk.howToFix}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Tool-specific plain-text previews */}
          {result.details?.titleMeta && (
            <div className="grid gap-3 border border-[#D8D8D0] bg-white p-4 text-xs sm:grid-cols-2">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-widest text-[#767670]">
                  Title ({result.details.titleMeta.titleLength} chars)
                </div>
                <p className="mt-1 font-semibold text-[#0A0A0A]">
                  {result.details.titleMeta.title ?? 'Missing'}
                </p>
              </div>
              <div>
                <div className="font-mono text-[10px] uppercase tracking-widest text-[#767670]">
                  Meta Description ({result.details.titleMeta.metaDescriptionLength} chars)
                </div>
                <p className="mt-1 text-[#0A0A0A]">
                  {result.details.titleMeta.metaDescription ?? 'Missing'}
                </p>
              </div>
            </div>
          )}

          {result.details?.headings && (
            <div className="border border-[#D8D8D0] bg-white p-4">
              <div className="mb-2 font-mono text-[10px] font-semibold uppercase tracking-widest text-[#767670]">
                Extracted Heading Outline ({result.details.headings.length})
              </div>
              {result.details.headings.length === 0 ? (
                <p className="text-xs text-[#5A5A55]">No heading tags (H1–H6) found.</p>
              ) : (
                <ul className="space-y-1 font-mono text-xs">
                  {result.details.headings.map((h, i) => (
                    <li
                      key={`${h.level}-${i}`}
                      style={{ paddingLeft: `${(h.level - 1) * 14}px` }}
                      className="text-[#0A0A0A]"
                    >
                      <span className="mr-2 font-bold text-[#FF3E00]">H{h.level}</span>
                      {h.text}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {result.details?.images && (
            <div className="border border-[#D8D8D0] bg-white p-4 text-xs">
              <div className="flex flex-wrap gap-4 font-mono text-[11px] text-[#0A0A0A]">
                <span>Total images: <strong>{result.details.images.total}</strong></span>
                <span>Missing alt: <strong>{result.details.images.missingAltCount}</strong></span>
                <span>Empty alt=&quot;&quot;: <strong>{result.details.images.emptyAltCount}</strong></span>
              </div>
              {result.details.images.samples.length > 0 && (
                <ul className="mt-3 max-h-60 space-y-1 overflow-y-auto border-t border-[#E8E8E0] pt-3 font-mono text-[11px]">
                  {result.details.images.samples.map((img, i) => (
                    <li key={`${img.src}-${i}`} className="flex justify-between gap-2">
                      <span className="truncate text-[#0A0A0A]">{img.src}</span>
                      <span className="shrink-0 uppercase text-[#B82D00]">
                        {img.reason === 'missing_alt' ? 'missing' : 'empty'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {result.details?.canonicalNoindex && (
            <dl className="grid gap-3 border border-[#D8D8D0] bg-white p-4 text-xs font-mono sm:grid-cols-3">
              <div>
                <dt className="text-[10px] uppercase text-[#767670]">Canonical URL</dt>
                <dd className="mt-1 break-all text-[#0A0A0A]">
                  {result.details.canonicalNoindex.canonical ?? 'Not present'}
                </dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase text-[#767670]">Meta Robots</dt>
                <dd className="mt-1 text-[#0A0A0A]">
                  {result.details.canonicalNoindex.metaRobots ?? 'Not present'}
                </dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase text-[#767670]">X-Robots-Tag Header</dt>
                <dd className="mt-1 text-[#0A0A0A]">
                  {result.details.canonicalNoindex.xRobotsTag ?? 'Not present'}
                </dd>
              </div>
            </dl>
          )}

          {result.details?.openGraph && (
            <div className="space-y-3 border border-[#D8D8D0] bg-white p-4">
              <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#767670]">
                Social Card Preview (Text-Safe)
              </div>
              <div className="max-w-md border border-[#D8D8D0] bg-[#F5F5F2] p-4">
                <div className="font-mono text-[10px] uppercase text-[#767670]">
                  {result.details.openGraph.siteName ?? result.details.openGraph.url ?? result.finalUrl}
                </div>
                <div className="mt-1 text-sm font-bold text-[#0A0A0A]">
                  {result.details.openGraph.title ?? result.details.openGraph.fallbackTitle ?? 'No og:title found'}
                </div>
                <p className="mt-1 text-xs text-[#5A5A55]">
                  {result.details.openGraph.description ??
                    result.details.openGraph.fallbackDescription ??
                    'No og:description found'}
                </p>
                <div className="mt-2 break-all font-mono text-[10px] text-[#767670]">
                  og:image: {result.details.openGraph.image ?? 'Missing'}
                </div>
              </div>
            </div>
          )}

          {result.details?.structuredData && (
            <div className="border border-[#D8D8D0] bg-white p-4 text-xs">
              <div className="mb-2 font-mono text-[10px] font-semibold uppercase tracking-widest text-[#767670]">
                JSON-LD Blocks Found: {result.details.structuredData.blockCount}
              </div>
              {result.details.structuredData.blocks.length === 0 ? (
                <p className="text-[#5A5A55]">No JSON-LD scripts found on this page.</p>
              ) : (
                <ul className="space-y-1.5 font-mono text-[11px]">
                  {result.details.structuredData.blocks.map((b) => (
                    <li key={b.index} className="border border-[#E8E8E0] bg-[#F5F5F2] px-3 py-2">
                      <span className={b.valid ? 'font-bold text-[#006B31]' : 'font-bold text-[#B82D00]'}>
                        Block #{b.index}: {b.valid ? 'VALID' : 'INVALID'}
                      </span>
                      {b.types.length > 0 && ` · @type: ${b.types.join(', ')}`}
                      {b.error && ` · ${b.error}`}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {result.details?.viewport && (
            <dl className="grid gap-3 border border-[#D8D8D0] bg-white p-4 text-xs font-mono sm:grid-cols-3">
              <div>
                <dt className="text-[10px] uppercase text-[#767670]">Content</dt>
                <dd className="mt-1 break-all text-[#0A0A0A]">
                  {result.details.viewport.content ?? 'Missing'}
                </dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase text-[#767670]">Inside &lt;head&gt;</dt>
                <dd className="mt-1 text-[#0A0A0A]">
                  {result.details.viewport.foundInHead ? 'Yes' : 'No'}
                </dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase text-[#767670]">In Raw HTML</dt>
                <dd className="mt-1 text-[#0A0A0A]">
                  {result.details.viewport.foundInRawHtml ? 'Yes' : 'No'}
                </dd>
              </div>
            </dl>
          )}

          {result.details?.robotsSitemap && (
            <div className="space-y-3 border border-[#D8D8D0] bg-white p-4 text-xs font-mono">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <div className="text-[10px] uppercase text-[#767670]">robots.txt</div>
                  <div className="mt-1 text-[#0A0A0A]">
                    {result.details.robotsSitemap.robotsFound ? 'Found' : 'Not found'} · HTTP{' '}
                    {result.details.robotsSitemap.robotsStatus ?? '—'} · Target allowed:{' '}
                    {result.details.robotsSitemap.allowedForTarget === false ? 'NO' : 'YES'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-[#767670]">XML Sitemap</div>
                  <div className="mt-1 text-[#0A0A0A]">
                    {result.details.robotsSitemap.sitemap.found
                      ? `Found (${result.details.robotsSitemap.sitemap.validXml ? 'valid XML' : 'invalid XML'}, ${result.details.robotsSitemap.sitemap.urlCount ?? 0} entries)`
                      : 'Not found'}
                  </div>
                </div>
              </div>
              {result.details.robotsSitemap.sitemapUrls.length > 0 && (
                <div>
                  <div className="text-[10px] uppercase text-[#767670]">Declared Sitemaps</div>
                  <ul className="mt-1 space-y-0.5 text-[#5A5A55]">
                    {result.details.robotsSitemap.sitemapUrls.map((s) => (
                      <li key={s} className="truncate">{s}</li>
                    ))}
                  </ul>
                </div>
              )}
              {result.details.robotsSitemap.robotsSnippet && (
                <pre className="max-h-48 overflow-auto border border-[#E8E8E0] bg-[#F5F5F2] p-3 text-[11px] text-[#0A0A0A]">
                  {result.details.robotsSitemap.robotsSnippet}
                </pre>
              )}
            </div>
          )}

          {result.details?.coreWebVitals && (
            <CoreWebVitalsCard vitals={result.details.coreWebVitals} />
          )}
        </div>
      )}
    </section>
  );
}
