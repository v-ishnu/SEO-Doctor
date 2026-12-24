import mongoose from 'mongoose';
import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db/mongoose';
import { NotificationModel } from '@/lib/models/Notification';
import { isSameOriginRequest } from '@/lib/security/originCheck';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest): Promise<NextResponse> {
  const originCheck = isSameOriginRequest(req);
  if (!originCheck.allowed) {
    return NextResponse.json({ error: originCheck.reason }, { status: 403 });
  }

  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  await connectToDatabase();
  await NotificationModel.updateMany(
    { userId: new mongoose.Types.ObjectId(user.id), read: false },
    { $set: { read: true } }
  );

  return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
}
