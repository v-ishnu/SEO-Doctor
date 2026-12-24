import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionUser } from '@/lib/auth';
import { getEnv, isRateLimitDisabled } from '@/lib/env';
import { ClientIpResolutionError, getHashedClientKey } from '@/lib/security/clientIp';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { checkRateLimit } from '@/lib/security/rateLimiter';
import { buildQuotaClientKey } from '@/lib/security/scanAccess';
import {
  resolveAndValidateHost,
  UrlValidationError,
  validateAndNormalizeUrl,
} from '@/lib/security/urlValidator';
import {
  INTERACTIVE_TOOL_SLUGS,
  runFocusedTool,
  type InteractiveToolSlug,
} from '@/lib/services/toolRunner';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const RunToolSchema = z.object({
  tool: z.enum(INTERACTIVE_TOOL_SLUGS),
  url: z.string().trim().min(1, 'Please enter a website URL.').max(2048),
});

export async function POST(request: NextRequest): Promise<NextResponse> {
  const originCheck = isSameOriginRequest(request);
  if (!originCheck.allowed) {
    return NextResponse.json({ error: originCheck.reason }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = RunToolSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid tool request.' },
      { status: 400 }
    );
  }

  const tool: InteractiveToolSlug = parsed.data.tool;
  const user = await getSessionUser();

  // Core Web Vitals is restricted to signed-in users only (no guest API quota usage).
  if (tool === 'core-web-vitals-checker' && !user) {
    return NextResponse.json(
      {
        error: 'Please sign in with Google to run Core Web Vitals checks (CrUX & PageSpeed Insights).',
        code: 'AUTH_REQUIRED',
      },
      { status: 401 }
    );
  }

  let hashedIpKey = 'unknown';
  try {
    hashedIpKey = getHashedClientKey(request);
  } catch (error) {
    if (error instanceof ClientIpResolutionError) {
      return NextResponse.json(
        { error: 'Client IP verification is unavailable. Start the app via the custom server.' },
        { status: 500 }
      );
    }
    throw error;
  }

  const env = getEnv();
  const clientKey = buildQuotaClientKey(user, hashedIpKey);

  // Reuse existing Redis rate limiter (zero separate quota system; monthly scan quota untouched).
  if (!isRateLimitDisabled()) {
    const rateConfig =
      tool === 'core-web-vitals-checker'
        ? {
            bucket: 'vitals',
            limit: env.RATE_LIMIT_MAX_VITALS,
            windowSeconds: env.RATE_LIMIT_VITALS_WINDOW_SECONDS,
          }
        : tool === 'broken-link-checker'
          ? {
              bucket: 'tool-broken-links',
              limit: user ? 25 : 10,
              windowSeconds: 3600,
            }
          : {
              bucket: 'tool-single-check',
              limit: user ? 60 : 30,
              windowSeconds: 3600,
            };

    try {
      const rate = await checkRateLimit({
        bucket: rateConfig.bucket,
        clientKey,
        limit: rateConfig.limit,
        windowSeconds: rateConfig.windowSeconds,
      });

      if (!rate.allowed) {
        return NextResponse.json(
          {
            error: `Rate limit exceeded for this tool (${rate.limit}/hour). Please wait before running another check.`,
            code: 'RATE_LIMITED',
          },
          {
            status: 429,
            headers: {
              'Retry-After': String(rate.retryAfterSeconds),
              'X-RateLimit-Limit': String(rate.limit),
              'X-RateLimit-Remaining': String(rate.remaining),
            },
          }
        );
      }
    } catch {
      return NextResponse.json(
        { error: 'Rate limit service is temporarily unavailable.' },
        { status: 503 }
      );
    }
  }

  // Strict URL & DNS/SSRF validation before any outbound request.
  let normalizedUrl: string;
  try {
    const parsedUrl = validateAndNormalizeUrl(parsed.data.url);
    await resolveAndValidateHost(parsedUrl.hostname);
    normalizedUrl = parsedUrl.toString();
  } catch (error) {
    if (error instanceof UrlValidationError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: 400 });
    }
    return NextResponse.json({ error: 'Unable to validate URL.' }, { status: 400 });
  }

  // Stricter link-check cap for guests on Broken Link Checker.
  const maxBrokenLinkChecks =
    tool === 'broken-link-checker'
      ? user
        ? env.MAX_BROKEN_LINK_CHECKS
        : Math.min(10, env.MAX_BROKEN_LINK_CHECKS)
      : undefined;

  try {
    const result = await runFocusedTool({
      tool,
      normalizedUrl,
      maxBrokenLinkChecks,
    });
    return NextResponse.json(result, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    console.error(`[POST /api/tools/run] Tool ${tool} failed:`, error);
    return NextResponse.json(
      { error: 'Could not complete tool check right now.' },
      { status: 502 }
    );
  }
}
