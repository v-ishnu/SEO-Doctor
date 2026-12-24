import type { CrawlPageDocument, CrawlPageStatus, PageIssueCountsDoc } from '@/lib/models/CrawlPage';
import type {
  CategoryScoreDoc,
  CheckResultDoc,
  CoreWebVitalsDoc,
  CrawlProgressDoc,
  CrawlStrategy,
  CrawlSummaryDoc,
  RedirectHopDoc,
  ScanDocument,
  ScanMode,
  ScanStatus,
  SiteCheckResultDoc,
  SiteHealthBreakdownDoc,
} from '@/lib/models/Scan';

export interface SerializedFieldVitals {
  source: 'crux';
  status: 'available' | 'no_data' | 'unavailable';
  lcpMs: number | null;
  inpMs: number | null;
  cls: number | null;
  formFactor: 'PHONE' | 'DESKTOP' | 'ALL_FORM_FACTORS' | null;
  originFallback: boolean;
  note: string | null;
  fetchedAt: string;
}

export interface SerializedLabVitals {
  source: 'pagespeed';
  status: 'available' | 'unavailable';
  lcpMs: number | null;
  cls: number | null;
  tbtMs: number | null;
  performanceScore: number | null;
  strategy: 'mobile' | 'desktop';
  note: string | null;
  fetchedAt: string;
}

export interface SerializedCoreWebVitals {
  field: SerializedFieldVitals;
  lab: SerializedLabVitals;
}

export interface SerializedCrawlProgress {
  currentStep: string | null;
  currentUrl: string | null;
  pagesDiscovered: number;
  pagesCrawled: number;
  pagesFailed: number;
  pagesQueued: number;
  pagesProcessing?: number;
  discoveryComplete?: boolean;
  progressPercent?: number | null;
  sitemapUrlsFound: number;
  sitemapUrlsChecked: number;
  sitemapFilesFetched?: number;
  sitemapFound?: boolean;
  sitemapErrors?: string[];
  etaSeconds: number | null;
  urlTrapsStopped: number;
  urlTrapSamples: string[];
  limitsHit: CrawlProgressDoc['limitsHit'];
  startedAt: string | null;
  completedAt: string | null;
}

export interface SerializedScan {
  id: string;
  inputUrl: string;
  normalizedUrl: string;
  finalUrl: string | null;
  mode: ScanMode;
  crawlStrategy: CrawlStrategy;
  pageLimit: number | null;
  planAtScan: 'free' | 'pro' | 'agency' | 'guest' | null;
  isOwner?: boolean;
  isLegacyScan: boolean;
  shareEnabled: boolean;
  status: ScanStatus;
  phase: 1 | 2;
  error: string | null;
  renderMode: 'static' | 'playwright' | null;
  httpStatus: number | null;
  redirectChain: RedirectHopDoc[];
  overallScore: number | null;
  siteHealthScore: number | null;
  siteHealthBreakdown: SiteHealthBreakdownDoc | null;
  categoryScores: CategoryScoreDoc[];
  checks: CheckResultDoc[];
  siteChecks: SiteCheckResultDoc[];
  crawlProgress: SerializedCrawlProgress | null;
  crawlSummary: CrawlSummaryDoc | null;
  coreWebVitals: SerializedCoreWebVitals | null;
  imagesMissingAlt: string[];
  meta: {
    responseTimeMs: number | null;
    htmlSizeBytes: number | null;
    robotsAllowed: boolean | null;
    fetchedAt: string | null;
  };
  createdAt: string;
  updatedAt: string;
}

export interface SerializedCrawlPageSummary {
  id: string;
  url: string;
  finalUrl: string | null;
  status: CrawlPageStatus;
  httpStatus: number | null;
  pageScore: number | null;
  issueCounts: PageIssueCountsDoc;
  title: string | null;
  depth: number | null;
  inSitemap: boolean;
  isNoindex: boolean;
  jsRenderSkipped: boolean;
  error: string | null;
}

export interface SerializedCrawlPageDetail extends SerializedCrawlPageSummary {
  scanId: string;
  normalizedUrl: string;
  discoveredFrom: CrawlPageDocument['discoveredFrom'];
  inboundLinks: string[];
  redirectChain: RedirectHopDoc[];
  metaDescription: string | null;
  canonicalUrl: string | null;
  canonicalizedElsewhere: boolean;
  renderMode: 'static' | 'playwright' | null;
  responseTimeMs: number | null;
  htmlSizeBytes: number | null;
  categoryScores: CategoryScoreDoc[];
  checks: CheckResultDoc[];
  coreWebVitals: SerializedCoreWebVitals | null;
  imagesMissingAlt: string[];
  lastRescannedAt: string | null;
}

export function serializeVitals(cwv: CoreWebVitalsDoc | null | undefined): SerializedCoreWebVitals | null {
  if (!cwv) return null;
  return {
    field: {
      source: cwv.field.source,
      status: cwv.field.status,
      lcpMs: cwv.field.lcpMs,
      inpMs: cwv.field.inpMs,
      cls: cwv.field.cls,
      formFactor: cwv.field.formFactor,
      originFallback: cwv.field.originFallback,
      note: cwv.field.note,
      fetchedAt: cwv.field.fetchedAt.toISOString(),
    },
    lab: {
      source: cwv.lab.source,
      status: cwv.lab.status,
      lcpMs: cwv.lab.lcpMs,
      cls: cwv.lab.cls,
      tbtMs: cwv.lab.tbtMs,
      performanceScore: cwv.lab.performanceScore,
      strategy: cwv.lab.strategy,
      note: cwv.lab.note,
      fetchedAt: cwv.lab.fetchedAt.toISOString(),
    },
  };
}

