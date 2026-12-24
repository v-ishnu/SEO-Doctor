import type { CheerioAPI } from 'cheerio';
import type { RobotsInfo } from '@/lib/fetcher/robots';
import type { SitemapInfo } from '@/lib/fetcher/sitemap';
import type {
  CheckCategory,
  CheckResultDoc,
  CheckSeverity,
  CheckStatus,
} from '@/lib/models/Scan';
import type { RedirectHop } from '@/lib/security/safeFetch';

export type { CheckCategory, CheckSeverity, CheckStatus };
export type CheckResult = CheckResultDoc;

export type LinkOutcomeKind = 'ok' | 'broken' | 'could_not_verify' | 'unchecked';

export interface LinkCheckOutcome {
  url: string;
  status: number | null;
  ok: boolean;
  outcome?: LinkOutcomeKind;
  error?: string;
}

export interface CheckContext {
  initialUrl: string;
  finalUrl: string | null;
  httpStatus: number | null;
  headers: Record<string, string>;
  redirectChain: RedirectHop[];
  html: string | null;
  $: CheerioAPI | null;
  robots: RobotsInfo | null;
  sitemap: SitemapInfo | null;
  maxBrokenLinkChecks?: number;
  linkChecker?: (url: string) => Promise<LinkCheckOutcome>;
  onCheckTiming?: (checkId: string, durationMs: number) => void;
}

export type CheckModule = (context: CheckContext) => CheckResult | Promise<CheckResult>;
