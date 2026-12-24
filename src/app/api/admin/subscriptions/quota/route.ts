import mongoose from 'mongoose';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { connectToDatabase } from '@/lib/db/mongoose';
import { UserModel } from '@/lib/models/User';
import { requireAdminUser } from '@/lib/security/adminAuth';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { adjustUserCurrentQuota } from '@/lib/services/quotaAllocations';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const AdjustQuotaSchema = z.object({
  userId: z.string().trim().min(1),
  siteScansDelta: z.number().int().min(-10000).max(10000).default(0),
  aiSuggestionsDelta: z.number().int().min(-10000).max(10000).default(0),
  reason: z.string().trim().min(3).max(500),
  idempotencyKey: z.string().trim().max(120).optional(),
});

/**
 * Admin-only manual quota adjustment for the user's active billing cycle.
 * Strictly idempotent via `idempotencyKey`, logged in `quota_allocations` & `admin_audit_logs`.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const originCheck = isSameOriginRequest(req);
  if (!originCheck.allowed) {
    return NextResponse.json({ error: originCheck.reason }, { status: 403 });
  }

  const auth = await requireAdminUser();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const parsed = AdjustQuotaSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid quota adjustment payload.' },
      { status: 400 }
    );
  }

  if (parsed.data.siteScansDelta === 0 && parsed.data.aiSuggestionsDelta === 0) {
    return NextResponse.json(
      { error: 'Provide a non-zero delta for site scans or AI suggestions.' },
      { status: 400 }
    );
  }

  if (!mongoose.Types.ObjectId.isValid(parsed.data.userId)) {
    return NextResponse.json({ error: 'Invalid user ID.' }, { status: 400 });
  }

  await connectToDatabase();
  const exists = await UserModel.exists({ _id: new mongoose.Types.ObjectId(parsed.data.userId) });
  if (!exists) {
    return NextResponse.json({ error: 'User not found.' }, { status: 404 });
  }

  try {
    const result = await adjustUserCurrentQuota({
      userId: parsed.data.userId,
      siteScansDelta: parsed.data.siteScansDelta,
      aiSuggestionsDelta: parsed.data.aiSuggestionsDelta,
      reason: parsed.data.reason,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      idempotencyKey: parsed.data.idempotencyKey ?? null,
    });

    return NextResponse.json(
      {
        ...result,
        message: result.duplicate
          ? 'Duplicate quota adjustment ignored safely.'
          : 'Quota adjusted and logged to audit history.',
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Could not adjust quota.' },
      { status: 400 }
    );
  }
}