function serializeCrawlProgress(
  progress: CrawlProgressDoc | null | undefined
): SerializedCrawlProgress | null {
  if (!progress) return null;
  return {
    currentStep: progress.currentStep ?? null,
    currentUrl: progress.currentUrl ?? null,
    pagesDiscovered: progress.pagesDiscovered,
    pagesCrawled: progress.pagesCrawled,
    pagesFailed: progress.pagesFailed,
    pagesQueued: progress.pagesQueued,
    pagesProcessing: progress.pagesProcessing ?? 0,
    discoveryComplete: progress.discoveryComplete ?? false,
    progressPercent: progress.progressPercent ?? null,
    sitemapUrlsFound: progress.sitemapUrlsFound,
    sitemapUrlsChecked: progress.sitemapUrlsChecked,
    sitemapFilesFetched: progress.sitemapFilesFetched ?? 0,
    sitemapFound: progress.sitemapFound ?? progress.sitemapUrlsFound > 0,
    sitemapErrors: progress.sitemapErrors ?? [],
    etaSeconds: progress.etaSeconds ?? null,
    urlTrapsStopped: progress.urlTrapsStopped ?? 0,
    urlTrapSamples: progress.urlTrapSamples ?? [],
    limitsHit: progress.limitsHit,
    startedAt: progress.startedAt ? progress.startedAt.toISOString() : null,
    completedAt: progress.completedAt ? progress.completedAt.toISOString() : null,
  };
}

/**
 * Strips internal fields (clientKey, jobId, activeAttemptId, ownerTokenHash,
 * cancelRequested) before returning scan data to clients.
 */
export function serializeScan(
  doc: ScanDocument,
  options?: { isOwner?: boolean }
): SerializedScan {
  return {
    id: doc._id.toString(),
    inputUrl: doc.inputUrl,
    normalizedUrl: doc.normalizedUrl,
    finalUrl: doc.finalUrl,
    mode: doc.mode ?? 'single',
    crawlStrategy: doc.crawlStrategy ?? 'links',
    pageLimit: doc.pageLimit ?? null,
    planAtScan: doc.planAtScan ?? null,
    isOwner: options?.isOwner,
    isLegacyScan: !doc.userId,
    shareEnabled: Boolean(doc.shareEnabled),
    status: doc.status,
    phase: doc.phase,
    error: doc.error,
    renderMode: doc.renderMode,
    httpStatus: doc.httpStatus,
    redirectChain: doc.redirectChain,
    overallScore: doc.overallScore,
    siteHealthScore: doc.siteHealthScore ?? null,
    siteHealthBreakdown: doc.siteHealthBreakdown ?? null,
    categoryScores: doc.categoryScores,
    checks: doc.checks,
    siteChecks: doc.siteChecks ?? [],
    crawlProgress: serializeCrawlProgress(doc.crawlProgress),
    crawlSummary: doc.crawlSummary ?? null,
    coreWebVitals: serializeVitals(doc.coreWebVitals),
    imagesMissingAlt: doc.imagesMissingAlt ?? [],
    meta: {
      responseTimeMs: doc.meta.responseTimeMs,
      htmlSizeBytes: doc.meta.htmlSizeBytes,
      robotsAllowed: doc.meta.robotsAllowed,
      fetchedAt: doc.meta.fetchedAt ? doc.meta.fetchedAt.toISOString() : null,
    },
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export function serializeCrawlPageSummary(doc: CrawlPageDocument): SerializedCrawlPageSummary {
  return {
    id: doc._id.toString(),
    url: doc.url,
    finalUrl: doc.finalUrl,
    status: doc.status,
    httpStatus: doc.httpStatus,
    pageScore: doc.pageScore ?? null,
    issueCounts: doc.issueCounts ?? { fail: 0, warn: 0, notChecked: 0, total: 0 },
    title: doc.title,
    depth: doc.depth,
    inSitemap: doc.inSitemap,
    isNoindex: doc.isNoindex,
    jsRenderSkipped: doc.jsRenderSkipped ?? false,
    error: doc.error,
  };
}

export function serializeCrawlPageDetail(doc: CrawlPageDocument): SerializedCrawlPageDetail {
  return {
    ...serializeCrawlPageSummary(doc),
    scanId: doc.scanId.toString(),
    normalizedUrl: doc.normalizedUrl,
    discoveredFrom: doc.discoveredFrom ?? [],
    inboundLinks: doc.inboundLinks ?? [],
    redirectChain: doc.redirectChain ?? [],
    metaDescription: doc.metaDescription,
    canonicalUrl: doc.canonicalUrl,
    canonicalizedElsewhere: doc.canonicalizedElsewhere ?? false,
    renderMode: doc.renderMode,
    responseTimeMs: doc.responseTimeMs,
    htmlSizeBytes: doc.htmlSizeBytes,
    categoryScores: doc.categoryScores ?? [],
    checks: doc.checks ?? [],
    coreWebVitals: serializeVitals(doc.coreWebVitals),
    imagesMissingAlt: doc.imagesMissingAlt ?? [],
    lastRescannedAt: doc.lastRescannedAt ? doc.lastRescannedAt.toISOString() : null,
  };
}
