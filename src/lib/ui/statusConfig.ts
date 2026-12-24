export type SemanticTone = 'success' | 'error' | 'warning' | 'info' | 'pending' | 'neutral';

export interface StatusStyleToken {
  tone: SemanticTone;
  badgeClass: string;
  bannerClass: string;
  leftBorderClass: string;
  iconClass: string;
  barClass: string;
  textClass: string;
}

/**
 * Single source of truth for semantic status colors across SEO Doctor.
 * Designed strictly for the existing bone-paper (#F5F5F2) and white (#FFFFFF)
 * theme with sharp borders and WCAG AA text contrast.
 */
export const STATUS_TOKENS: Record<SemanticTone, StatusStyleToken> = {
  success: {
    tone: 'success',
    badgeClass: 'border border-[#008A40]/40 bg-[#00D664]/10 text-[#005C2A]',
    bannerClass: 'border border-[#008A40]/40 border-l-4 border-l-[#008A40] bg-[#00D664]/10 text-[#005C2A]',
    leftBorderClass: 'border-l-[3px] border-l-[#008A40]',
    iconClass: 'text-[#008A40]',
    barClass: 'bg-[#008A40]',
    textClass: 'text-[#005C2A]',
  },
  error: {
    tone: 'error',
    badgeClass: 'border border-[#DC2626]/40 bg-[#FEE2E2]/70 text-[#991B1B]',
    bannerClass: 'border border-[#DC2626]/40 border-l-4 border-l-[#DC2626] bg-[#FEE2E2]/70 text-[#991B1B]',
    leftBorderClass: 'border-l-[3px] border-l-[#DC2626]',
    iconClass: 'text-[#DC2626]',
    barClass: 'bg-[#DC2626]',
    textClass: 'text-[#991B1B]',
  },
  warning: {
    tone: 'warning',
    badgeClass: 'border border-[#D97706]/50 bg-[#FEF3C7]/80 text-[#92400E]',
    bannerClass: 'border border-[#D97706]/50 border-l-4 border-l-[#D97706] bg-[#FEF3C7]/80 text-[#92400E]',
    leftBorderClass: 'border-l-[3px] border-l-[#D97706]',
    iconClass: 'text-[#B45309]',
    barClass: 'bg-[#D97706]',
    textClass: 'text-[#92400E]',
  },
  info: {
    tone: 'info',
    badgeClass: 'border border-[#2563EB]/40 bg-[#EFF6FF] text-[#1E40AF]',
    bannerClass: 'border border-[#2563EB]/40 border-l-4 border-l-[#2563EB] bg-[#EFF6FF] text-[#1E40AF]',
    leftBorderClass: 'border-l-[3px] border-l-[#2563EB]',
    iconClass: 'text-[#2563EB]',
    barClass: 'bg-[#2563EB]',
    textClass: 'text-[#1E40AF]',
  },
  pending: {
    tone: 'pending',
    badgeClass: 'border border-[#0369A1]/40 bg-[#E0F2FE]/80 text-[#075985]',
    bannerClass: 'border border-[#0369A1]/40 border-l-4 border-l-[#0369A1] bg-[#E0F2FE]/80 text-[#075985]',
    leftBorderClass: 'border-l-[3px] border-l-[#0369A1]',
    iconClass: 'text-[#0369A1]',
    barClass: 'bg-[#0369A1]',
    textClass: 'text-[#075985]',
  },
  neutral: {
    tone: 'neutral',
    badgeClass: 'border border-[#D8D8D0] bg-[#F5F5F2] text-[#5A5A55]',
    bannerClass: 'border border-[#D8D8D0] border-l-4 border-l-[#9E9E96] bg-[#F5F5F2] text-[#5A5A55]',
    leftBorderClass: 'border-l-[3px] border-l-[#B4B4AA]',
    iconClass: 'text-[#767670]',
    barClass: 'bg-[#D8D8D0]',
    textClass: 'text-[#5A5A55]',
  },
};

export function mapCheckStatus(status: string): { tone: SemanticTone; label: string } {
  switch (status.toLowerCase()) {
    case 'pass':
      return { tone: 'success', label: 'Pass' };
    case 'fail':
      return { tone: 'error', label: 'Fail' };
    case 'warn':
      return { tone: 'warning', label: 'Warning' };
    default:
      return { tone: 'neutral', label: 'Not checked' };
  }
}

