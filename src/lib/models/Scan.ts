import mongoose, { Schema, type Model, type Types } from 'mongoose';

export type ScanMode = 'single' | 'list' | 'site';
export type CrawlStrategy = 'sitemap' | 'links';
export type ScanStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
export type CheckStatus = 'pass' | 'warn' | 'fail' | 'not_checked';
export type CheckSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';
export type CheckCategory =
  | 'security'
  | 'crawlability'
  | 'on-page'
  | 'social'
  | 'structured-data'
  | 'mobile'
  | 'links';

export type CrawlLimitReason =
  | 'max_pages'
  | 'max_depth'
  | 'max_duration'
  | 'max_sitemaps'
  | 'max_sitemap_urls'
  | 'max_playwright_pages'
  | 'max_external_links'
  | 'page_errors'
  | 'unverifiable_pages'
  | 'robots_disallowed'
  | 'url_trap'
  | 'cancelled';

export interface CheckResultDoc {
  id: string;
  category: CheckCategory;
  status: CheckStatus;
  severity: CheckSeverity;
  evidence: string;
  howToFix: string;
}

export interface SiteAffectedItemDoc {
  url: string;
  detail: string;
  relatedUrls: string[];
}

export interface SiteCheckResultDoc {
  id: string;
  label: string;
  category: CheckCategory;
  status: CheckStatus;
  severity: CheckSeverity;
  isPartial: boolean;
  summary: string;
  evidence: string;
  howToFix: string;
  affectedCount: number;
  affectedItems: SiteAffectedItemDoc[];
}

export interface CategoryScoreDoc {
  category: CheckCategory;
  score: number | null;
  passCount: number;
  warnCount: number;
  failCount: number;
  notCheckedCount: number;
}

export interface RedirectHopDoc {
  url: string;
  status: number;
}

export interface FieldVitalsDoc {
  source: 'crux';
  status: 'available' | 'no_data' | 'unavailable';
  lcpMs: number | null;
  inpMs: number | null;
  cls: number | null;
  formFactor: 'PHONE' | 'DESKTOP' | 'ALL_FORM_FACTORS' | null;
  originFallback: boolean;
  note: string | null;
  fetchedAt: Date;
}

export interface LabVitalsDoc {
  source: 'pagespeed';
  status: 'available' | 'unavailable';
  lcpMs: number | null;
  cls: number | null;
  tbtMs: number | null;
  performanceScore: number | null;
  strategy: 'mobile' | 'desktop';
  note: string | null;
  fetchedAt: Date;
}

export interface CoreWebVitalsDoc {
  field: FieldVitalsDoc;
  lab: LabVitalsDoc;
}

export interface ScanMetaDoc {
  responseTimeMs: number | null;
  htmlSizeBytes: number | null;
  robotsAllowed: boolean | null;
  fetchedAt: Date | null;
}

export interface CrawlProgressDoc {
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
  etaSeconds?: number | null;
  urlTrapsStopped?: number;
  urlTrapSamples?: string[];
  limitsHit: CrawlLimitReason[];
  startedAt: Date | null;
  completedAt: Date | null;
}

export interface SiteHealthBreakdownDoc {
  avgPageScore: number | null;
  siteChecksScore: number | null;
  pagesScored: number;
  isPartial: boolean;
}

export interface CrawlSummaryDoc {
  totalPages: number;
  pagesDiscovered: number;
  healthyPages: number;
  redirectPages: number;
  failedPages: number;
  serverErrorPages?: number;
  unverifiablePages: number;
  noindexPages: number;
  robotsBlockedPages: number;
  jsSkippedPages: number;
  sitemapUrlsFound: number;
  sitemapUrlsChecked: number;
  sitemapUrlsUnchecked: number;
  sitemapFilesFetched?: number;
  sitemapFound?: boolean;
  sitemapErrors?: string[];
  externalLinksChecked: number;
  externalLinksUnchecked: number;
  duplicateTitleGroups: number;
  duplicateDescriptionGroups: number;
  brokenInternalLinks: number;
  possibleOrphanPages: number;
  sitemapIssues: number;
  pagesLeftOut?: number;
  urlTrapsStopped?: number;
  urlTrapSamples?: string[];
  isPartial: boolean;
  partialReasons: CrawlLimitReason[];
}

