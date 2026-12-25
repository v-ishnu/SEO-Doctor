import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db/mongoose';
import { ContentAnalysisModel } from '@/lib/models/ContentAnalysis';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { getContentAnalysisQuotaStatus } from '@/lib/services/contentAnalysisQuota';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json(
      { error: 'Please sign in to access saved content analyses.' },
      { status: 401, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const { id } = await context.params;
  if (!mongoose.isValidObjectId(id)) {
    return NextResponse.json({ error: 'Invalid analysis ID.' }, { status: 400 });
  }

  await connectToDatabase();

  const quota = await getContentAnalysisQuotaStatus(user.id);
  if (!quota.eligible) {
    return NextResponse.json(
      {
        code: 'PLAN_NOT_ELIGIBLE',
        error:
          quota.reason ??
          'Content SEO Analyzer is available exclusively on active Pro and Agency plans.',
      },
      { status: 403, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const doc = await ContentAnalysisModel.findById(id).lean();
  if (!doc) {
    return NextResponse.json({ error: 'Analysis not found.' }, { status: 404 });
  }
  if (doc.userId.toString() !== user.id) {
    return NextResponse.json(
      { error: 'You do not have permission to access this content analysis.' },
      { status: 403, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  return NextResponse.json(
    {
      analysis: {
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
      },
      quota,
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const originCheck = isSameOriginRequest(request);
  if (!originCheck.allowed) {
    return NextResponse.json({ error: originCheck.reason }, { status: 403 });
  }

  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Please sign in to delete a content analysis.' }, { status: 401 });
  }

  const { id } = await context.params;
  if (!mongoose.isValidObjectId(id)) {
    return NextResponse.json({ error: 'Invalid analysis ID.' }, { status: 400 });
  }

  await connectToDatabase();
  const doc = await ContentAnalysisModel.findById(id).select({ userId: 1 }).lean();
  if (!doc) {
    return NextResponse.json({ error: 'Analysis not found.' }, { status: 404 });
  }
  if (doc.userId.toString() !== user.id) {
    return NextResponse.json(
      { error: 'You do not have permission to delete this content analysis.' },
      { status: 403 }
    );
  }

  await ContentAnalysisModel.deleteOne({ _id: doc._id, userId: doc.userId });
  return NextResponse.json(
    {
      deleted: true,
      deletedId: id,
      quotaRestored: false,
      message: 'Content analysis deleted. Consumed monthly quota is preserved.',
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}
