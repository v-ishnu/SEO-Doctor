'use client';

import { AlertTriangle, Check, Copy, Loader2, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { OWNER_TOKEN_HEADER } from '@/lib/client/ownerTokenStorage';

type TargetStack = 'wordpress' | 'nextjs' | 'html';

interface SuggestionResult {
  cached: boolean;
  provider: string;
  model: string;
  suggestion: string;
  suggestedText: string | null;
  exampleCode: string | null;
  steps: string[];
  warnings: string[];
  removedFields: string[];
  usage: {
    promptTokens: number;
    candidateTokens: number;
    thoughtsTokens: number;
    totalTokens: number;
  };
  imageUrl: string | null;
}

export function SuggestFixPanel({
  scanId,
  pageId,
  checkId,
  ownerToken = null,
  imagesMissingAlt = [],
}: {
  scanId: string;
  pageId: string | null;
  checkId: string;
  ownerToken?: string | null;
  imagesMissingAlt?: string[];
}) {
  const [stack, setStack] = useState<TargetStack>('nextjs');
  const [selectedImage, setSelectedImage] = useState<string>(imagesMissingAlt[0] ?? '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SuggestionResult | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const isImageAlt = checkId === 'image-alt';
  const endpoint = pageId
    ? `/api/scans/${encodeURIComponent(scanId)}/pages/${encodeURIComponent(pageId)}/suggest-fix`
    : `/api/scans/${encodeURIComponent(scanId)}/suggest-fix`;

  async function handleRequest() {
    setError(null);
    setLoading(true);
    try {
      const payload: Record<string, string> = { checkId, stack };
      if (isImageAlt && selectedImage) {
        payload.imageUrl = selectedImage;
      }

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (ownerToken) {
        headers[OWNER_TOKEN_HEADER] = ownerToken;
      }

      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });

      const data = (await res.json()) as SuggestionResult & { error?: string };
      if (!res.ok) {
        setError(data.error ?? 'Could not generate a fix suggestion.');
      } else {
        setResult(data);
      }
    } catch {
      setError('Network error while requesting fix suggestion.');
    } finally {
      setLoading(false);
    }
  }

  async function copyText(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      // Ignore clipboard permission errors.
    }
  }

  return (
    <div className="mt-3 border border-[#D8D8D0] bg-[#F5F5F2] p-3">
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={stack}
          onChange={(e) => setStack(e.target.value as TargetStack)}
          disabled={loading}
          aria-label="Target stack for fix suggestion"
          className="border border-[#D8D8D0] bg-white px-2.5 py-1.5 font-mono text-xs font-medium text-[#0A0A0A] focus:border-[#0A0A0A] focus:outline-none"
        >
          <option value="nextjs">Next.js</option>
          <option value="wordpress">WordPress</option>
          <option value="html">Plain HTML</option>
        </select>

        {isImageAlt && imagesMissingAlt.length > 0 && (
          <select
            value={selectedImage}
            onChange={(e) => setSelectedImage(e.target.value)}
            disabled={loading}
            aria-label="Image missing alt text"
            className="max-w-[260px] truncate border border-[#D8D8D0] bg-white px-2.5 py-1.5 font-mono text-xs text-[#0A0A0A] focus:border-[#0A0A0A] focus:outline-none"
          >
            {imagesMissingAlt.map((imgUrl) => (
              <option key={imgUrl} value={imgUrl}>
                {imgUrl}
              </option>
            ))}
          </select>
        )}

        <button
          type="button"
          onClick={() => void handleRequest()}
          disabled={loading || (isImageAlt && imagesMissingAlt.length === 0)}
          className="inline-flex items-center gap-1.5 bg-[#0A0A0A] px-3 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-white transition hover:bg-[#FF3E00] disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none"
        >
          {loading ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              Generating…
            </>
          ) : (
            <>
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              Suggest fix
            </>
          )}
        </button>

        {isImageAlt && imagesMissingAlt.length === 0 && (
          <span className="font-mono text-[11px] text-[#7C4A03]">
            No fetchable image URL captured; rescan page first.
          </span>
        )}
      </div>

      {error && (
        <p role="alert" className="mt-2 border border-[#FF3E00]/40 bg-[#FF3E00]/10 px-3 py-2 text-xs font-medium text-[#B82D00]">
          {error}
        </p>
      )}

      {result && (
        <div className="mt-3 space-y-3 border border-[#D8D8D0] bg-white p-3.5 text-xs text-[#0A0A0A]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="border border-[#0A0A0A] bg-[#0A0A0A] px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-white">
                {result.provider} · {result.model}
              </span>
              {result.cached && (
                <span className="border border-[#008A40]/30 bg-[#00D664]/10 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#006B31]">
                  Cached
                </span>
              )}
            </div>
            {result.usage.totalTokens > 0 && (
              <span className="font-mono text-[10px] tabular-nums text-[#767670]">
                Tokens: {result.usage.totalTokens} (in {result.usage.promptTokens} / out{' '}
                {result.usage.candidateTokens} / think {result.usage.thoughtsTokens})
              </span>
            )}
          </div>

          <p className="text-sm text-[#0A0A0A]">{result.suggestion}</p>

          {result.suggestedText && (
            <div className="border border-[#D8D8D0] bg-[#F5F5F2] p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#767670]">
                  Suggested text
                </span>
                <button
                  type="button"
                  onClick={() => void copyText('text', result.suggestedText ?? '')}
                  className="inline-flex items-center gap-1 border border-[#D8D8D0] bg-white px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-[#0A0A0A] hover:border-[#0A0A0A]"
                >
                  {copiedKey === 'text' ? (
                    <>
                      <Check className="h-3 w-3" aria-hidden="true" /> Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" aria-hidden="true" /> Copy
                    </>
                  )}
                </button>
              </div>
              <p className="mt-1.5 whitespace-pre-wrap break-words font-medium text-[#0A0A0A]">
                {result.suggestedText}
              </p>
            </div>
          )}

          {result.exampleCode && (
            <div className="border border-[#282828] bg-[#0A0A0A] p-3 text-[#F5F5F2]">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#8A8A82]">
                  Example snippet
                </span>
                <button
                  type="button"
                  onClick={() => void copyText('code', result.exampleCode ?? '')}
                  className="inline-flex items-center gap-1 border border-[#282828] px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-[#F5F5F2] hover:border-[#FF3E00] hover:text-[#FF3E00]"
                >
                  {copiedKey === 'code' ? (
                    <>
                      <Check className="h-3 w-3" aria-hidden="true" /> Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" aria-hidden="true" /> Copy
                    </>
                  )}
                </button>
              </div>
              <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed">
                <code>{result.exampleCode}</code>
              </pre>
            </div>
          )}

          {result.steps.length > 0 && (
            <div>
              <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#767670]">
                Steps
              </div>
              <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-[#0A0A0A]">
                {result.steps.map((step, idx) => (
                  <li key={idx}>{step}</li>
                ))}
              </ol>
            </div>
          )}

          {result.warnings.length > 0 && (
            <div className="border border-[#E5A50A]/60 bg-[#E5A50A]/10 p-2.5 text-[11px] text-[#7C4A03]">
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Verify before publishing
              </div>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {result.warnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
