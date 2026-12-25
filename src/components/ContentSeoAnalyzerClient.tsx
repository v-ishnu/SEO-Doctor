'use client';

import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  FileText,
  Lock,
  Sparkles,
  Trash2,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertBanner, StatusBadge, ToneIcon } from '@/components/StatusUI';
import type {
  ContentActionItemDoc,
  ContentCategoryScoreDoc,
  ContentIssueDoc,
  ContentIssueSeverity,
  ContentMetricsDoc,
  ContentStrengthDoc,
  ContentSuggestionsDoc,
  ContentType,
  SearchIntent,
} from '@/lib/models/ContentAnalysis';
import type { SemanticTone } from '@/lib/ui/statusConfig';

interface QuotaPayload {
  eligible: boolean;
  reason: string | null;
  plan: string;
  planLabel: string;
  subscriptionStatus: string;
  subscriptionEndDate: string | null;
  cycleId: string | null;
  allocated: number;
  bonus: number;
  limit: number;
  used: number;
  remaining: number;
  cycleStart: string | null;
  cycleEnd: string | null;
  resetAt: string | null;
}

interface SerializedAnalysis {
  id: string;
  executionId: string;
  planAtAnalysis: string;
  title: string | null;
  targetKeyword: string;
  secondaryKeywords: string[];
  searchIntent: SearchIntent | null;
  contentType: ContentType;
  contentText: string;
  status: string;
  overallScore: number | null;
  scoringFormulaNote: string;
  categoryScores: ContentCategoryScoreDoc[];
  metrics: ContentMetricsDoc;
  strengths: ContentStrengthDoc[];
  issues: ContentIssueDoc[];
  actionPlan: ContentActionItemDoc[];
  suggestions: ContentSuggestionsDoc;
  summary: string;
  aiEnhanced: boolean;
  aiNote: string | null;
  createdAt: string;
}

interface HistoryItem {
  id: string;
  title: string | null;
  targetKeyword: string;
  contentType: string;
  overallScore: number | null;
  wordCount: number;
  issueCount: number;
  createdAt: string;
}

const CONTENT_TYPES: Array<{ value: ContentType; label: string }> = [
  { value: 'blog_post', label: 'Blog post' },
  { value: 'article', label: 'Article' },
  { value: 'guide', label: 'Comprehensive guide' },
  { value: 'landing_page', label: 'Landing page' },
  { value: 'comparison', label: 'Comparison page' },
  { value: 'product_description', label: 'Product description' },
  { value: 'other', label: 'Other' },
];

const SEVERITY_TONE: Record<ContentIssueSeverity, SemanticTone> = {
  critical: 'error',
  high: 'error',
  medium: 'warning',
  low: 'info',
};

const SEVERITY_ORDER: ContentIssueSeverity[] = ['critical', 'high', 'medium', 'low'];

function formatUtcDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

function scoreTone(score: number | null): SemanticTone {
  if (score === null) return 'neutral';
  if (score >= 80) return 'success';
  if (score >= 55) return 'warning';
  return 'error';
}