export function mapSubscriptionStatus(
  status: string,
  options?: { planId?: string; remainingDays?: number; isExpired?: boolean }
): { tone: SemanticTone; label: string } {
  const upper = status.toUpperCase();
  if (options?.planId === 'free' && upper === 'ACTIVE') {
    return { tone: 'neutral', label: 'Free' };
  }
  if (options?.isExpired || upper === 'EXPIRED') {
    return { tone: 'error', label: 'Expired' };
  }
  if (upper === 'REVOKED') return { tone: 'error', label: 'Revoked' };
  if (upper === 'CANCELLED') return { tone: 'error', label: 'Cancelled' };
  if (upper === 'PENDING') return { tone: 'pending', label: 'Pending' };
  if (upper === 'ACTIVE') {
    if (
      options?.remainingDays !== undefined &&
      options.remainingDays > 0 &&
      options.remainingDays <= 7
    ) {
      return { tone: 'warning', label: 'Expiring Soon' };
    }
    return { tone: 'success', label: 'Active' };
  }
  return { tone: 'neutral', label: status };
}

export function mapPaymentStatus(status: string): { tone: SemanticTone; label: string } {
  switch (status.toLowerCase()) {
    case 'approved':
      return { tone: 'success', label: 'Approved' };
    case 'settled':
      return { tone: 'success', label: 'Settled' };
    case 'pending':
      return { tone: 'pending', label: 'Pending Verification' };
    case 'processing':
      return { tone: 'pending', label: 'Processing' };
    case 'awaiting_payment':
      return { tone: 'info', label: 'Awaiting Payment' };
    case 'needs_review':
      return { tone: 'warning', label: 'Needs Review' };
    case 'rejected':
      return { tone: 'error', label: 'Rejected' };
    case 'underpaid':
      return { tone: 'error', label: 'Underpaid' };
    case 'invalid':
      return { tone: 'error', label: 'Invalid' };
    case 'expired':
      return { tone: 'neutral', label: 'Expired' };
    default:
      return { tone: 'neutral', label: status.replace(/_/g, ' ') };
  }
}

export function mapScanStatus(status: string): { tone: SemanticTone; label: string } {
  switch (status.toLowerCase()) {
    case 'completed':
      return { tone: 'success', label: 'Completed' };
    case 'running':
      return { tone: 'pending', label: 'Running' };
    case 'queued':
      return { tone: 'pending', label: 'Queued' };
    case 'failed':
      return { tone: 'error', label: 'Failed' };
    case 'cancelled':
      return { tone: 'neutral', label: 'Cancelled' };
    default:
      return { tone: 'neutral', label: status };
  }
}

export function mapCycleStatus(status: string): { tone: SemanticTone; label: string } {
  switch (status.toUpperCase()) {
    case 'ACTIVE':
      return { tone: 'success', label: 'Active' };
    case 'UPCOMING':
      return { tone: 'pending', label: 'Upcoming' };
    case 'COMPLETED':
      return { tone: 'neutral', label: 'Completed' };
    case 'SUPERSEDED':
      return { tone: 'warning', label: 'Superseded' };
    default:
      return { tone: 'neutral', label: status };
  }
}

export function getQuotaTone(used: number, limit: number): SemanticTone {
  if (limit <= 0) return 'neutral';
  const pct = (used / limit) * 100;
  if (pct >= 100) return 'error';
  if (pct >= 75) return 'warning';
  return 'success';
}

export function summarizeChecks(
  checks: Array<{ status: string }>
): {
  overallTone: SemanticTone;
  overallLabel: string;
  pass: number;
  warn: number;
  fail: number;
  notChecked: number;
} {
  let pass = 0;
  let warn = 0;
  let fail = 0;
  let notChecked = 0;
  for (const c of checks) {
    if (c.status === 'pass') pass += 1;
    else if (c.status === 'warn') warn += 1;
    else if (c.status === 'fail') fail += 1;
    else notChecked += 1;
  }

  if (fail > 0) {
    return { overallTone: 'error', overallLabel: 'FAIL', pass, warn, fail, notChecked };
  }
  if (warn > 0) {
    return { overallTone: 'warning', overallLabel: 'WARNING', pass, warn, fail, notChecked };
  }
  if (pass > 0 && notChecked === 0) {
    return { overallTone: 'success', overallLabel: 'PASS', pass, warn, fail, notChecked };
  }
  if (pass > 0 && notChecked > 0) {
    return { overallTone: 'warning', overallLabel: 'PARTIAL', pass, warn, fail, notChecked };
  }
  return { overallTone: 'neutral', overallLabel: 'NOT CHECKED', pass, warn, fail, notChecked };
}
