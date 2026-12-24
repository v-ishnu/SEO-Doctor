'use client';

import { Globe, Layers, ListFilter, Loader2, Map as MapIcon } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { saveOwnerToken } from '@/lib/client/ownerTokenStorage';
import type { UsageSummary } from '@/lib/services/usageQuota';

type FormScope = 'sitemap' | 'single' | 'list' | 'site';

export function UrlAuditForm({
  isSignedIn = false,
  usage = null,
}: {
  isSignedIn?: boolean;
  usage?: UsageSummary | null;
}) {
  const router = useRouter();
  const [url, setUrl] = useState('');
  const [urlList, setUrlList] = useState('');

  useEffect(() => {
    try {
      const param = new URLSearchParams(window.location.search).get('url')?.trim();
      if (param && /^https?:\/\//i.test(param)) {
        setUrl(param);
      }
    } catch {
      // Ignore malformed query string
    }
  }, []);
  const [scope, setScope] = useState<FormScope>(isSignedIn ? 'sitemap' : 'single');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isMultiScope = scope === 'sitemap' || scope === 'list' || scope === 'site';
  const multiBlockedForGuest = isMultiScope && !isSignedIn;
  const maxPages = usage?.limits.maxPagesPerScan ?? null;
  const siteScansLeft = usage?.remaining.siteScans ?? null;
  const multiQuotaExhausted = isSignedIn && isMultiScope && siteScansLeft !== null && siteScansLeft <= 0;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (multiBlockedForGuest) {
      setError('Please sign in with Google to run multi-page or sitemap scans.');
      return;
    }

    let payloadBody: Record<string, unknown>;

    if (scope === 'list') {
      const lines = urlList
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0);

      if (lines.length === 0) {
        setError('Enter at least one http:// or https:// URL (one per line).');
        return;
      }
      if (maxPages !== null && lines.length > maxPages) {
        setError(
          `Too many URLs (${lines.length}). Your ${usage?.planLabel ?? ''} plan allows up to ${maxPages.toLocaleString()} pages per scan.`
        );
        return;
      }
      for (const entry of lines) {
        try {
          const parsed = new URL(entry);
          if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            setError(`Only http:// and https:// URLs are supported: ${entry}`);
            return;
          }
        } catch {
          setError(`Invalid URL (include https:// or http://): ${entry}`);
          return;
        }
      }
      payloadBody = { mode: 'list', urls: lines };
    } else {
      const trimmed = url.trim();
      if (!trimmed) {
        setError('Please enter a website URL starting with http:// or https://.');
        return;
      }
      let parsed: URL;
      try {
        parsed = new URL(trimmed);
      } catch {
        setError('Enter a valid URL including https:// or http:// (for example, https://example.com).');
        return;
      }
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        setError('Only http:// and https:// URLs are supported.');
        return;
      }

      if (scope === 'sitemap') {
        payloadBody = {
          mode: 'site',
          crawlStrategy: 'sitemap',
          url: parsed.toString(),
          pageLimit: null,
        };
      } else if (scope === 'site') {
        payloadBody = {
          mode: 'site',
          crawlStrategy: 'links',
          url: parsed.toString(),
          pageLimit: null,
        };
      } else {
        payloadBody = { mode: 'single', url: parsed.toString() };
      }
    }

    setSubmitting(true);
    try {
      const response = await fetch('/api/scans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payloadBody),
      });

      const payload = (await response.json()) as {
        id?: string;
        ownerToken?: string | null;
        error?: string;
      };
      if (!response.ok || !payload.id) {
        setError(payload.error ?? 'Could not queue the audit. Please try again.');
        setSubmitting(false);
        return;
      }

      if (payload.ownerToken) {
        saveOwnerToken(payload.id, payload.ownerToken);
      }

      router.push(`/scans/${payload.id}`);
    } catch {
      setError('Network error while starting the audit. Please try again.');
      setSubmitting(false);
    }
  }

  const buttonLabel =
    scope === 'sitemap'
      ? 'Scan Sitemap'
      : scope === 'site'
        ? 'Crawl Site'
        : 'Run Audit';

  const tabClass = (active: boolean) =>
    `inline-flex items-center gap-1.5 border px-3 py-2 font-mono text-[11px] uppercase tracking-wider transition-colors motion-reduce:transition-none ${
      active
        ? 'border-[#0A0A0A] bg-[#0A0A0A] text-white'
        : 'border-[#D8D8D0] bg-white text-[#5A5A55] hover:border-[#0A0A0A] hover:text-[#0A0A0A]'
    }`;

  return (
    <form onSubmit={handleSubmit} className="w-full space-y-4" noValidate>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Scan scope">
        <button
          type="button"
          role="radio"
          aria-checked={scope === 'sitemap'}
          onClick={() => setScope('sitemap')}
          disabled={submitting}
          className={tabClass(scope === 'sitemap')}
        >
          <MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
          All Sitemap
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={scope === 'single'}
          onClick={() => setScope('single')}
          disabled={submitting}
          className={tabClass(scope === 'single')}
        >
          <Globe className="h-3.5 w-3.5" aria-hidden="true" />
          Single Page
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={scope === 'list'}
          onClick={() => setScope('list')}
          disabled={submitting}
          className={tabClass(scope === 'list')}
        >
          <ListFilter className="h-3.5 w-3.5" aria-hidden="true" />
          Chosen URLs
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={scope === 'site'}
          onClick={() => setScope('site')}
          disabled={submitting}
          className={tabClass(scope === 'site')}
        >
          <Layers className="h-3.5 w-3.5" aria-hidden="true" />
          Site Crawl
        </button>
      </div>

      {isSignedIn && usage && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border border-[#D8D8D0] bg-[#F5F5F2] px-3 py-2 font-mono text-[11px] text-[#5A5A55]">
          <span className="border border-[#FF3E00]/40 bg-[#FF3E00]/5 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#FF3E00]">
            {usage.planLabel}
          </span>
          <span className="tabular-nums">
            SCANS ({usage.siteScansWindow === 'week' ? 'WK' : 'MO'}):{' '}
            <strong className="text-[#0A0A0A]">
              {usage.remaining.siteScans}/{usage.limits.siteScans}
            </strong>
          </span>
          <span className="tabular-nums">
            AI (MO):{' '}
            <strong className="text-[#0A0A0A]">
              {usage.remaining.aiSuggestions}/{usage.limits.aiSuggestionsPerMonth}
            </strong>
          </span>
          <span className="tabular-nums">
            MAX PAGES: <strong className="text-[#0A0A0A]">{usage.limits.maxPagesPerScan.toLocaleString()}</strong>
          </span>
        </div>
      )}

      {multiBlockedForGuest && (
        <div className="border border-[#E5A50A]/60 bg-[#E5A50A]/10 p-3 text-xs leading-relaxed text-[#0A0A0A]">
          <strong className="font-mono uppercase tracking-wide">Sign in required //</strong> Guests
          can run <strong>single-page</strong> audits only.{' '}
          <Link href="/scans" className="font-semibold underline underline-offset-2 hover:text-[#FF3E00]">
            Sign in with Google
          </Link>{' '}
          to run multi-page / sitemap scans, save scan history, load Core Web Vitals, and use AI
          fix suggestions.
        </div>
      )}

      {multiQuotaExhausted && usage && (
        <div className="border border-[#FF3E00]/50 bg-[#FF3E00]/5 p-3 text-xs leading-relaxed text-[#0A0A0A]">
          <strong className="font-mono uppercase text-[#FF3E00]">
            {usage.siteScansWindow === 'week' ? 'Weekly' : 'Monthly'} limit reached //
          </strong>{' '}
          You have used all {usage.limits.siteScans} site/list scans on your {usage.planLabel}{' '}
          plan this {usage.siteScansWindow}. Resets{' '}
          {usage.siteScansWindow === 'week'
            ? `Monday, ${usage.scanResetAt.slice(0, 10)} 00:00 UTC`
            : `${usage.scanResetAt.slice(0, 10)} (UTC)`}
          .
        </div>
      )}

      {scope === 'list' ? (
        <div className="space-y-3">
          <label htmlFor="audit-url-list" className="block font-mono text-[11px] uppercase tracking-wider text-[#5A5A55]">
            One URL per line (counts toward {usage?.siteScansWindow === 'week' ? 'weekly' : 'monthly'} limit
            {maxPages !== null ? ` · max ${maxPages.toLocaleString()}` : ''})
          </label>
          <textarea
            id="audit-url-list"
            rows={5}
            placeholder={'https://example.com/\nhttps://example.com/pricing\nhttps://example.com/about'}
            value={urlList}
            onChange={(e) => setUrlList(e.target.value)}
            disabled={submitting || multiBlockedForGuest || multiQuotaExhausted}
            className="w-full border border-[#D8D8D0] bg-white px-4 py-3 font-mono text-sm text-[#0A0A0A] placeholder:text-[#767670] focus:border-[#0A0A0A] focus:outline-none disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={submitting || multiBlockedForGuest || multiQuotaExhausted}
            className="inline-flex items-center justify-center bg-[#0A0A0A] px-6 py-3.5 font-mono text-xs font-medium uppercase tracking-wide text-white transition-colors duration-150 hover:bg-[#FF3E00] disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none sm:text-sm"
          >
            {submitting ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                Queuing URLs…
              </>
            ) : (
              <>
                Scan URLs <span className="ml-3 font-mono">→</span>
              </>
            )}
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <label htmlFor="audit-url" className="sr-only">
            Website URL to audit
          </label>
          <div className="flex flex-col gap-3 sm:flex-row">
            <input
              id="audit-url"
              name="url"
              type="url"
              inputMode="url"
              autoComplete="url"
              placeholder="https://example.com"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              disabled={submitting || multiBlockedForGuest || multiQuotaExhausted}
              className="w-full flex-1 border border-[#D8D8D0] bg-white px-4 py-3.5 font-mono text-sm text-[#0A0A0A] placeholder:text-[#767670] focus:border-[#0A0A0A] focus:outline-none disabled:opacity-50 sm:text-base"
            />
            <button
              type="submit"
              disabled={submitting || multiBlockedForGuest || multiQuotaExhausted}
              className="inline-flex items-center justify-center whitespace-nowrap bg-[#0A0A0A] px-6 py-3.5 font-mono text-xs font-medium uppercase tracking-wide text-white transition-colors duration-150 hover:bg-[#FF3E00] disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none sm:text-sm"
            >
              {submitting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                  Queuing…
                </>
              ) : (
                <>
                  {buttonLabel} <span className="ml-3 font-mono">→</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="font-mono text-xs font-medium text-[#FF3E00]">
          ERR: {error}
        </p>
      )}
    </form>
  );
}
