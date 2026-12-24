import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { serializeCrawlPageSummary } from '@/lib/api/scanTypes';
import { getSessionUser } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db/mongoose';
import { CrawlPageModel, type CrawlPageDocument } from '@/lib/models/CrawlPage';
import { ScanModel } from '@/lib/models/Scan';
import { canViewScan } from '@/lib/security/scanAccess';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function escapeRegexLiteral(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const ALLOWED_SORT_FIELDS: Record<string, string> = {
  url: 'url',
  httpStatus: 'httpStatus',
  pageScore: 'pageScore',
  issueCount: 'issueCounts.total',
  title: 'title',
  depth: 'depth',
};

const ALLOWED_STATUSES = new Set(['ok', 'redirect', 'failed', 'robots_blocked', 'unverifiable']);

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const { id } = await context.params;
  if (!mongoose.isValidObjectId(id)) {
    return NextResponse.json({ error: 'Invalid scan ID.' }, { status: 400 });
  }

  const url = new URL(request.url);
  const page = Math.max(1, Number.parseInt(url.searchParams.get('page') ?? '1', 10) || 1);
  const rawPageSize = Number.parseInt(url.searchParams.get('pageSize') ?? '25', 10) || 25;
  const pageSize = Math.min(100, Math.max(1, rawPageSize));
  const search = (url.searchParams.get('search') ?? '').trim().slice(0, 200);
  const statusFilter = (url.searchParams.get('status') ?? '').trim();
  const extraFilter = (url.searchParams.get('filter') ?? '').trim();
  const sortByParam = (url.searchParams.get('sortBy') ?? 'issueCount').trim();
  const sortDirParam = (url.searchParams.get('sortDir') ?? 'desc').trim().toLowerCase();

  const sortField = ALLOWED_SORT_FIELDS[sortByParam] ?? 'issueCounts.total';
  const sortDirection: 1 | -1 = sortDirParam === 'asc' ? 1 : -1;

  const user = await getSessionUser();
  await connectToDatabase();
  const scan = await ScanModel.findById(id)
    .select({ activeAttemptId: 1, userId: 1, ownerTokenHash: 1, shareEnabled: 1, shareTokenHash: 1 })
    .lean();
  if (!scan) {
    return NextResponse.json({ error: 'Scan not found.' }, { status: 404 });
  }
  if (!canViewScan({ scan, user, request }).allowed) {
    return NextResponse.json(
      { error: 'You do not have access to this scan.' },
      { status: 403, headers: { 'Referrer-Policy': 'no-referrer' } }
    );
  }

  const query: Record<string, unknown> = {
    scanId: new mongoose.Types.ObjectId(id),
  };
  if (scan.activeAttemptId) {
    query.attemptId = scan.activeAttemptId;
  }

  if (statusFilter && ALLOWED_STATUSES.has(statusFilter)) {
    query.status = statusFilter;
  }

  if (search) {
    const escaped = escapeRegexLiteral(search);
    const regex = new RegExp(escaped, 'i');
    query.$or = [{ url: regex }, { title: regex }];
  }

  switch (extraFilter) {
    case 'has_issues':
      query['issueCounts.total'] = { $gt: 0 };
      break;
    case 'fails_only':
      query['issueCounts.fail'] = { $gt: 0 };
      break;
    case 'warnings_only':
      query['issueCounts.warn'] = { $gt: 0 };
      break;
    case 'noindex':
      query.isNoindex = true;
      break;
    case 'in_sitemap':
      query.inSitemap = true;
      break;
    case 'orphan':
      query.inSitemap = true;
      query.inboundLinks = { $size: 0 };
      query.discoveredFrom = { $nin: ['seed', 'internal_link'] };
      break;
    case 'js_skipped':
      query.jsRenderSkipped = true;
      break;
    default:
      break;
  }

  const skip = (page - 1) * pageSize;
  const [total, docs] = await Promise.all([
    CrawlPageModel.countDocuments(query),
    CrawlPageModel.find(query)
      .sort({ [sortField]: sortDirection, _id: 1 })
      .skip(skip)
      .limit(pageSize)
      .lean<CrawlPageDocument[]>(),
  ]);

  return NextResponse.json(
    {
      items: docs.map(serializeCrawlPageSummary),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
    { headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } }
  );
}
