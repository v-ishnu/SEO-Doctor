import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { serializeCrawlPageDetail } from '@/lib/api/scanTypes';
import { getSessionUser } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db/mongoose';
import { CrawlPageModel, type CrawlPageDocument } from '@/lib/models/CrawlPage';
import { ScanModel } from '@/lib/models/Scan';
import { canViewScan } from '@/lib/security/scanAccess';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string; pageId: string }> }
): Promise<NextResponse> {
  const { id, pageId } = await context.params;
  if (!mongoose.isValidObjectId(id) || !mongoose.isValidObjectId(pageId)) {
    return NextResponse.json({ error: 'Invalid scan or page ID.' }, { status: 400 });
  }

  const user = await getSessionUser();
  await connectToDatabase();
  const scan = await ScanModel.findById(id)
    .select({ userId: 1, ownerTokenHash: 1, shareEnabled: 1, shareTokenHash: 1 })
    .lean();
  if (!scan) {
    return NextResponse.json({ error: 'Scan not found.' }, { status: 404 });
  }
  if (!canViewScan({ scan, user, request }).allowed) {
    return NextResponse.json(
      { error: 'You do not have access to this page report.' },
      { status: 403, headers: { 'Referrer-Policy': 'no-referrer' } }
    );
  }

  const doc = await CrawlPageModel.findOne({
    _id: new mongoose.Types.ObjectId(pageId),
    scanId: new mongoose.Types.ObjectId(id),
  }).lean<CrawlPageDocument>();

  if (!doc) {
    return NextResponse.json({ error: 'Crawled page not found.' }, { status: 404 });
  }

  return NextResponse.json(serializeCrawlPageDetail(doc), {
    headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
  });
}
