import mongoose, { Schema, type Model, type Types } from 'mongoose';
import type { CrawlDiscoverySource } from '@/lib/models/CrawlPage';

export type CrawlQueueState = 'pending' | 'processing' | 'done';

export interface CrawlQueueItemDocument {
  _id: Types.ObjectId;
  scanId: Types.ObjectId;
  attemptId: string;
  /** Exact URL as discovered (used when fetching). */
  url: string;
  /** Normalized URL used strictly as deduplication key. */
  normalizedUrl: string;
  depth: number | null;
  discoveredFrom: CrawlDiscoverySource[];
  inboundLinks: string[];
  inSitemap: boolean;
  state: CrawlQueueState;
  lockedAt: Date | null;
  attempts: number;
  createdAt: Date;
  updatedAt: Date;
}

const CrawlQueueItemSchema = new Schema<CrawlQueueItemDocument>(
  {
    scanId: { type: Schema.Types.ObjectId, ref: 'Scan', required: true },
    attemptId: { type: String, required: true },
    url: { type: String, required: true },
    normalizedUrl: { type: String, required: true },
    depth: { type: Number, default: null },
    discoveredFrom: {
      type: [String],
      enum: ['seed', 'internal_link', 'sitemap', 'user_list'],
      default: [],
    },
    inboundLinks: { type: [String], default: [] },
    inSitemap: { type: Boolean, required: true, default: false },
    state: {
      type: String,
      required: true,
      enum: ['pending', 'processing', 'done'],
      default: 'pending',
    },
    lockedAt: { type: Date, default: null },
    attempts: { type: Number, required: true, default: 0 },
  },
  {
    collection: 'crawl_queue_items',
    timestamps: true,
  }
);

CrawlQueueItemSchema.index({ scanId: 1, attemptId: 1, normalizedUrl: 1 }, { unique: true });
CrawlQueueItemSchema.index({ scanId: 1, attemptId: 1, state: 1, depth: 1, _id: 1 });
CrawlQueueItemSchema.index({ scanId: 1, attemptId: 1, state: 1, lockedAt: 1 });
CrawlQueueItemSchema.index({ scanId: 1, attemptId: 1, inSitemap: 1, state: 1 });

export const CrawlQueueItemModel: Model<CrawlQueueItemDocument> =
  (mongoose.models.CrawlQueueItem as Model<CrawlQueueItemDocument> | undefined) ??
  mongoose.model<CrawlQueueItemDocument>('CrawlQueueItem', CrawlQueueItemSchema);
