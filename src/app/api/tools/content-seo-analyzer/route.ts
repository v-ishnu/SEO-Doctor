import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionUser } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db/mongoose';
import { getEnv, isRateLimitDisabled } from '@/lib/env';
import { ContentAnalysisModel, type ContentAnalysisDocument } from '@/lib/models/ContentAnalysis';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { checkRateLimit } from '@/lib/security/rateLimiter';
import {
  getContentAnalysisQuotaStatus,
  refundContentAnalysisQuota,
  reserveContentAnalysisQuota,
} from '@/lib/services/contentAnalysisQuota';
import { analyzeContentSeo } from '@/lib/services/contentSeoAnalyzer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ANALYSIS_TIMEOUT_MS = 10_000;

const contentAnalysisRequestSchema = z.object({
  title: z.string().trim().max(200, 'Title must be 200 characters or fewer.').optional().nullable(),
  targetKeyword: z
    .string()
    .trim()
    .min(2, 'Target keyword is required (at least 2 characters).')
    .max(120, 'Target keyword must be 120 characters or fewer.'),
  secondaryKeywords: z
    .array(z.string().trim().min(1).max(120))
    .max(12, 'You can add up to 12 secondary keywords.')
    .optional(),
  searchIntent: z
    .enum(['informational', 'commercial', 'transactional', 'navigational'])
    .optional()
    .nullable(),
  contentType: z
    .enum([
      'blog_post',
      'article',
      'landing_page',
      'product_description',
      'guide',
      'comparison',
      'other',
    ])
    .default('blog_post'),
  contentText: z.string().trim().min(1, 'Please paste or type content to analyze.'),
  executionId: z.string().trim().min(6).max(120).optional(),
});