export interface ScanDocument {
  _id: Types.ObjectId;
  /** Owner user ID for signed-in scans; null for guest / legacy scans. */
  userId?: Types.ObjectId | null;
  /** Plan snapshot used when enforcing page limits for this scan. */
  planAtScan?: 'free' | 'pro' | 'agency' | 'guest' | null;
  /** Revocable view-only share link state for user-owned scans. */
  shareEnabled?: boolean;
  shareTokenHash?: string | null;
  /** Monthly usage period charged (`YYYY-MM`) and refund guard. */
  quotaPeriod?: string | null;
  quotaCharged?: boolean;
  inputUrl: string;
  inputUrls: string[];
  normalizedUrl: string;
  /** SHA-256 hex digest of `normalizeCrawlUrl(normalizedUrl)` for unique `(userId, normalizedUrlHash)` identity. */
  normalizedUrlHash?: string | null;
  /** Number of deliberate scan executions recorded against this unique URL history entry. */
  executionCount?: number;
  /** Timestamp of the most recent scan execution (My Scans sorts by this). */
  lastScannedAt?: Date;
  /** Timestamp when the latest scan execution reached a terminal state. */
  completedAt?: Date | null;
  /** Unique execution ID of the latest scan run (for idempotency & execution audit history). */
  lastExecutionId?: string | null;
  finalUrl: string | null;
  mode: ScanMode;
  crawlStrategy?: CrawlStrategy;
  pageLimit: number | null;
  status: ScanStatus;
  cancelRequested: boolean;
  phase: 1 | 2;
  activeAttemptId: string | null;
  ownerTokenHash: string | null;
  error: string | null;
  jobId: string | null;
  renderMode: 'static' | 'playwright' | null;
  httpStatus: number | null;
  redirectChain: RedirectHopDoc[];
  overallScore: number | null;
  siteHealthScore: number | null;
  siteHealthBreakdown: SiteHealthBreakdownDoc | null;
  categoryScores: CategoryScoreDoc[];
  checks: CheckResultDoc[];
  siteChecks: SiteCheckResultDoc[];
  crawlProgress: CrawlProgressDoc | null;
  crawlSummary: CrawlSummaryDoc | null;
  coreWebVitals: CoreWebVitalsDoc | null;
  pageSnippet: string | null;
  imagesMissingAlt: string[];
  meta: ScanMetaDoc;
  clientKey: string;
  createdAt: Date;
  updatedAt: Date;
}

const CRAWL_LIMIT_ENUM: CrawlLimitReason[] = [
  'max_pages',
  'max_depth',
  'max_duration',
  'max_sitemaps',
  'max_sitemap_urls',
  'max_playwright_pages',
  'max_external_links',
  'page_errors',
  'unverifiable_pages',
  'robots_disallowed',
  'url_trap',
  'cancelled',
];

const CheckResultSchema = new Schema<CheckResultDoc>(
  {
    id: { type: String, required: true },
    category: {
      type: String,
      required: true,
      enum: ['security', 'crawlability', 'on-page', 'social', 'structured-data', 'mobile', 'links'],
    },
    status: {
      type: String,
      required: true,
      enum: ['pass', 'warn', 'fail', 'not_checked'],
    },
    severity: {
      type: String,
      required: true,
      enum: ['critical', 'high', 'medium', 'low', 'info'],
    },
    evidence: { type: String, required: true },
    howToFix: { type: String, required: true },
  },
  { _id: false }
);

const SiteAffectedItemSchema = new Schema<SiteAffectedItemDoc>(
  {
    url: { type: String, required: true },
    detail: { type: String, required: true },
    relatedUrls: { type: [String], default: [] },
  },
  { _id: false }
);

const SiteCheckResultSchema = new Schema<SiteCheckResultDoc>(
  {
    id: { type: String, required: true },
    label: { type: String, required: true },
    category: {
      type: String,
      required: true,
      enum: ['security', 'crawlability', 'on-page', 'social', 'structured-data', 'mobile', 'links'],
    },
    status: {
      type: String,
      required: true,
      enum: ['pass', 'warn', 'fail', 'not_checked'],
    },
    severity: {
      type: String,
      required: true,
      enum: ['critical', 'high', 'medium', 'low', 'info'],
    },
    isPartial: { type: Boolean, required: true, default: false },
    summary: { type: String, required: true },
    evidence: { type: String, required: true },
    howToFix: { type: String, required: true },
    affectedCount: { type: Number, required: true, default: 0 },
    affectedItems: { type: [SiteAffectedItemSchema], default: [] },
  },
  { _id: false }
);

const CategoryScoreSchema = new Schema<CategoryScoreDoc>(
  {
    category: {
      type: String,
      required: true,
      enum: ['security', 'crawlability', 'on-page', 'social', 'structured-data', 'mobile', 'links'],
    },
    score: { type: Number, default: null },
    passCount: { type: Number, required: true, default: 0 },
    warnCount: { type: Number, required: true, default: 0 },
    failCount: { type: Number, required: true, default: 0 },
    notCheckedCount: { type: Number, required: true, default: 0 },
  },
  { _id: false }
);

