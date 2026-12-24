import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db/mongoose';
import { ScanModel } from '@/lib/models/Scan';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<NextResponse> {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Please sign in to view your scan history.' }, { status: 401 });
  }

  const url = new URL(request.url);
  const page = Math.max(1, Number.parseInt(url.searchParams.get('page') ?? '1', 10) || 1);
  const pageSize = Math.min(50, Math.max(1, Number.parseInt(url.searchParams.get('pageSize') ?? '20', 10) || 20));
  const skip = (page - 1) * pageSize;

  await connectToDatabase();
  const filter = { userId: new mongoose.Types.ObjectId(user.id) };

  const [total, scans] = await Promise.all([
    ScanModel.countDocuments(filter),
    ScanModel.find(filter)
      .select({
        normalizedUrl: 1,
        finalUrl: 1,
        mode: 1,
        crawlStrategy: 1,
        pageLimit: 1,
        planAtScan: 1,
        status: 1,
        overallScore: 1,
        siteHealthScore: 1,
        crawlSummary: 1,
        crawlProgress: 1,
        shareEnabled: 1,
        createdAt: 1,
      })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(pageSize)
      .lean(),
  ]);

  return NextResponse.json(
    {
      items: scans.map((s) => ({
        id: s._id.toString(),
        url: s.finalUrl ?? s.normalizedUrl,
        mode: s.mode ?? 'single',
        crawlStrategy: s.crawlStrategy ?? 'links',
        pageLimit: s.pageLimit ?? null,
        planAtScan: s.planAtScan ?? null,
        status: s.status,
        score: s.mode === 'single' ? s.overallScore : s.siteHealthScore,
        pagesChecked: s.crawlSummary?.totalPages ?? s.crawlProgress?.pagesCrawled ?? (s.mode === 'single' ? 1 : 0),
        pagesDiscovered:
          s.crawlSummary?.pagesDiscovered ?? s.crawlProgress?.pagesDiscovered ?? (s.mode === 'single' ? 1 : 0),
        pagesLeftOut: s.crawlSummary?.pagesLeftOut ?? 0,
        isPartial: Boolean(s.crawlSummary?.isPartial),
        shareEnabled: Boolean(s.shareEnabled),
        createdAt: s.createdAt.toISOString(),
      })),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
