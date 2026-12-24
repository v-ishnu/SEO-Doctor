import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { CHECK_METADATA, SEVERITY_ORDER } from '@/lib/checks/metadata';
import { connectToDatabase } from '@/lib/db/mongoose';
import { CrawlPageModel } from '@/lib/models/CrawlPage';
import { ScanModel, type CheckSeverity } from '@/lib/models/Scan';
import { canViewScan } from '@/lib/security/scanAccess';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface GroupedIssueEntry {
  checkId: string;
  label: string;
  source: 'page' | 'site';
  severity: CheckSeverity;
  failCount: number;
  warnCount: number;
  affectedCount: number;
  affectedPages: Array<{
    pageId: string | null;
    url: string;
    status: string;
    evidence: string;
    imagesMissingAlt: string[];
  }>;
}

const MAX_PAGES_PER_ISSUE = 50;

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const { id } = await context.params;
  if (!mongoose.isValidObjectId(id)) {
    return NextResponse.json({ error: 'Invalid scan ID.' }, { status: 400 });
  }

  const user = await getSessionUser();
  await connectToDatabase();
  const scan = await ScanModel.findById(id)
    .select({
      activeAttemptId: 1,
      siteChecks: 1,
      mode: 1,
      userId: 1,
      ownerTokenHash: 1,
      shareEnabled: 1,
      shareTokenHash: 1,
    })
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

  const groups: GroupedIssueEntry[] = [];

  // 1. Site-wide checks
  for (const sc of scan.siteChecks ?? []) {
    if (sc.status !== 'fail' && sc.status !== 'warn') continue;
    groups.push({
      checkId: sc.id,
      label: sc.label,
      source: 'site',
      severity: sc.severity,
      failCount: sc.status === 'fail' ? Math.max(1, sc.affectedCount) : 0,
      warnCount: sc.status === 'warn' ? Math.max(1, sc.affectedCount) : 0,
      affectedCount: sc.affectedCount,
      affectedPages: sc.affectedItems.slice(0, MAX_PAGES_PER_ISSUE).map((item) => ({
        pageId: null,
        url: item.url,
        status: sc.status,
        evidence: item.detail,
        imagesMissingAlt: [],
      })),
    });
  }

  // 2. Aggregated page-level checks across crawl_pages
  const match: Record<string, unknown> = {
    scanId: new mongoose.Types.ObjectId(id),
  };
  if (scan.activeAttemptId) {
    match.attemptId = scan.activeAttemptId;
  }

  const aggregated = await CrawlPageModel.aggregate<{
    _id: { checkId: string; severity: CheckSeverity };
    failCount: number;
    warnCount: number;
    pages: Array<{
      pageId: mongoose.Types.ObjectId;
      url: string;
      status: string;
      evidence: string;
      imagesMissingAlt?: string[];
    }>;
  }>([
    { $match: match },
    { $unwind: '$checks' },
    { $match: { 'checks.status': { $in: ['fail', 'warn'] } } },
    {
      $group: {
        _id: { checkId: '$checks.id', severity: '$checks.severity' },
        failCount: { $sum: { $cond: [{ $eq: ['$checks.status', 'fail'] }, 1, 0] } },
        warnCount: { $sum: { $cond: [{ $eq: ['$checks.status', 'warn'] }, 1, 0] } },
        pages: {
          $push: {
            pageId: '$_id',
            url: '$url',
            status: '$checks.status',
            evidence: '$checks.evidence',
            imagesMissingAlt: '$imagesMissingAlt',
          },
        },
      },
    },
  ]);

  for (const row of aggregated) {
    const checkId = row._id.checkId;
    const meta = CHECK_METADATA[checkId];
    groups.push({
      checkId,
      label: meta?.label ?? checkId,
      source: 'page',
      severity: meta?.severity ?? row._id.severity,
      failCount: row.failCount,
      warnCount: row.warnCount,
      affectedCount: row.failCount + row.warnCount,
      affectedPages: row.pages.slice(0, MAX_PAGES_PER_ISSUE).map((p) => ({
        pageId: p.pageId.toString(),
        url: p.url,
        status: p.status,
        evidence: p.evidence,
        imagesMissingAlt: p.imagesMissingAlt ?? [],
      })),
    });
  }

  groups.sort((a, b) => {
    const sevDiff = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
    if (sevDiff !== 0) return sevDiff;
    return b.affectedCount - a.affectedCount;
  });

  return NextResponse.json(
    { groups },
    { headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } }
  );
}