const RedirectHopSchema = new Schema<RedirectHopDoc>(
  {
    url: { type: String, required: true },
    status: { type: Number, required: true },
  },
  { _id: false }
);

const FieldVitalsSchema = new Schema<FieldVitalsDoc>(
  {
    source: { type: String, enum: ['crux'], required: true, default: 'crux' },
    status: { type: String, enum: ['available', 'no_data', 'unavailable'], required: true },
    lcpMs: { type: Number, default: null },
    inpMs: { type: Number, default: null },
    cls: { type: Number, default: null },
    formFactor: { type: String, enum: ['PHONE', 'DESKTOP', 'ALL_FORM_FACTORS', null], default: null },
    originFallback: { type: Boolean, default: false },
    note: { type: String, default: null },
    fetchedAt: { type: Date, required: true },
  },
  { _id: false }
);

const LabVitalsSchema = new Schema<LabVitalsDoc>(
  {
    source: { type: String, enum: ['pagespeed'], required: true, default: 'pagespeed' },
    status: { type: String, enum: ['available', 'unavailable'], required: true },
    lcpMs: { type: Number, default: null },
    cls: { type: Number, default: null },
    tbtMs: { type: Number, default: null },
    performanceScore: { type: Number, default: null },
    strategy: { type: String, enum: ['mobile', 'desktop'], default: 'mobile' },
    note: { type: String, default: null },
    fetchedAt: { type: Date, required: true },
  },
  { _id: false }
);

const CoreWebVitalsSchema = new Schema<CoreWebVitalsDoc>(
  {
    field: { type: FieldVitalsSchema, required: true },
    lab: { type: LabVitalsSchema, required: true },
  },
  { _id: false }
);

const ScanMetaSchema = new Schema<ScanMetaDoc>(
  {
    responseTimeMs: { type: Number, default: null },
    htmlSizeBytes: { type: Number, default: null },
    robotsAllowed: { type: Boolean, default: null },
    fetchedAt: { type: Date, default: null },
  },
  { _id: false }
);

const CrawlProgressSchema = new Schema<CrawlProgressDoc>(
  {
    currentStep: { type: String, default: null },
    currentUrl: { type: String, default: null },
    pagesDiscovered: { type: Number, required: true, default: 0 },
    pagesCrawled: { type: Number, required: true, default: 0 },
    pagesFailed: { type: Number, required: true, default: 0 },
    pagesQueued: { type: Number, required: true, default: 0 },
    pagesProcessing: { type: Number, default: 0 },
    discoveryComplete: { type: Boolean, default: false },
    progressPercent: { type: Number, default: null },
    sitemapUrlsFound: { type: Number, required: true, default: 0 },
    sitemapUrlsChecked: { type: Number, required: true, default: 0 },
    sitemapFilesFetched: { type: Number, default: 0 },
    sitemapFound: { type: Boolean, default: false },
    sitemapErrors: { type: [String], default: [] },
    etaSeconds: { type: Number, default: null },
    urlTrapsStopped: { type: Number, default: 0 },
    urlTrapSamples: { type: [String], default: [] },
    limitsHit: { type: [String], enum: CRAWL_LIMIT_ENUM, default: [] },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
  },
  { _id: false }
);

const SiteHealthBreakdownSchema = new Schema<SiteHealthBreakdownDoc>(
  {
    avgPageScore: { type: Number, default: null },
    siteChecksScore: { type: Number, default: null },
    pagesScored: { type: Number, required: true, default: 0 },
    isPartial: { type: Boolean, required: true, default: false },
  },
  { _id: false }
);

const CrawlSummarySchema = new Schema<CrawlSummaryDoc>(
  {
    totalPages: { type: Number, required: true, default: 0 },
    pagesDiscovered: { type: Number, required: true, default: 0 },
    healthyPages: { type: Number, required: true, default: 0 },
    redirectPages: { type: Number, required: true, default: 0 },
    failedPages: { type: Number, required: true, default: 0 },
    serverErrorPages: { type: Number, default: 0 },
    unverifiablePages: { type: Number, required: true, default: 0 },
    noindexPages: { type: Number, required: true, default: 0 },
    robotsBlockedPages: { type: Number, required: true, default: 0 },
    jsSkippedPages: { type: Number, required: true, default: 0 },
    sitemapUrlsFound: { type: Number, required: true, default: 0 },
    sitemapUrlsChecked: { type: Number, required: true, default: 0 },
    sitemapUrlsUnchecked: { type: Number, required: true, default: 0 },
    sitemapFilesFetched: { type: Number, default: 0 },
    sitemapFound: { type: Boolean, default: false },
    sitemapErrors: { type: [String], default: [] },
    externalLinksChecked: { type: Number, required: true, default: 0 },
    externalLinksUnchecked: { type: Number, required: true, default: 0 },
    duplicateTitleGroups: { type: Number, required: true, default: 0 },
    duplicateDescriptionGroups: { type: Number, required: true, default: 0 },
    brokenInternalLinks: { type: Number, required: true, default: 0 },
    possibleOrphanPages: { type: Number, required: true, default: 0 },
    sitemapIssues: { type: Number, required: true, default: 0 },
    pagesLeftOut: { type: Number, default: 0 },
    urlTrapsStopped: { type: Number, default: 0 },
    urlTrapSamples: { type: [String], default: [] },
    isPartial: { type: Boolean, required: true, default: false },
    partialReasons: { type: [String], enum: CRAWL_LIMIT_ENUM, default: [] },
  },
  { _id: false }
);

