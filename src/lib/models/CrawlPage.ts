import mongoose, { Schema, type Model, type Types } from 'mongoose';
import type {
  CategoryScoreDoc,
  CheckResultDoc,
  CoreWebVitalsDoc,
  RedirectHopDoc,
} from '@/lib/models/Scan';

export type CrawlPageStatus = 'ok' | 'redirect' | 'failed' | 'robots_blocked' | 'unverifiable';
export type CrawlDiscoverySource = 'seed' | 'internal_link' | 'sitemap' | 'user_list';

export interface PageIssueCountsDoc {
  fail: number;
  warn: number;
  notChecked: number;
  total: number;
}

export interface CrawlPageDocument {
  _id: Types.ObjectId;
  scanId: Types.ObjectId;
  /**
   * Scopes all pages written by a single worker attempt so retried or stalled
   * jobs never collide on the unique index or mix old and new results.
   */
  attemptId: string;
  /** Exact URL as discovered (used when fetching). */
  url: string;
  /** Normalized URL used strictly as the deduplication key. */
  normalizedUrl: string;
  finalUrl: string | null;
  depth: number | null;
  discoveredFrom: CrawlDiscoverySource[];
  inboundLinks: string[];
  status: CrawlPageStatus;
  httpStatus: number | null;
  redirectChain: RedirectHopDoc[];
  inSitemap: boolean;
  jsRenderSkipped: boolean;
  title: string | null;
  metaDescription: string | null;
  canonicalUrl: string | null;
  canonicalizedElsewhere: boolean;
  isNoindex: boolean;
  renderMode: 'static' | 'playwright' | null;
  responseTimeMs: number | null;
  htmlSizeBytes: number | null;
  pageScore: number | null;
  categoryScores: CategoryScoreDoc[];
  checks: CheckResultDoc[];
  issueCounts: PageIssueCountsDoc;
  coreWebVitals: CoreWebVitalsDoc | null;
  pageSnippet: string | null;
  imagesMissingAlt: string[];
  lastRescannedAt: Date | null;
  error: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const RedirectHopSchema = new Schema<RedirectHopDoc>(
  {
    url: { type: String, required: true },
    status: { type: Number, required: true },
  },
  { _id: false }
);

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

const FieldVitalsSchema = new Schema(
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

const LabVitalsSchema = new Schema(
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

const PageIssueCountsSchema = new Schema<PageIssueCountsDoc>(
  {
    fail: { type: Number, required: true, default: 0 },
    warn: { type: Number, required: true, default: 0 },
    notChecked: { type: Number, required: true, default: 0 },
    total: { type: Number, required: true, default: 0 },
  },
  { _id: false }
);

const CrawlPageSchema = new Schema<CrawlPageDocument>(
  {
    scanId: { type: Schema.Types.ObjectId, ref: 'Scan', required: true },
    attemptId: { type: String, required: true },
    url: { type: String, required: true },
    normalizedUrl: { type: String, required: true },
    finalUrl: { type: String, default: null },
    depth: { type: Number, default: null },
    discoveredFrom: {
      type: [String],
      enum: ['seed', 'internal_link', 'sitemap', 'user_list'],
      default: [],
    },
    inboundLinks: { type: [String], default: [] },
    status: {
      type: String,
      required: true,
      enum: ['ok', 'redirect', 'failed', 'robots_blocked', 'unverifiable'],
    },
    httpStatus: { type: Number, default: null },
    redirectChain: { type: [RedirectHopSchema], default: [] },
    inSitemap: { type: Boolean, required: true, default: false },
    jsRenderSkipped: { type: Boolean, required: true, default: false },
    title: { type: String, default: null },
    metaDescription: { type: String, default: null },
    canonicalUrl: { type: String, default: null },
    canonicalizedElsewhere: { type: Boolean, required: true, default: false },
    isNoindex: { type: Boolean, required: true, default: false },
    renderMode: { type: String, enum: ['static', 'playwright', null], default: null },
    responseTimeMs: { type: Number, default: null },
    htmlSizeBytes: { type: Number, default: null },
    pageScore: { type: Number, default: null },
    categoryScores: { type: [CategoryScoreSchema], default: [] },
    checks: { type: [CheckResultSchema], default: [] },
    issueCounts: {
      type: PageIssueCountsSchema,
      default: () => ({ fail: 0, warn: 0, notChecked: 0, total: 0 }),
    },
    coreWebVitals: { type: CoreWebVitalsSchema, default: null },
    pageSnippet: { type: String, default: null },
    imagesMissingAlt: { type: [String], default: [] },
    lastRescannedAt: { type: Date, default: null },
    error: { type: String, default: null },
  },
  {
    collection: 'crawl_pages',
    timestamps: true,
  }
);

CrawlPageSchema.index({ scanId: 1, attemptId: 1, normalizedUrl: 1 }, { unique: true });
CrawlPageSchema.index({ scanId: 1, attemptId: 1, status: 1 });
CrawlPageSchema.index({ scanId: 1, attemptId: 1, pageScore: -1 });
CrawlPageSchema.index({ scanId: 1, attemptId: 1, 'issueCounts.total': -1 });
CrawlPageSchema.index({ scanId: 1, attemptId: 1, depth: 1 });
CrawlPageSchema.index({ scanId: 1, attemptId: 1, httpStatus: 1 });

export const CrawlPageModel: Model<CrawlPageDocument> =
  (mongoose.models.CrawlPage as Model<CrawlPageDocument> | undefined) ??
  mongoose.model<CrawlPageDocument>('CrawlPage', CrawlPageSchema);
