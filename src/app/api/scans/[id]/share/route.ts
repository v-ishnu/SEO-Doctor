import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db/mongoose';
import { ScanModel } from '@/lib/models/Scan';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import {
  checkOwnerManageAccess,
  generateShareToken,
  hashShareToken,
} from '@/lib/security/scanAccess';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const { id } = await context.params;
  if (!mongoose.isValidObjectId(id)) {
    return NextResponse.json({ error: 'Invalid scan ID.' }, { status: 400 });
  }

  const user = await getSessionUser();
  if (user) {
    const originCheck = isSameOriginRequest(request);
    if (!originCheck.allowed) {
      return NextResponse.json({ error: originCheck.reason }, { status: 403 });
    }
  }

  await connectToDatabase();
  const scan = await ScanModel.findById(id);
  if (!scan) {
    return NextResponse.json({ error: 'Scan not found.' }, { status: 404 });
  }

  const access = checkOwnerManageAccess({ scan, user, request });
  if (!access.allowed) {
    return NextResponse.json({ error: access.error }, { status: access.status });
  }

  if (!scan.userId) {
    return NextResponse.json(
      { error: 'Legacy guest scans are already viewable by direct URL.' },
      { status: 400 }
    );
  }

  const rawToken = generateShareToken();
  scan.shareEnabled = true;
  scan.shareTokenHash = hashShareToken(rawToken);
  await scan.save();

  const sharePath = `/scans/${scan._id.toString()}?share=${encodeURIComponent(rawToken)}`;

  return NextResponse.json(
    {
      shareEnabled: true,
      shareToken: rawToken,
      sharePath,
    },
    {
      headers: {
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
      },
    }
  );
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const { id } = await context.params;
  if (!mongoose.isValidObjectId(id)) {
    return NextResponse.json({ error: 'Invalid scan ID.' }, { status: 400 });
  }

  const user = await getSessionUser();
  if (user) {
    const originCheck = isSameOriginRequest(request);
    if (!originCheck.allowed) {
      return NextResponse.json({ error: originCheck.reason }, { status: 403 });
    }
  }

  await connectToDatabase();
  const scan = await ScanModel.findById(id);
  if (!scan) {
    return NextResponse.json({ error: 'Scan not found.' }, { status: 404 });
  }

  const access = checkOwnerManageAccess({ scan, user, request });
  if (!access.allowed) {
    return NextResponse.json({ error: access.error }, { status: access.status });
  }

  scan.shareEnabled = false;
  scan.shareTokenHash = null;
  await scan.save();

  return NextResponse.json(
    { shareEnabled: false },
    {
      headers: {
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
      },
    }
  );
}
