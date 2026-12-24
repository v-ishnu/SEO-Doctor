import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db/mongoose';
import { buildCsvDocument } from '@/lib/export/csv';
import { CrawlPageModel, type CrawlPageDocument } from '@/lib/models/CrawlPage';
import { ScanModel } from '@/lib/models/Scan';
import { canViewScan } from '@/lib/security/scanAccess';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const { id } = await context.params;
  if (!mongoose.isValidObjectId(id)) {
    return NextResponse.json({ error: 'Invalid scan ID.' }, { status: 400 });
  }

  const scope = new URL(request.url).searchParams.get('scope') === 'issues' ? 'issues' : 'pages';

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
      { error: 'You do not have access to export this scan.' },
      { status: 403, headers: { 'Referrer-Policy': 'no-referrer' } }
    );
  }

  const query: Record<string, unknown> = {
    scanId: new mongoose.Types.ObjectId(id),
  };
  if (scan.activeAttemptId) {
    query.attemptId = scan.activeAttemptId;
  }

  const pages = await CrawlPageModel.find(query).sort({ url: 1 }).lean<CrawlPageDocument[]>();

  let csv: string;
  if (scope === 'issues') {
    const headers = ['severity', 'check_id', 'status', 'url', 'evidence', 'how_to_fix'];
    const rows: Array<Array<unknown>> = [];
    for (const page of pages) {
      for (const check of page.checks ?? []) {
        if (check.status !== 'fail' && check.status !== 'warn') continue;
        rows.push([
          check.severity,
          check.id,
          check.status,
          page.url,
          check.evidence,
          check.howToFix,
        ]);
      }
    }
    csv = buildCsvDocument(headers, rows);
  } else {
    const headers = [
      'url',
      'final_url',
      'status',
      'http_status',
      'page_score',
      'fails',
      'warnings',
      'not_checked',
      'title',
      'meta_description',
      'canonical_url',
      'noindex',
      'in_sitemap',
      'js_render_skipped',
      'depth',
      'error',
    ];
    const rows = pages.map((p) => [
      p.url,
      p.finalUrl ?? '',
      p.status,
      p.httpStatus ?? '',
      p.pageScore ?? '',
      p.issueCounts?.fail ?? 0,
      p.issueCounts?.warn ?? 0,
      p.issueCounts?.notChecked ?? 0,
      p.title ?? '',
      p.metaDescription ?? '',
      p.canonicalUrl ?? '',
      p.isNoindex ? 'true' : 'false',
      p.inSitemap ? 'true' : 'false',
      p.jsRenderSkipped ? 'true' : 'false',
      p.depth ?? '',
      p.error ?? '',
    ]);
    csv = buildCsvDocument(headers, rows);
  }

  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="seo-doctor-${id}-${scope}.csv"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
    },
  });
}