function countLiveWords(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

function generateClientExecutionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `ca-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function ContentSeoAnalyzerClient({ maxChars = 100000 }: { maxChars?: number }) {
  const [authState, setAuthState] = useState<'loading' | 'guest' | 'ineligible' | 'ready'>('loading');
  const [gateMessage, setGateMessage] = useState<string | null>(null);
  const [quota, setQuota] = useState<QuotaPayload | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);

  // Form inputs (preserved untouched unless user edits or clicks Clear)
  const [title, setTitle] = useState('');
  const [targetKeyword, setTargetKeyword] = useState('');
  const [secondaryKeywordsInput, setSecondaryKeywordsInput] = useState('');
  const [searchIntent, setSearchIntent] = useState<'' | SearchIntent>('');
  const [contentType, setContentType] = useState<ContentType>('blog_post');
  const [contentText, setContentText] = useState('');

  // UI state
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [activeAnalysis, setActiveAnalysis] = useState<SerializedAnalysis | null>(null);
  const [viewMode, setViewMode] = useState<'editor' | 'results'>('editor');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);

  const liveWordCount = useMemo(() => countLiveWords(contentText), [contentText]);

  const loadStatus = useCallback(async () => {
    setAuthState('loading');
    try {
      const res = await fetch('/api/tools/content-seo-analyzer', { cache: 'no-store' });
      const data = (await res.json()) as {
        eligible?: boolean;
        quota?: QuotaPayload;
        history?: HistoryItem[];
        error?: string;
      };
      if (res.status === 401) {
        setAuthState('guest');
        setGateMessage(
          data.error ?? 'Sign in with an active Pro or Agency plan to use Content SEO Analyzer.'
        );
        return;
      }
      if (res.status === 403 || !data.eligible) {
        setQuota(data.quota ?? null);
        setAuthState('ineligible');
        setGateMessage(
          data.error ??
            'Content SEO Analyzer is available exclusively on active Pro and Agency plans.'
        );
        return;
      }
      setQuota(data.quota ?? null);
      setHistory(data.history ?? []);
      setAuthState('ready');
    } catch {
      setError('Unable to verify subscription status right now. Please refresh.');
      setAuthState('ready');
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  async function handleAnalyze(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setStatusNote(null);

    if (!targetKeyword.trim() || targetKeyword.trim().length < 2) {
      setError('Please enter a target keyword (at least 2 characters).');
      return;
    }
    if (!contentText.trim()) {
      setError('Please paste or type content to analyze.');
      return;
    }

    const secondaryKeywords = secondaryKeywordsInput
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0)
      .slice(0, 12);

    const executionId = generateClientExecutionId();
    setSubmitting(true);
    try {
      const res = await fetch('/api/tools/content-seo-analyzer', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Idempotency-Key': executionId,
        },
        body: JSON.stringify({
          title: title.trim() || null,
          targetKeyword: targetKeyword.trim(),
          secondaryKeywords,
          searchIntent: searchIntent || null,
          contentType,
          contentText,
          executionId,
        }),
      });
      const data = (await res.json()) as {
        analysis?: SerializedAnalysis;
        quota?: QuotaPayload;
        duplicateRetry?: boolean;
        error?: string;
      };
      if (data.quota) setQuota(data.quota);
      if (!res.ok || !data.analysis) {
        setError(data.error ?? 'Content analysis failed. Please try again.');
        return;
      }

      setActiveAnalysis(data.analysis);
      setViewMode('results');
      if (data.duplicateRetry) {
        setStatusNote('Loaded existing analysis for this retry (no extra quota charged).');
      }
      // Refresh saved history list.
      const listRes = await fetch('/api/tools/content-seo-analyzer', { cache: 'no-store' });
      if (listRes.ok) {
        const listData = (await listRes.json()) as { history?: HistoryItem[]; quota?: QuotaPayload };
        if (listData.history) setHistory(listData.history);
        if (listData.quota) setQuota(listData.quota);
      }
    } catch {
      setError('Network error while analyzing content. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleClear() {
    setTitle('');
    setTargetKeyword('');
    setSecondaryKeywordsInput('');
    setSearchIntent('');
    setContentType('blog_post');
    setContentText('');
    setError(null);
    setStatusNote(null);
  }

  async function handleOpenHistory(id: string) {
    setLoadingId(id);
    setError(null);
    try {
      const res = await fetch(`/api/tools/content-seo-analyzer/${encodeURIComponent(id)}`, {
        cache: 'no-store',
      });
      const data = (await res.json()) as {
        analysis?: SerializedAnalysis;
        quota?: QuotaPayload;
        error?: string;
      };
      if (!res.ok || !data.analysis) {
        setError(data.error ?? 'Could not load saved analysis.');
        return;
      }
      setActiveAnalysis(data.analysis);
      setTitle(data.analysis.title ?? '');
      setTargetKeyword(data.analysis.targetKeyword);
      setSecondaryKeywordsInput(data.analysis.secondaryKeywords.join(', '));
      setSearchIntent(data.analysis.searchIntent ?? '');
      setContentType(data.analysis.contentType);
      setContentText(data.analysis.contentText);
      if (data.quota) setQuota(data.quota);
      setViewMode('results');
    } catch {
      setError('Network error while loading saved analysis.');
    } finally {
      setLoadingId(null);
    }
  }

  async function handleDeleteHistory(id: string, label: string) {
    if (!window.confirm(`Delete saved analysis for "${label}"? This cannot be undone and does not restore consumed monthly quota.`)) {
      return;
    }
    setDeletingId(id);
    setError(null);
    try {
      const res = await fetch(`/api/tools/content-seo-analyzer/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? 'Could not delete saved analysis.');
        return;
      }
      setHistory((prev) => prev.filter((item) => item.id !== id));
      if (activeAnalysis?.id === id) {
        setActiveAnalysis(null);
        setViewMode('editor');
      }
      setStatusNote('Saved analysis deleted. Consumed monthly quota is preserved.');
    } catch {
      setError('Network error while deleting analysis.');
    } finally {
      setDeletingId(null);
    }
  }

  if (authState === 'loading') {
    return (
      <div className="border-2 border-[#D8D8D0] bg-white p-8 font-mono text-xs uppercase tracking-widest text-[#5A5A55]">
        Verifying subscription entitlement…
      </div>
    );
  }

  if (authState === 'guest') {
    return (
      <div className="border-2 border-[#0A0A0A] bg-white p-8">
        <div className="flex items-start gap-3">
          <Lock className="mt-0.5 h-5 w-5 shrink-0 text-[#FF3E00]" aria-hidden="true" />
          <div>
            <p className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#FF3E00]">
              Pro &amp; Agency Exclusive
            </p>
            <h2 className="mt-1 text-xl font-bold text-[#0A0A0A]">
              Sign in with a paid plan to use Content SEO Analyzer
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#5A5A55]">
              {gateMessage}
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Link
                href="/api/auth/signin?callbackUrl=/tools/content-seo-analyzer"
                className="inline-flex items-center gap-2 bg-[#0A0A0A] px-5 py-2.5 font-mono text-xs font-semibold uppercase tracking-widest text-white transition-colors hover:bg-[#FF3E00]"
              >
                Sign in with Google
              </Link>
              <Link
                href="/billing"
                className="inline-flex items-center gap-2 border border-[#D8D8D0] bg-[#F5F5F2] px-5 py-2.5 font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A] hover:border-[#0A0A0A]"
              >
                View plans &amp; pricing
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (authState === 'ineligible') {
    return (
      <div className="border-2 border-[#0A0A0A] bg-white p-8">
        <div className="flex items-start gap-3">
          <Lock className="mt-0.5 h-5 w-5 shrink-0 text-[#FF3E00]" aria-hidden="true" />
          <div>
            <p className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#FF3E00]">
              Upgrade Required // Current Plan: {quota?.planLabel ?? 'Free'}
            </p>
            <h2 className="mt-1 text-xl font-bold text-[#0A0A0A]">
              Content SEO Analyzer requires an active Pro or Agency plan
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#5A5A55]">
              {gateMessage}
            </p>
            {quota?.subscriptionEndDate && quota.subscriptionStatus === 'EXPIRED' && (
              <p className="mt-2 font-mono text-xs text-[#B82D00]">
                Previous subscription expired on {formatUtcDate(quota.subscriptionEndDate)} UTC.
              </p>
            )}
            <div className="mt-5 flex flex-wrap gap-3">
              <Link
                href="/billing"
                className="inline-flex items-center gap-2 bg-[#0A0A0A] px-5 py-2.5 font-mono text-xs font-semibold uppercase tracking-widest text-white transition-colors hover:bg-[#FF3E00]"
              >
                Upgrade or renew plan
              </Link>
              <Link
                href="/tools"
                className="inline-flex items-center gap-2 border border-[#D8D8D0] bg-[#F5F5F2] px-5 py-2.5 font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A] hover:border-[#0A0A0A]"
              >
                Browse free SEO tools
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const quotaPct =
    quota && quota.limit > 0 ? Math.min(100, Math.round((quota.used / quota.limit) * 100)) : 0;

  return (
    <div className="space-y-6">
      {/* Monthly Quota Strip */}
      {quota && (
        <section className="border border-[#D8D8D0] bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#5A5A55]">
                {quota.planLabel} Plan {'//'} Monthly Content Analyzer Quota
              </p>
              <div className="mt-1 flex flex-wrap items-baseline gap-x-4 gap-y-1 font-mono text-sm">
                <span>
                  <strong className="text-[#0A0A0A] tabular-nums">{quota.used}</strong> /{' '}
                  <span className="tabular-nums">{quota.limit}</span> used
                </span>
                <span
                  className={`font-bold tabular-nums ${
                    quota.remaining === 0 ? 'text-[#B82D00]' : 'text-[#006B31]'
                  }`}
                >
                  {quota.remaining} remaining
                </span>
                <span className="text-xs text-[#5A5A55]">
                  Allocated: {quota.allocated}
                  {quota.bonus > 0 ? ` (+${quota.bonus} bonus)` : ''}
                </span>
              </div>
            </div>
            <div className="text-right font-mono text-[11px] text-[#5A5A55]">
              <div>Resets: {formatUtcDate(quota.resetAt)} (UTC)</div>
              {quota.cycleStart && quota.cycleEnd && (
                <div>
                  Cycle: {formatUtcDate(quota.cycleStart)} – {formatUtcDate(quota.cycleEnd)}
                </div>
              )}
            </div>
          </div>
          <div className="mt-3 h-1.5 w-full overflow-hidden bg-[#E8E8E0]">
            <div
              className={`h-full transition-all ${
                quota.remaining === 0 ? 'bg-[#B82D00]' : quotaPct >= 80 ? 'bg-[#D97706]' : 'bg-[#008A40]'
              }`}
              style={{ width: `${quotaPct}%` }}
            />
          </div>
        </section>
      )}

      {error && (
        <AlertBanner tone="error" title="Analysis Error">
          {error}
        </AlertBanner>
      )}
      {statusNote && (
        <AlertBanner tone="info" title="Notice">
          {statusNote}
        </AlertBanner>
      )}

      {/* View Toggle when a report is loaded */}
      {activeAnalysis && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setViewMode('editor')}
            className={`inline-flex items-center gap-1.5 border px-3.5 py-2 font-mono text-xs font-semibold uppercase tracking-wider ${
              viewMode === 'editor'
                ? 'border-[#0A0A0A] bg-[#0A0A0A] text-white'
                : 'border-[#D8D8D0] bg-white text-[#0A0A0A] hover:border-[#0A0A0A]'
            }`}
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Original Content Editor
          </button>
          <button
            type="button"
            onClick={() => setViewMode('results')}
            className={`inline-flex items-center gap-1.5 border px-3.5 py-2 font-mono text-xs font-semibold uppercase tracking-wider ${
              viewMode === 'results'
                ? 'border-[#0A0A0A] bg-[#0A0A0A] text-white'
                : 'border-[#D8D8D0] bg-white text-[#0A0A0A] hover:border-[#0A0A0A]'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Latest Analysis ({activeAnalysis.overallScore}/100)
          </button>
        </div>
      )}

      {/* Editor View */}
      {viewMode === 'editor' && (
        <form onSubmit={handleAnalyze} className="space-y-5 border-2 border-[#0A0A0A] bg-white p-6">
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label
                htmlFor="content-target-keyword"
                className="block font-mono text-[11px] font-semibold uppercase tracking-widest text-[#0A0A0A]"
              >
                Target Keyword <span className="text-[#FF3E00]">*</span>
              </label>
              <input
                id="content-target-keyword"
                type="text"
                required
                value={targetKeyword}
                onChange={(e) => setTargetKeyword(e.target.value)}
                placeholder="e.g., technical seo audit checklist"
                className="mt-1.5 w-full border border-[#D8D8D0] bg-[#F5F5F2] px-3 py-2.5 text-sm text-[#0A0A0A] placeholder:text-[#767670] focus:border-[#0A0A0A] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="content-title"
                className="block font-mono text-[11px] font-semibold uppercase tracking-widest text-[#0A0A0A]"
              >
                Content Title <span className="font-normal text-[#767670]">(optional)</span>
              </label>
              <input
                id="content-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Complete Technical SEO Audit Checklist"
                className="mt-1.5 w-full border border-[#D8D8D0] bg-[#F5F5F2] px-3 py-2.5 text-sm text-[#0A0A0A] placeholder:text-[#767670] focus:border-[#0A0A0A] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="content-secondary-keywords"
                className="block font-mono text-[11px] font-semibold uppercase tracking-widest text-[#0A0A0A]"
              >
                Secondary Keywords{' '}
                <span className="font-normal text-[#767670]">(comma-separated, optional)</span>
              </label>
              <input
                id="content-secondary-keywords"
                type="text"
                value={secondaryKeywordsInput}
                onChange={(e) => setSecondaryKeywordsInput(e.target.value)}
                placeholder="e.g., site crawl, robots.txt, xml sitemap"
                className="mt-1.5 w-full border border-[#D8D8D0] bg-[#F5F5F2] px-3 py-2.5 text-sm text-[#0A0A0A] placeholder:text-[#767670] focus:border-[#0A0A0A] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="content-type"
                  className="block font-mono text-[11px] font-semibold uppercase tracking-widest text-[#0A0A0A]"
                >
                  Content Type
                </label>
                <select
                  id="content-type"
                  value={contentType}
                  onChange={(e) => setContentType(e.target.value as ContentType)}
                  className="mt-1.5 w-full border border-[#D8D8D0] bg-[#F5F5F2] px-3 py-2.5 text-sm text-[#0A0A0A] focus:border-[#0A0A0A] focus:bg-white focus:outline-none"
                >
                  {CONTENT_TYPES.map((ct) => (
                    <option key={ct.value} value={ct.value}>
                      {ct.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="content-intent"
                  className="block font-mono text-[11px] font-semibold uppercase tracking-widest text-[#0A0A0A]"
                >
                  Search Intent
                </label>
                <select
                  id="content-intent"
                  value={searchIntent}
                  onChange={(e) => setSearchIntent(e.target.value as '' | SearchIntent)}
                  className="mt-1.5 w-full border border-[#D8D8D0] bg-[#F5F5F2] px-3 py-2.5 text-sm text-[#0A0A0A] focus:border-[#0A0A0A] focus:bg-white focus:outline-none"
                >
                  <option value="">Not specified</option>
                  <option value="informational">Informational</option>
                  <option value="commercial">Commercial</option>
                  <option value="transactional">Transactional</option>
                  <option value="navigational">Navigational</option>
                </select>
              </div>
            </div>
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="content-body"
                className="block font-mono text-[11px] font-semibold uppercase tracking-widest text-[#0A0A0A]"
              >
                Content Draft <span className="font-normal text-[#767670]">(Plain text, Markdown #/##, or HTML headings)</span>
              </label>
              <span className="font-mono text-xs tabular-nums text-[#5A5A55]">
                <strong className="text-[#0A0A0A]">{liveWordCount.toLocaleString()}</strong> words ·{' '}
                {contentText.length.toLocaleString()} / {maxChars.toLocaleString()} chars
              </span>
            </div>
            <textarea
              id="content-body"
              rows={14}
              value={contentText}
              onChange={(e) => setContentText(e.target.value)}
              maxLength={maxChars}
              placeholder="Paste your blog post, landing page copy, or article draft here. No URL is required."
              className="mt-1.5 w-full border border-[#D8D8D0] bg-[#F5F5F2] p-3.5 font-sans text-sm leading-relaxed text-[#0A0A0A] placeholder:text-[#767670] focus:border-[#0A0A0A] focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E8E8E0] pt-4">
            <p className="text-xs text-[#5A5A55]">
              Uses 1 monthly Content SEO Analyzer credit per new analysis. Does not consume website audit quota.
            </p>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleClear}
                disabled={submitting}
                className="border border-[#D8D8D0] bg-[#F5F5F2] px-4 py-2.5 font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A] hover:border-[#0A0A0A] disabled:opacity-50"
              >
                Clear
              </button>
              <button
                type="submit"
                disabled={submitting || (quota?.remaining ?? 0) === 0}
                className="bg-[#0A0A0A] px-6 py-2.5 font-mono text-xs font-semibold uppercase tracking-widest text-white transition-colors hover:bg-[#FF3E00] disabled:opacity-50"
              >
                {submitting ? 'Analyzing…' : 'Analyze Content'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Results View */}
      {viewMode === 'results' && activeAnalysis && (
        <div className="space-y-6">
          {/* Overall Score Card */}
          <section className="border-2 border-[#0A0A0A] bg-[#0A0A0A] p-6 text-[#F5F5F2]">
            <div className="flex flex-wrap items-center justify-between gap-6">
              <div className="max-w-2xl">
                <p className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#00D664]">
                  Content SEO Report {'//'} {activeAnalysis.targetKeyword}
                </p>
                <h2 className="mt-1 text-2xl font-bold text-white">
                  {activeAnalysis.title || activeAnalysis.targetKeyword}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[#D8D8D0]">
                  {activeAnalysis.summary}
                </p>
                <p className="mt-2 font-mono text-[10px] text-[#8A8A82]">
                  {activeAnalysis.aiNote}
                </p>
              </div>
              <div className="border border-[#282828] bg-[#141414] px-6 py-4 text-center">
                <div className="font-mono text-[10px] uppercase tracking-widest text-[#8A8A82]">
                  Overall Score
                </div>
                <div
                  className={`mt-1 font-mono text-5xl font-bold tabular-nums ${
                    (activeAnalysis.overallScore ?? 0) >= 80
                      ? 'text-[#00D664]'
                      : (activeAnalysis.overallScore ?? 0) >= 55
                        ? 'text-[#FDE68A]'
                        : 'text-[#FF3E00]'
                  }`}
                >
                  {activeAnalysis.overallScore}
                </div>
                <div className="font-mono text-[10px] text-[#8A8A82]">/ 100</div>
              </div>
            </div>
            <p className="mt-4 border-t border-[#282828] pt-3 text-xs text-[#A3A39B]">
              {activeAnalysis.scoringFormulaNote}
            </p>
          </section>

          {/* Metrics Strip */}
          <section className="grid grid-cols-2 gap-px border border-[#D8D8D0] bg-[#D8D8D0] sm:grid-cols-3 lg:grid-cols-6">
            {[
              { label: 'Word Count', value: activeAnalysis.metrics.wordCount.toLocaleString() },
              {
                label: 'Primary Keyword',
                value: `${activeAnalysis.metrics.primaryKeywordCount}×`,
              },
              { label: 'Headings', value: activeAnalysis.metrics.headings.length },
              {
                label: 'Reading Ease',
                value: activeAnalysis.metrics.fleschReadingEase ?? 'N/A',
              },
              {
                label: 'Avg Sentence',
                value: `${activeAnalysis.metrics.avgSentenceWords}w`,
              },
              { label: 'List Items', value: activeAnalysis.metrics.listCount },
            ].map((m) => (
              <div key={m.label} className="bg-white p-3.5">
                <div className="font-mono text-[10px] uppercase tracking-widest text-[#767670]">
                  {m.label}
                </div>
                <div className="mt-1 font-mono text-xl font-bold tabular-nums text-[#0A0A0A]">
                  {m.value}
                </div>
              </div>
            ))}
          </section>

          {/* Category Scores */}
          <section className="border border-[#D8D8D0] bg-white p-6">
            <h3 className="font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
              Category Breakdown
            </h3>
            <div className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {activeAnalysis.categoryScores.map((cat) => {
                const tone =
                  cat.status === 'unavailable'
                    ? 'neutral'
                    : scoreTone(cat.score);
                return (
                  <div key={cat.id} className="border border-[#D8D8D0] bg-[#F5F5F2] p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h4 className="text-sm font-bold text-[#0A0A0A]">{cat.label}</h4>
                        <span className="font-mono text-[10px] uppercase tracking-wider text-[#767670]">
                          Weight {cat.weight}% · {cat.method}
                        </span>
                      </div>
                      <StatusBadge
                        tone={tone}
                        label={cat.score === null ? 'Unavailable' : `${cat.score}/100`}
                      />
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-[#5A5A55]">{cat.summary}</p>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Section 1: What Is Already Good */}
          <section className="border border-[#008A40]/30 bg-white p-6">
            <h3 className="flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-widest text-[#006B31]">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              1. What Is Already Good ({activeAnalysis.strengths.length})
            </h3>
            {activeAnalysis.strengths.length === 0 ? (
              <p className="mt-3 text-sm text-[#5A5A55]">
                No strong signals detected yet. Start with the critical items below.
              </p>
            ) : (
              <ul className="mt-3 grid gap-3 md:grid-cols-2">
                {activeAnalysis.strengths.map((s, idx) => (
                  <li key={`${s.category}-${idx}`} className="border border-[#008A40]/20 bg-[#00D664]/5 p-3">
                    <div className="text-sm font-semibold text-[#0A0A0A]">{s.title}</div>
                    <p className="mt-1 text-xs leading-relaxed text-[#5A5A55]">{s.detail}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Section 2: What Needs Improvement (grouped by severity) */}
          <section className="border border-[#D8D8D0] bg-white p-6">
            <h3 className="flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
              <AlertCircle className="h-4 w-4 text-[#FF3E00]" aria-hidden="true" />
              2. What Needs Improvement ({activeAnalysis.issues.length})
            </h3>
            {activeAnalysis.issues.length === 0 ? (
              <p className="mt-3 text-sm text-[#006B31]">
                No measurable issues found by the deterministic/heuristic checks.
              </p>
            ) : (
              <div className="mt-4 space-y-5">
                {SEVERITY_ORDER.map((sev) => {
                  const group = activeAnalysis.issues.filter((i) => i.severity === sev);
                  if (group.length === 0) return null;
                  return (
                    <div key={sev} className="space-y-2.5">
                      <div className="flex items-center gap-2">
                        <StatusBadge tone={SEVERITY_TONE[sev]} label={`${sev} (${group.length})`} />
                      </div>
                      {group.map((iss) => (
                        <article key={iss.id} className="border border-[#D8D8D0] bg-[#F5F5F2] p-4">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <h4 className="flex items-center gap-2 text-sm font-bold text-[#0A0A0A]">
                              <ToneIcon tone={SEVERITY_TONE[iss.severity]} className="h-4 w-4" />
                              {iss.title}
                            </h4>
                            <span className="font-mono text-[10px] uppercase tracking-wider text-[#767670]">
                              −{iss.pointImpact} pts · {iss.method}
                            </span>
                          </div>
                          <p className="mt-2 text-xs leading-relaxed text-[#5A5A55]">
                            <strong className="text-[#0A0A0A]">Why it matters:</strong> {iss.whyItMatters}
                          </p>
                          {iss.affectedText && (
                            <p className="mt-2 border-l-2 border-[#FF3E00] bg-white px-3 py-1.5 font-mono text-[11px] text-[#0A0A0A]">
                              {iss.affectedText}
                            </p>
                          )}
                          <p className="mt-2 text-xs leading-relaxed text-[#0A0A0A]">
                            <strong>Recommended change:</strong> {iss.recommendation}
                          </p>
                          {iss.example && (
                            <pre className="mt-2 overflow-x-auto border border-[#D8D8D0] bg-white p-2.5 font-mono text-[11px] text-[#0A0A0A]">
                              {iss.example}
                            </pre>
                          )}
                        </article>
                      ))}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Section 3: What You Should Change */}
          {activeAnalysis.actionPlan.length > 0 && (
            <section className="border border-[#D8D8D0] bg-white p-6">
              <h3 className="font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
                3. What You Should Change First (Prioritized Action Plan)
              </h3>
              <ol className="mt-4 space-y-2.5">
                {activeAnalysis.actionPlan.map((step) => (
                  <li
                    key={step.priority}
                    className="flex items-start gap-3 border border-[#D8D8D0] bg-[#F5F5F2] p-3 text-xs"
                  >
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center bg-[#0A0A0A] font-mono text-[10px] font-bold text-white">
                      {step.priority}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-[#0A0A0A]">{step.action}</p>
                      <p className="mt-0.5 text-[#5A5A55]">Addresses: {step.expectedBenefit}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {/* Content Improvement Suggestions */}
          <section className="border border-[#D8D8D0] bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
                Content Improvement Suggestions
              </h3>
              <span className="font-mono text-[10px] uppercase tracking-wider text-[#767670]">
                Original content unchanged
              </span>
            </div>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <div className="border border-[#D8D8D0] bg-[#F5F5F2] p-4">
                <h4 className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#0A0A0A]">
                  Suggested Titles
                </h4>
                <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-[#0A0A0A]">
                  {activeAnalysis.suggestions.improvedTitles.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              </div>
              <div className="border border-[#D8D8D0] bg-[#F5F5F2] p-4">
                <h4 className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#0A0A0A]">
                  Suggested Meta Descriptions &amp; Slug
                </h4>
                <p className="mt-2 font-mono text-xs text-[#FF3E00]">
                  /{activeAnalysis.suggestions.suggestedSlug}
                </p>
                <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-[#0A0A0A]">
                  {activeAnalysis.suggestions.improvedMetaDescriptions.map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
              </div>
              <div className="border border-[#D8D8D0] bg-[#F5F5F2] p-4">
                <h4 className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#0A0A0A]">
                  Headings &amp; Introduction Ideas
                </h4>
                <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-[#5A5A55]">
                  {activeAnalysis.suggestions.headingImprovements.map((h) => (
                    <li key={h}>{h}</li>
                  ))}
                  {activeAnalysis.suggestions.introImprovements.map((i) => (
                    <li key={i}>{i}</li>
                  ))}
                </ul>
              </div>
              <div className="border border-[#D8D8D0] bg-[#F5F5F2] p-4">
                <h4 className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#0A0A0A]">
                  FAQ Question Opportunities
                </h4>
                <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-[#5A5A55]">
                  {activeAnalysis.suggestions.faqOpportunities.map((q) => (
                    <li key={q}>{q}</li>
                  ))}
                </ul>
              </div>
              {(activeAnalysis.suggestions.weakSectionExpansions.length > 0 ||
                activeAnalysis.suggestions.repetitionCleanup.length > 0 ||
                activeAnalysis.suggestions.keywordPlacementSuggestions.length > 0) && (
                <div className="border border-[#D8D8D0] bg-[#F5F5F2] p-4">
                  <h4 className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#0A0A0A]">
                    Depth, Repetition &amp; Keyword Placement
                  </h4>
                  <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-[#5A5A55]">
                    {activeAnalysis.suggestions.weakSectionExpansions.map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                    {activeAnalysis.suggestions.repetitionCleanup.map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                    {activeAnalysis.suggestions.keywordPlacementSuggestions.map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="border border-[#D8D8D0] bg-[#F5F5F2] p-4">
                <h4 className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#0A0A0A]">
                  Links, Citations &amp; Images
                </h4>
                <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-[#5A5A55]">
                  {activeAnalysis.suggestions.internalLinkOpportunities.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                  {activeAnalysis.suggestions.externalCitationOpportunities.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                  {activeAnalysis.suggestions.imageAltRecommendations.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              </div>
            </div>
          </section>

          {/* Detected Headings Outline */}
          {activeAnalysis.metrics.headings.length > 0 && (
            <section className="border border-[#D8D8D0] bg-white p-6">
              <h3 className="font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
                Detected Headings Outline ({activeAnalysis.metrics.headings.length})
              </h3>
              <ul className="mt-3 space-y-1.5 font-mono text-xs">
                {activeAnalysis.metrics.headings.map((h, i) => (
                  <li
                    key={`${h.level}-${i}`}
                    style={{ paddingLeft: `${Math.max(0, h.level - 1) * 16}px` }}
                    className="text-[#0A0A0A]"
                  >
                    <span className="mr-2 inline-block border border-[#D8D8D0] bg-[#F5F5F2] px-1.5 py-0.5 text-[10px] font-bold text-[#5A5A55]">
                      H{h.level}
                    </span>
                    {h.text}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      {/* Saved History */}
      {history.length > 0 && (
        <section className="border border-[#D8D8D0] bg-white p-6">
          <h3 className="flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
            <FileText className="h-4 w-4 text-[#5A5A55]" aria-hidden="true" />
            Your Saved Content Analyses
          </h3>
          <div className="mt-3 overflow-x-auto border border-[#D8D8D0]">
            <table className="min-w-full divide-y divide-[#E8E8E0] text-left text-xs">
              <thead className="bg-[#F5F5F2] font-mono text-[10px] uppercase tracking-widest text-[#5A5A55]">
                <tr>
                  <th className="px-3 py-2">Title / Keyword</th>
                  <th className="px-3 py-2">Score</th>
                  <th className="px-3 py-2">Words</th>
                  <th className="px-3 py-2">Issues</th>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8E8E0]">
                {history.map((item) => (
                  <tr key={item.id} className="hover:bg-[#F5F5F2]/60">
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        onClick={() => void handleOpenHistory(item.id)}
                        disabled={loadingId === item.id}
                        className="font-semibold text-[#0A0A0A] underline decoration-[#D8D8D0] underline-offset-2 hover:text-[#FF3E00]"
                      >
                        {item.title || item.targetKeyword}
                      </button>
                      <div className="font-mono text-[10px] text-[#767670]">
                        {item.targetKeyword}
                      </div>
                    </td>
                    <td className="px-3 py-2 font-mono font-bold tabular-nums">
                      {item.overallScore ?? '—'}
                    </td>
                    <td className="px-3 py-2 font-mono tabular-nums text-[#5A5A55]">
                      {item.wordCount}
                    </td>
                    <td className="px-3 py-2 font-mono tabular-nums text-[#5A5A55]">
                      {item.issueCount}
                    </td>
                    <td className="px-3 py-2 font-mono text-[#5A5A55]">
                      {formatUtcDate(item.createdAt)}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        aria-label={`Delete analysis for ${item.title || item.targetKeyword}`}
                        disabled={deletingId === item.id}
                        onClick={() =>
                          void handleDeleteHistory(item.id, item.title || item.targetKeyword)
                        }
                        className="inline-flex items-center gap-1 border border-[#D8D8D0] px-2 py-1 font-mono text-[10px] uppercase text-[#B82D00] hover:border-[#B82D00] disabled:opacity-50"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
