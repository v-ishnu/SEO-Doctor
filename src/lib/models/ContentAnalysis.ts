import mongoose, { Schema, type Model, type Types } from 'mongoose';
import type { PaidPlan } from '@/lib/plans';

export type ContentType =
  | 'blog_post'
  | 'article'
  | 'landing_page'
  | 'product_description'
  | 'guide'
  | 'comparison'
  | 'other';

export type SearchIntent =
  | 'informational'
  | 'commercial'
  | 'transactional'
  | 'navigational';

export type ContentIssueSeverity = 'critical' | 'high' | 'medium' | 'low';

export type ContentCategoryId =
  | 'keyword_optimization'
  | 'content_structure'
  | 'search_intent_alignment'
  | 'readability'
  | 'content_completeness'
  | 'on_page_optimization';

export type AssessmentMethod = 'deterministic' | 'heuristic' | 'ai_assisted';

export interface ContentCategoryScoreDoc {
  id: ContentCategoryId;
  label: string;
  weight: number;
  score: number | null;
  status: 'good' | 'warn' | 'fail' | 'unavailable';
  method: AssessmentMethod;
  summary: string;
}

export interface ContentStrengthDoc {
  category: ContentCategoryId;
  title: string;
  detail: string;
  method: AssessmentMethod;
}

export interface ContentIssueDoc {
  id: string;
  category: ContentCategoryId;
  severity: ContentIssueSeverity;
  title: string;
  whyItMatters: string;
  affectedText: string | null;
  recommendation: string;
  example: string | null;
  pointImpact: number;
  method: AssessmentMethod;
}

export interface ContentActionItemDoc {
  priority: number;
  severity: ContentIssueSeverity;
  action: string;
  expectedBenefit: string;
}

export interface DetectedHeadingDoc {
  level: number;
  text: string;
}

export interface SecondaryKeywordStatDoc {
  keyword: string;
  count: number;
  inTitle: boolean;
  inHeadings: boolean;
  inIntro: boolean;
}

export interface ContentMetricsDoc {
  wordCount: number;
  characterCount: number;
  sentenceCount: number;
  paragraphCount: number;
  avgSentenceWords: number;
  avgParagraphWords: number;
  estimatedReadingMinutes: number;
  fleschReadingEase: number | null;
  primaryKeywordCount: number;
  primaryKeywordInTitle: boolean | null;
  primaryKeywordInIntro: boolean;
  primaryKeywordInHeadings: boolean;
  primaryKeywordQuarters: [boolean, boolean, boolean, boolean];
  secondaryKeywordStats: SecondaryKeywordStatDoc[];
  headings: DetectedHeadingDoc[];
  h1Count: number;
  h2Count: number;
  h3Count: number;
  listCount: number;
  hasIntro: boolean;
  hasConclusion: boolean;
}

export interface ContentSuggestionsDoc {
  improvedTitles: string[];
  improvedMetaDescriptions: string[];
  suggestedSlug: string;
  headingImprovements: string[];
  introImprovements: string[];
  weakSectionExpansions: string[];
  repetitionCleanup: string[];
  faqOpportunities: string[];
  keywordPlacementSuggestions: string[];
  internalLinkOpportunities: string[];
  externalCitationOpportunities: string[];
  imageAltRecommendations: string[];
}

export interface ContentAnalysisDocument {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  executionId: string;
  planAtAnalysis: PaidPlan;
  quotaCycleId: string;
  quotaCharged: boolean;
  title: string | null;
  targetKeyword: string;
  secondaryKeywords: string[];
  searchIntent: SearchIntent | null;
  contentType: ContentType;
  contentText: string;
  contentHash: string;
  status: 'completed' | 'failed';
  error: string | null;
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
  createdAt: Date;
  updatedAt: Date;
}

