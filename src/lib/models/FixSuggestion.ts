import mongoose, { Schema, type Model, type Types } from 'mongoose';

export type TargetStack = 'wordpress' | 'nextjs' | 'html';

export interface FixSuggestionUsageDoc {
  promptTokens: number;
  candidateTokens: number;
  thoughtsTokens: number;
  totalTokens: number;
}

export interface FixSuggestionDocument {
  _id: Types.ObjectId;
  scanId: Types.ObjectId;
  /** Stringified CrawlPage ID, or "root" for single-page scans. */
  pageIdKey: string;
  checkId: string;
  stack: TargetStack;
  /** Hash of normalized inputs (url, checkId, stack, snippet, imageUrl, model). */
  promptHash: string;
  provider: string;
  model: string;
  summary: string;
  suggestedText: string | null;
  exampleCode: string | null;
  steps: string[];
  warnings: string[];
  removedFields: string[];
  usage: FixSuggestionUsageDoc;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const FixSuggestionUsageSchema = new Schema<FixSuggestionUsageDoc>(
  {
    promptTokens: { type: Number, required: true, default: 0 },
    candidateTokens: { type: Number, required: true, default: 0 },
    thoughtsTokens: { type: Number, required: true, default: 0 },
    totalTokens: { type: Number, required: true, default: 0 },
  },
  { _id: false }
);

const FixSuggestionSchema = new Schema<FixSuggestionDocument>(
  {
    scanId: { type: Schema.Types.ObjectId, ref: 'Scan', required: true },
    pageIdKey: { type: String, required: true },
    checkId: { type: String, required: true },
    stack: { type: String, enum: ['wordpress', 'nextjs', 'html'], required: true },
    promptHash: { type: String, required: true },
    provider: { type: String, required: true },
    model: { type: String, required: true },
    summary: { type: String, required: true },
    suggestedText: { type: String, default: null },
    exampleCode: { type: String, default: null },
    steps: { type: [String], default: [] },
    warnings: { type: [String], default: [] },
    removedFields: { type: [String], default: [] },
    usage: {
      type: FixSuggestionUsageSchema,
      default: () => ({ promptTokens: 0, candidateTokens: 0, thoughtsTokens: 0, totalTokens: 0 }),
    },
    expiresAt: { type: Date, required: true },
  },
  {
    collection: 'fix_suggestions',
    timestamps: true,
  }
);

FixSuggestionSchema.index(
  { scanId: 1, pageIdKey: 1, checkId: 1, stack: 1, promptHash: 1 },
  { unique: true }
);
FixSuggestionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const FixSuggestionModel: Model<FixSuggestionDocument> =
  (mongoose.models.FixSuggestion as Model<FixSuggestionDocument> | undefined) ??
  mongoose.model<FixSuggestionDocument>('FixSuggestion', FixSuggestionSchema);
