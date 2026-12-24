'use client';

import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Info,
  MinusCircle,
  XCircle,
} from 'lucide-react';
import type { ReactNode } from 'react';
import {
  STATUS_TOKENS,
  summarizeChecks,
  type SemanticTone,
} from '@/lib/ui/statusConfig';

export function ToneIcon({
  tone,
  className = 'h-3.5 w-3.5',
}: {
  tone: SemanticTone;
  className?: string;
}) {
  const token = STATUS_TOKENS[tone];
  const merged = `shrink-0 ${token.iconClass} ${className}`;
  switch (tone) {
    case 'success':
      return <CheckCircle2 className={merged} aria-hidden="true" />;
    case 'error':
      return <XCircle className={merged} aria-hidden="true" />;
    case 'warning':
      return <AlertTriangle className={merged} aria-hidden="true" />;
    case 'info':
      return <Info className={merged} aria-hidden="true" />;
    case 'pending':
      return <Clock className={merged} aria-hidden="true" />;
    case 'neutral':
      return <MinusCircle className={merged} aria-hidden="true" />;
  }
}

export function StatusBadge({
  tone,
  label,
  className = '',
}: {
  tone: SemanticTone;
  label: string;
  className?: string;
}) {
  const token = STATUS_TOKENS[tone];
  return (
    <span
      role="status"
      aria-label={`Status: ${label}`}
      className={`inline-flex items-center gap-1 whitespace-nowrap px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${token.badgeClass} ${className}`}
    >
      <ToneIcon tone={tone} className="h-3 w-3" />
      <span>{label}</span>
    </span>
  );
}

export function AlertBanner({
  tone,
  title,
  children,
  role,
  className = '',
}: {
  tone: SemanticTone;
  title?: string;
  children: ReactNode;
  role?: 'alert' | 'status';
  className?: string;
}) {
  const token = STATUS_TOKENS[tone];
  const resolvedRole = role ?? (tone === 'error' ? 'alert' : 'status');
  return (
    <div
      role={resolvedRole}
      className={`flex items-start gap-2.5 p-3.5 text-xs leading-relaxed ${token.bannerClass} ${className}`}
    >
      <ToneIcon tone={tone} className="mt-0.5 h-4 w-4" />
      <div className="min-w-0 flex-1">
        {title && (
          <strong className="mb-0.5 block font-mono text-[10px] font-bold uppercase tracking-widest">
            {title}
          </strong>
        )}
        <div>{children}</div>
      </div>
    </div>
  );
}

/**
 * Instant-glance summary bar placed at the top of every individual SEO tool result.
 * Displays overall verdict (PASS / FAIL / WARNING / PARTIAL / NOT CHECKED) and counts.
 */
export function ResultSummaryBar({
  checks,
}: {
  checks: Array<{ status: string }>;
}) {
  if (checks.length === 0) return null;
  const s = summarizeChecks(checks);
  const token = STATUS_TOKENS[s.overallTone];

  return (
    <div
      role="status"
      aria-label={`Overall result: ${s.overallLabel}. ${s.pass} passed, ${s.fail} failed, ${s.warn} warnings, ${s.notChecked} not checked.`}
      className={`flex flex-wrap items-center justify-between gap-3 p-3.5 ${token.bannerClass}`}
    >
      <div className="inline-flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-widest">
        <ToneIcon tone={s.overallTone} className="h-4 w-4" />
        <span>Result: {s.overallLabel}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] font-semibold uppercase tracking-wider">
        <StatusBadge tone="success" label={`${s.pass} Passed`} />
        <StatusBadge tone="error" label={`${s.fail} Failed`} />
        <StatusBadge tone="warning" label={`${s.warn} Warnings`} />
        <StatusBadge tone="neutral" label={`${s.notChecked} Not checked`} />
      </div>
    </div>
  );
}