const CategoryScoreSchema = new Schema<ContentCategoryScoreDoc>(
  {
    id: {
      type: String,
      enum: [
        'keyword_optimization',
        'content_structure',
        'search_intent_alignment',
        'readability',
        'content_completeness',
        'on_page_optimization',
      ],
      required: true,
    },
    label: { type: String, required: true },
    weight: { type: Number, required: true },
    score: { type: Number, default: null },
    status: { type: String, enum: ['good', 'warn', 'fail', 'unavailable'], required: true },
    method: { type: String, enum: ['deterministic', 'heuristic', 'ai_assisted'], required: true },
    summary: { type: String, required: true },
  },
  { _id: false }
);

const StrengthSchema = new Schema<ContentStrengthDoc>(
  {
    category: { type: String, required: true },
    title: { type: String, required: true },
    detail: { type: String, required: true },
    method: { type: String, enum: ['deterministic', 'heuristic', 'ai_assisted'], required: true },
  },
  { _id: false }
);

const IssueSchema = new Schema<ContentIssueDoc>(
  {
    id: { type: String, required: true },
    category: { type: String, required: true },
    severity: { type: String, enum: ['critical', 'high', 'medium', 'low'], required: true },
    title: { type: String, required: true },
    whyItMatters: { type: String, required: true },
    affectedText: { type: String, default: null },
    recommendation: { type: String, required: true },
    example: { type: String, default: null },
    pointImpact: { type: Number, required: true, default: 0 },
    method: { type: String, enum: ['deterministic', 'heuristic', 'ai_assisted'], required: true },
  },
  { _id: false }
);

const ActionItemSchema = new Schema<ContentActionItemDoc>(
  {
    priority: { type: Number, required: true },
    severity: { type: String, enum: ['critical', 'high', 'medium', 'low'], required: true },
    action: { type: String, required: true },
    expectedBenefit: { type: String, required: true },
  },
  { _id: false }
);

const ContentAnalysisSchema = new Schema<ContentAnalysisDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    executionId: { type: String, required: true },
    planAtAnalysis: { type: String, enum: ['pro', 'agency'], required: true },
    quotaCycleId: { type: String, required: true },
    quotaCharged: { type: Boolean, required: true, default: false },
    title: { type: String, default: null },
    targetKeyword: { type: String, required: true },
    secondaryKeywords: { type: [String], default: [] },
    searchIntent: {
      type: String,
      enum: ['informational', 'commercial', 'transactional', 'navigational', null],
      default: null,
    },
    contentType: {
      type: String,
      enum: [
        'blog_post',
        'article',
        'landing_page',
        'product_description',
        'guide',
        'comparison',
        'other',
      ],
      default: 'blog_post',
    },
    contentText: { type: String, required: true },
    contentHash: { type: String, required: true },
    status: { type: String, enum: ['completed', 'failed'], required: true, default: 'completed' },
    error: { type: String, default: null },
    overallScore: { type: Number, default: null },
    scoringFormulaNote: { type: String, required: true },
    categoryScores: { type: [CategoryScoreSchema], default: [] },
    metrics: { type: Schema.Types.Mixed, required: true },
    strengths: { type: [StrengthSchema], default: [] },
    issues: { type: [IssueSchema], default: [] },
    actionPlan: { type: [ActionItemSchema], default: [] },
    suggestions: { type: Schema.Types.Mixed, required: true },
    summary: { type: String, required: true },
    aiEnhanced: { type: Boolean, required: true, default: false },
    aiNote: { type: String, default: null },
  },
  {
    collection: 'content_analyses',
    timestamps: true,
  }
);

ContentAnalysisSchema.index({ userId: 1, createdAt: -1 });
ContentAnalysisSchema.index({ userId: 1, executionId: 1 }, { unique: true });

export const ContentAnalysisModel: Model<ContentAnalysisDocument> =
  (mongoose.models.ContentAnalysis as Model<ContentAnalysisDocument> | undefined) ??
  mongoose.model<ContentAnalysisDocument>('ContentAnalysis', ContentAnalysisSchema);
