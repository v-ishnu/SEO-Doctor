import { NextRequest, NextResponse } from 'next/server';
import { handlers } from '@/lib/auth';
import { buildCanonicalAuthRequest } from '@/lib/security/authOrigin';
import { isSameOriginRequest } from '@/lib/security/originCheck';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function toCanonicalNextRequest(req: NextRequest): NextRequest {
  const rewritten = buildCanonicalAuthRequest(req, process.env.AUTH_URL);
  return new NextRequest(rewritten.url, rewritten);
}

export async function GET(req: NextRequest) {
  return handlers.GET(toCanonicalNextRequest(req));
}

export async function POST(req: NextRequest) {
  const originCheck = isSameOriginRequest(req, { authUrl: process.env.AUTH_URL });
  if (!originCheck.allowed) {
    return NextResponse.json(
      { error: originCheck.reason ?? 'Cross-origin request blocked.' },
      { status: 403 }
    );
  }
  return handlers.POST(toCanonicalNextRequest(req));
}
