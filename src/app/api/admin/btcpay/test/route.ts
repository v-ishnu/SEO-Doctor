import { NextRequest, NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/db/mongoose';
import { requireAdminUser } from '@/lib/security/adminAuth';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { resolveBtcpayConfig } from '@/lib/services/paymentConfig';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Tests connectivity to the configured BTCPay Server store without exposing the API key.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const originCheck = isSameOriginRequest(req);
  if (!originCheck.allowed) {
    return NextResponse.json({ error: originCheck.reason }, { status: 403 });
  }

  const auth = await requireAdminUser();
  if (!auth.ok) return auth.response;

  await connectToDatabase();
  const resolved = await resolveBtcpayConfig();
  if (!resolved.config) {
    return NextResponse.json(
      { ok: false, error: 'BTCPay Server is disabled or missing URL, Store ID, or API key.' },
      { status: 400 }
    );
  }

  const cfg = resolved.config;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(cfg.timeoutMs, 10_000));
  try {
    const res = await fetch(
      `${cfg.baseUrl}/api/v1/stores/${encodeURIComponent(cfg.storeId)}/invoices?take=1`,
      {
        method: 'GET',
        signal: controller.signal,
        headers: {
          Authorization: `token ${cfg.apiKey}`,
          'Content-Type': 'application/json',
        },
      }
    );
    if (!res.ok) {
      return NextResponse.json(
        {
          ok: false,
          status: res.status,
          error: `BTCPay Server returned HTTP ${res.status}. Verify Store ID and API key permissions.`,
        },
        { status: 502 }
      );
    }
    return NextResponse.json({
      ok: true,
      network: cfg.network,
      source: resolved.source,
      message: `Connected successfully to BTCPay Server (${cfg.network}).`,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? `Connection failed: ${err.message}`
            : 'Could not reach BTCPay Server.',
      },
      { status: 502 }
    );
  } finally {
    clearTimeout(timer);
  }
}