const ScanSchema = new Schema<ScanDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    planAtScan: {
      type: String,
      enum: ['free', 'pro', 'agency', 'guest', null],
      default: null,
    },
    shareEnabled: { type: Boolean, default: false },
    shareTokenHash: { type: String, default: null },
    quotaPeriod: { type: String, default: null },
    quotaCharged: { type: Boolean, default: false },
    inputUrl: { type: String, required: true },
    inputUrls: { type: [String], default: [] },
    normalizedUrl: { type: String, required: true },
    normalizedUrlHash: { type: String, default: null },
    executionCount: { type: Number, default: 1, min: 1 },
    lastScannedAt: { type: Date, default: () => new Date() },
    completedAt: { type: Date, default: null },
    lastExecutionId: { type: String, default: null },
    finalUrl: { type: String, default: null },
    mode: { type: String, enum: ['single', 'list', 'site'], default: 'single' },
    crawlStrategy: { type: String, enum: ['sitemap', 'links'], default: 'sitemap' },
    pageLimit: { type: Number, default: null },
    status: {
      type: String,
      required: true,
      enum: ['queued', 'running', 'completed', 'failed', 'cancelled'],
      default: 'queued',
    },
    cancelRequested: { type: Boolean, required: true, default: false },
    phase: { type: Number, enum: [1, 2], default: 1 },
    activeAttemptId: { type: String, default: null },
    ownerTokenHash: { type: String, default: null },
    error: { type: String, default: null },
    jobId: { type: String, default: null },
    renderMode: { type: String, enum: ['static', 'playwright', null], default: null },
    httpStatus: { type: Number, default: null },
    redirectChain: { type: [RedirectHopSchema], default: [] },
    overallScore: { type: Number, default: null },
    siteHealthScore: { type: Number, default: null },
    siteHealthBreakdown: { type: SiteHealthBreakdownSchema, default: null },
    categoryScores: { type: [CategoryScoreSchema], default: [] },
    checks: { type: [CheckResultSchema], default: [] },
    siteChecks: { type: [SiteCheckResultSchema], default: [] },
    crawlProgress: { type: CrawlProgressSchema, default: null },
    crawlSummary: { type: CrawlSummarySchema, default: null },
    coreWebVitals: { type: CoreWebVitalsSchema, default: null },
    pageSnippet: { type: String, default: null },
    imagesMissingAlt: { type: [String], default: [] },
    meta: {
      type: ScanMetaSchema,
      default: () => ({
        responseTimeMs: null,
        htmlSizeBytes: null,
        robotsAllowed: null,
        fetchedAt: null,
      }),
    },
    clientKey: { type: String, required: true },
  },
  {
    collection: 'scans',
    timestamps: true,
  }
);

ScanSchema.index({ status: 1, createdAt: -1 });
ScanSchema.index({ normalizedUrl: 1, createdAt: -1 });
ScanSchema.index({ clientKey: 1, createdAt: -1 });
ScanSchema.index({ userId: 1, createdAt: -1 });
ScanSchema.index({ userId: 1, lastScannedAt: -1 });
ScanSchema.index({ mode: 1, createdAt: -1 });
// Guarantees strictly ONE visible scan-history record per authenticated user + normalized URL.
// Partial filter excludes guest scans (userId: null) and legacy docs without normalizedUrlHash.
ScanSchema.index(
  { userId: 1, normalizedUrlHash: 1 },
  {
    unique: true,
    partialFilterExpression: {
      userId: { $type: 'objectId' },
      normalizedUrlHash: { $type: 'string' },
    },
  }
);

export const ScanModel: Model<ScanDocument> =
  (mongoose.models.Scan as Model<ScanDocument> | undefined) ??
  mongoose.model<ScanDocument>('Scan', ScanSchema);