function serializeAnalysis(doc: ContentAnalysisDocument) {
  return {
    id: doc._id.toString(),
    executionId: doc.executionId,
    planAtAnalysis: doc.planAtAnalysis,
    title: doc.title,
    targetKeyword: doc.targetKeyword,
    secondaryKeywords: doc.secondaryKeywords,
    searchIntent: doc.searchIntent,
    contentType: doc.contentType,
    contentText: doc.contentText,
    status: doc.status,
    error: doc.error,
    overallScore: doc.overallScore,
    scoringFormulaNote: doc.scoringFormulaNote,
    categoryScores: doc.categoryScores,
    metrics: doc.metrics,
    strengths: doc.strengths,
    issues: doc.issues,
    actionPlan: doc.actionPlan,
    suggestions: doc.suggestions,
    summary: doc.summary,
    aiEnhanced: doc.aiEnhanced,
    aiNote: doc.aiNote,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

function serializeHistoryItem(doc: {
  _id: mongoose.Types.ObjectId;
  title: string | null;
  targetKeyword: string;
  contentType: string;
  overallScore: number | null;
  metrics?: { wordCount?: number };
  issues?: Array<{ severity?: string }>;
  createdAt: Date;
}) {
  return {
    id: doc._id.toString(),
    title: doc.title,
    targetKeyword: doc.targetKeyword,
    contentType: doc.contentType,
    overallScore: doc.overallScore,
    wordCount: doc.metrics?.wordCount ?? 0,
    issueCount: doc.issues?.length ?? 0,
    createdAt: doc.createdAt.toISOString(),
  };
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Content analysis timed out.')), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export async function GET(): Promise<NextResponse> {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json(
      {
        eligible: false,
        code: 'AUTH_REQUIRED',
        error: 'Sign in with an active Pro or Agency subscription to use Content SEO Analyzer.',
      },
      { status: 401, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  try {
    await connectToDatabase();
    const quota = await getContentAnalysisQuotaStatus(user.id);
    if (!quota.eligible) {
      return NextResponse.json(
        {
          eligible: false,
          code: 'PLAN_NOT_ELIGIBLE',
          error:
            quota.reason ??
            'Content SEO Analyzer is available exclusively on active Pro and Agency plans.',
          quota,
          history: [],
        },
        { status: 403, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const recent = await ContentAnalysisModel.find({
      userId: new mongoose.Types.ObjectId(user.id),
    })
      .sort({ createdAt: -1 })
      .limit(20)
      .select({
        title: 1,
        targetKeyword: 1,
        contentType: 1,
        overallScore: 1,
        'metrics.wordCount': 1,
        'issues.severity': 1,
        createdAt: 1,
      })
      .lean();

    return NextResponse.json(
      {
        eligible: true,
        quota,
        history: recent.map(serializeHistoryItem),
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('[GET /api/tools/content-seo-analyzer] Error:', error);
    return NextResponse.json(
      { error: 'Unable to load Content SEO Analyzer status.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  const originCheck = isSameOriginRequest(request);
  if (!originCheck.allowed) {
    return NextResponse.json({ error: originCheck.reason }, { status: 403 });
  }

  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json(
      {
        code: 'AUTH_REQUIRED',
        error: 'Please sign in with an active Pro or Agency subscription to analyze content.',
      },
      { status: 401, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const env = getEnv();

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = contentAnalysisRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid content analysis input.' },
      { status: 400 }
    );
  }

  if (parsed.data.contentText.length > env.CONTENT_ANALYSIS_MAX_CHARS) {
    return NextResponse.json(
      {
        error: `Content exceeds the maximum allowed length of ${env.CONTENT_ANALYSIS_MAX_CHARS.toLocaleString()} characters.`,
      },
      { status: 400 }
    );
  }

  // Enforce burst rate limiting per authenticated userId before database work.
  if (!isRateLimitDisabled()) {
    try {
      const rate = await checkRateLimit({
        bucket: 'content-seo-analyzer',
        clientKey: `user:${user.id}`,
        limit: env.RATE_LIMIT_MAX_CONTENT_ANALYSES,
        windowSeconds: env.RATE_LIMIT_CONTENT_ANALYSIS_WINDOW_SECONDS,
      });
      if (!rate.allowed) {
        return NextResponse.json(
          { error: 'Too many content analysis requests. Please wait before trying again.' },
          {
            status: 429,
            headers: {
              'Retry-After': String(rate.retryAfterSeconds),
              'X-RateLimit-Limit': String(rate.limit),
              'X-RateLimit-Remaining': String(rate.remaining),
            },
          }
        );
      }
    } catch (error) {
      console.error('[POST /api/tools/content-seo-analyzer] Rate limiter error:', error);
      return NextResponse.json(
        { error: 'Rate limiting service is temporarily unavailable.' },
        { status: 503 }
      );
    }
  }

  await connectToDatabase();

  // Verify live DB subscription eligibility BEFORE idempotency/quota work.
  const preStatus = await getContentAnalysisQuotaStatus(user.id);
  if (!preStatus.eligible || preStatus.plan === 'free') {
    return NextResponse.json(
      {
        code: 'PLAN_NOT_ELIGIBLE',
        error:
          preStatus.reason ??
          'Content SEO Analyzer is available exclusively on active Pro and Agency plans.',
        quota: preStatus,
      },
      { status: 403, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const userOid = new mongoose.Types.ObjectId(user.id);
  const executionId =
    request.headers.get('x-idempotency-key')?.trim() ||
    parsed.data.executionId ||
    crypto.randomUUID();

  // Idempotency check BEFORE reserving quota so network retries never double-charge.
  const existing = await ContentAnalysisModel.findOne({ userId: userOid, executionId }).lean();
  if (existing) {
    return NextResponse.json(
      {
        analysis: serializeAnalysis(existing),
        quota: preStatus,
        duplicateRetry: true,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  // Atomically reserve 1 monthly `content_analyses` quota unit.
  const reservation = await reserveContentAnalysisQuota(user.id);
  if (!reservation.allowed) {
    return NextResponse.json(
      {
        code: reservation.code,
        error: reservation.error,
        quota: reservation.status,
      },
      { status: reservation.httpStatus, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const cycleId = reservation.status.cycleId!;
  let quotaRefunded = false;

  const refundSafely = async () => {
    if (quotaRefunded) return;
    quotaRefunded = true;
    try {
      await refundContentAnalysisQuota(user.id, cycleId);
    } catch (refundErr) {
      console.error('[POST /api/tools/content-seo-analyzer] Refund failed:', refundErr);
    }
  };

  try {
    const result = await withTimeout(
      Promise.resolve().then(() =>
        analyzeContentSeo({
          title: parsed.data.title ?? null,
          targetKeyword: parsed.data.targetKeyword,
          secondaryKeywords: parsed.data.secondaryKeywords ?? [],
          searchIntent: parsed.data.searchIntent ?? null,
          contentType: parsed.data.contentType,
          contentText: parsed.data.contentText,
        })
      ),
      ANALYSIS_TIMEOUT_MS
    );

    const created = await ContentAnalysisModel.create({
      userId: userOid,
      executionId,
      planAtAnalysis: reservation.plan,
      quotaCycleId: cycleId,
      quotaCharged: true,
      title: parsed.data.title?.trim() || null,
      targetKeyword: parsed.data.targetKeyword,
      secondaryKeywords: parsed.data.secondaryKeywords ?? [],
      searchIntent: parsed.data.searchIntent ?? null,
      contentType: parsed.data.contentType,
      contentText: parsed.data.contentText,
      contentHash: result.contentHash,
      status: 'completed',
      error: null,
      overallScore: result.overallScore,
      scoringFormulaNote: result.scoringFormulaNote,
      categoryScores: result.categoryScores,
      metrics: result.metrics,
      strengths: result.strengths,
      issues: result.issues,
      actionPlan: result.actionPlan,
      suggestions: result.suggestions,
      summary: result.summary,
      aiEnhanced: result.aiEnhanced,
      aiNote: result.aiNote,
    });

    return NextResponse.json(
      {
        analysis: serializeAnalysis(created.toObject()),
        quota: reservation.status,
        duplicateRetry: false,
      },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    // Handle concurrent duplicate-executionId race cleanly (refund extra reservation).
    const code = (error as { code?: number } | null)?.code;
    if (code === 11000) {
      await refundSafely();
      const dupDoc = await ContentAnalysisModel.findOne({ userId: userOid, executionId }).lean();
      if (dupDoc) {
        const refreshedQuota = await getContentAnalysisQuotaStatus(user.id);
        return NextResponse.json(
          {
            analysis: serializeAnalysis(dupDoc),
            quota: refreshedQuota,
            duplicateRetry: true,
          },
          { status: 200, headers: { 'Cache-Control': 'no-store' } }
        );
      }
    }

    await refundSafely();
    console.error('[POST /api/tools/content-seo-analyzer] Analysis failed:', error);
    return NextResponse.json(
      {
        error: 'Content analysis could not be completed. Your quota unit has been refunded.',
        quotaRefunded: true,
      },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
