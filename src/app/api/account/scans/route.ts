import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db/mongoose';
import { ScanModel } from '@/lib/models/Scan';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_STATUSES = new Set(['queued', 'running', 'completed', 'failed', 'cancelled']);

function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function GET(request: Request): Promise<NextResponse> {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Please sign in to view your scan history.' }, { status: 401 });
  }

  const url = new URL(request.url);
  const page = Math.max(1, Number.parseInt(url.searchParams.get('page') ?? '1', 10) || 1);
  const pageSize = Math.min(50, Math.max(1, Number.parseInt(url.searchParams.get('pageSize') ?? '20', 10) || 20));
  const search = url.searchParams.get('q')?.trim() ?? '';
  const statusParam = url.searchParams.get('status')?.trim().toLowerCase() ?? 'all';
  const sortParam = url.searchParams.get('sort')?.trim().toLowerCase() ?? 'newest';
  const skip = (page - 1) * pageSize;

  await connectToDatabase();
  const filter: Record<string, unknown> = {
    userId: new mongoose.Types.ObjectId(user.id),
  };

  if (VALID_STATUSES.has(statusParam)) {
    filter.status = statusParam;
  }
  if (search) {
    const safe = escapeRegex(search);
    filter.$or = [
      { normalizedUrl: { $regex: safe, $options: 'i' } },
      { finalUrl: { $regex: safe, $options: 'i' } },
    ];
  }

  const sortOrder: 1 | -1 = sortParam === 'oldest' ? 1 : -1;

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
        checks: 1,
        shareEnabled: 1,
        executionCount: 1,
        lastScannedAt: 1,
        completedAt: 1,
        error: 1,
        createdAt: 1,
        updatedAt: 1,
      })
      .sort({ lastScannedAt: sortOrder, createdAt: sortOrder })
      .skip(skip)
      .limit(pageSize)
      .lean(),
  ]);

  return NextResponse.json(
    {
      items: scans.map((s) => {
        const failCount = (s.checks ?? []).filter((c) => c.status === 'fail').length;
        const warnCount = (s.checks ?? []).filter((c) => c.status === 'warn').length;
        const isTerminal =
          s.status === 'completed' || s.status === 'failed' || s.status === 'cancelled';

        const summaryText =
          s.status === 'failed'
            ? s.error ?? 'Scan failed'
            : s.mode === 'single'
              ? `${failCount} fail · ${warnCount} warn`
              : s.crawlSummary
                ? `${s.crawlSummary.totalPages} checked · ${s.crawlSummary.brokenInternalLinks} broken links`
                : s.crawlProgress
                  ? `${s.crawlProgress.pagesCrawled} / ${s.crawlProgress.pagesDiscovered} pages`
                  : 'Queued';

        return {
          id: s._id.toString(),
          url: s.finalUrl ?? s.normalizedUrl,
          mode: s.mode ?? 'single',
          crawlStrategy: s.crawlStrategy ?? 'links',
          pageLimit: s.pageLimit ?? null,
          planAtScan: s.planAtScan ?? null,
          status: s.status,
          score: s.mode === 'single' ? s.overallScore : s.siteHealthScore,
          pagesChecked:
            s.crawlSummary?.totalPages ??
            s.crawlProgress?.pagesCrawled ??
            (s.mode === 'single' ? 1 : 0),
          pagesDiscovered:
            s.crawlSummary?.pagesDiscovered ??
            s.crawlProgress?.pagesDiscovered ??
            (s.mode === 'single' ? 1 : 0),
          pagesLeftOut: s.crawlSummary?.pagesLeftOut ?? 0,
          isPartial: Boolean(s.crawlSummary?.isPartial),
          shareEnabled: Boolean(s.shareEnabled),
          executionCount: s.executionCount ?? 1,
          summary: summaryText,
          createdAt: s.createdAt.toISOString(),
          firstScannedAt: s.createdAt.toISOString(),
          lastScannedAt: (s.lastScannedAt ?? s.createdAt).toISOString(),
          completedAt: s.completedAt
            ? s.completedAt.toISOString()
            : isTerminal && s.updatedAt
              ? s.updatedAt.toISOString()
              : null,
        };
      }),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
