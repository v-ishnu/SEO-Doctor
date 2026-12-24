import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionUser, type AuthenticatedUser } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db/mongoose';
import { getEnv, isRateLimitDisabled } from '@/lib/env';
import { CrawlPageModel, type CrawlPageDocument } from '@/lib/models/CrawlPage';
import { FixSuggestionModel, type TargetStack } from '@/lib/models/FixSuggestion';
import { ScanModel, type CheckResultDoc } from '@/lib/models/Scan';
import { getPlanLimits } from '@/lib/plans';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { checkRateLimit } from '@/lib/security/rateLimiter';
import { checkSignedInPremiumAccess } from '@/lib/security/scanAccess';
import { fetchSafeImageForLlm, ImageFetchError, type FetchedImageInlineData } from '@/lib/services/imageFetch';
import {
  getLlmProvider,
  LlmServiceError,
  type LlmProvider,
} from '@/lib/services/llm';
import {
  createRedisLlmQuotaStore,
  type LlmQuotaStore,
  type QuotaRejectReason,
} from '@/lib/services/llmQuota';
import { resolveUserQuotaContext } from '@/lib/services/quotaAllocations';
import {
  mongoUsageQuotaStore,
  reserveMonthlyQuota,
  type UsageQuotaStore,
} from '@/lib/services/usageQuota';

const CACHE_TTL_MS = 30 * 24 * 3600 * 1000;

export const suggestFixBodySchema = z.object({
  checkId: z.string().trim().min(1).max(64),
  stack: z.enum(['wordpress', 'nextjs', 'html']).default('html'),
  imageUrl: z.string().trim().max(2048).optional(),
});

function computePromptHash(parts: {
  url: string;
  checkId: string;
  stack: TargetStack;
  model: string;
  evidence: string;
  pageSnippet: string;
  imageUrl: string | null;
}): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(parts))
    .digest('hex');
}

function estimateReservedTokens(params: {
  evidence: string;
  pageSnippet: string;
  hasImage: boolean;
  maxOutputTokens: number;
}): number {
  const inputChars = params.evidence.length + params.pageSnippet.length + 700;
  const estInputTokens = Math.ceil(inputChars / 3);
  const estImageTokens = params.hasImage ? 1200 : 0;
  return estInputTokens + estImageTokens + params.maxOutputTokens;
}

function quotaRejectMessage(reason: QuotaRejectReason): string {
  switch (reason) {
    case 'client_daily_requests':
      return 'Daily AI fix-suggestion request limit reached for your client. Try again tomorrow (UTC).';
    case 'client_daily_tokens':
      return 'Daily AI token limit reached for your client. Try again tomorrow (UTC).';
    case 'global_daily_tokens':
      return 'Global daily AI token budget has been reached. Try again tomorrow (UTC).';
  }
}

export async function handleSuggestFix(params: {
  request: Request;
  scanId: string;
  pageId: string | null;
  deps?: {
    user?: AuthenticatedUser | null;
    provider?: LlmProvider;
    quotaStore?: LlmQuotaStore;
    monthlyQuotaStore?: UsageQuotaStore;
    imageFetcher?: (url: string) => Promise<FetchedImageInlineData>;
  };
}): Promise<NextResponse> {
  const { request, scanId, pageId } = params;

  if (!mongoose.isValidObjectId(scanId)) {
    return NextResponse.json({ error: 'Invalid scan ID.' }, { status: 400 });
  }
  if (pageId !== null && !mongoose.isValidObjectId(pageId)) {
    return NextResponse.json({ error: 'Invalid page ID.' }, { status: 400 });
  }

  // Requirement #1: Guests cannot use AI suggestions, including on legacy scans.
  const user =
    params.deps?.user !== undefined ? params.deps.user : await getSessionUser();
  if (!user) {
    return NextResponse.json(
      { error: 'Please sign in with Google to request AI fix suggestions.' },
      { status: 401 }
    );
  }

  // Requirement #3: Check Origin header on cookie-authenticated POST.
  const originCheck = isSameOriginRequest(request);
  if (!originCheck.allowed) {
    return NextResponse.json({ error: originCheck.reason }, { status: 403 });
  }

  const env = getEnv();
  // Requirement #2: Key rate limits and daily AI caps by userId for signed-in users.
  const clientKey = `user:${user.id}`;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = suggestFixBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid request payload.' },
      { status: 400 }
    );
  }

  const { checkId, stack, imageUrl: requestedImageUrl } = parsed.data;

  await connectToDatabase();
  const scan = await ScanModel.findById(scanId).lean();
  if (!scan) {
    return NextResponse.json({ error: 'Scan not found.' }, { status: 404 });
  }

  const access = checkSignedInPremiumAccess({ scan, user, request });
  if (!access.allowed) {
    return NextResponse.json({ error: access.error }, { status: access.status });
  }

  let targetUrl = scan.finalUrl ?? scan.normalizedUrl;
  let checks: CheckResultDoc[] = scan.checks ?? [];
  let pageSnippet = scan.pageSnippet ?? '';
  let imagesMissingAlt: string[] = scan.imagesMissingAlt ?? [];
  let pageIdKey = 'root';

  if (pageId !== null) {
    const pageDoc = await CrawlPageModel.findOne({
      _id: new mongoose.Types.ObjectId(pageId),
      scanId: new mongoose.Types.ObjectId(scanId),
    }).lean<CrawlPageDocument>();
    if (!pageDoc) {
      return NextResponse.json({ error: 'Crawled page not found.' }, { status: 404 });
    }
    pageIdKey = pageDoc._id.toString();
    targetUrl = pageDoc.finalUrl ?? pageDoc.url;
    checks = pageDoc.checks ?? [];
    imagesMissingAlt = pageDoc.imagesMissingAlt ?? [];
    pageSnippet =
      pageDoc.pageSnippet ??
      [
        pageDoc.title ? `Title: ${pageDoc.title}` : '',
        pageDoc.metaDescription ? `Meta description: ${pageDoc.metaDescription}` : '',
        pageDoc.canonicalUrl ? `Canonical: ${pageDoc.canonicalUrl}` : '',
      ]
        .filter(Boolean)
        .join('\n');
  } else if (!pageSnippet) {
    pageSnippet = `URL: ${targetUrl}`;
  }

  const targetCheck = checks.find((c) => c.id === checkId);
  if (!targetCheck) {
    return NextResponse.json({ error: `Check "${checkId}" was not found on this page.` }, { status: 404 });
  }

  if (targetCheck.status !== 'fail' && targetCheck.status !== 'warn') {
    return NextResponse.json(
      { error: 'AI fix suggestions are only available for failing or warning checks.' },
      { status: 400 }
    );
  }

  // For image-alt, require an audited image URL from this page so the endpoint
  // cannot be abused as an arbitrary image proxy and Gemini always sees the image.
  let chosenImageUrl: string | null = null;
  if (checkId === 'image-alt') {
    if (imagesMissingAlt.length === 0) {
      return NextResponse.json(
        {
          error:
            'No fetchable image URL was captured for this audit. Rescan the page to collect missing-alt image URLs before requesting alt text.',
        },
        { status: 422 }
      );
    }
    if (requestedImageUrl) {
      if (!imagesMissingAlt.includes(requestedImageUrl)) {
        return NextResponse.json(
          { error: 'Requested image URL is not in the audited missing-alt image list for this page.' },
          { status: 400 }
        );
      }
      chosenImageUrl = requestedImageUrl;
    } else {
      chosenImageUrl = imagesMissingAlt[0] ?? null;
    }
  }

  const modelName = env.LLM_PROVIDER === 'gemini' ? env.GEMINI_MODEL : 'mock';
  const truncatedSnippet = pageSnippet.slice(0, env.LLM_MAX_INPUT_CHARS);
  const promptHash = computePromptHash({
    url: targetUrl,
    checkId,
    stack,
    model: modelName,
    evidence: targetCheck.evidence,
    pageSnippet: truncatedSnippet,
    imageUrl: chosenImageUrl,
  });

  // Check cache BEFORE rate limits or quota reservation (zero spend on cache hits!).
  const cached = await FixSuggestionModel.findOne({
    scanId: new mongoose.Types.ObjectId(scanId),
    pageIdKey,
    checkId,
    stack,
    promptHash,
  }).lean();

  if (cached) {
    return NextResponse.json({
      cached: true,
      provider: cached.provider,
      model: cached.model,
      suggestion: cached.summary,
      suggestedText: cached.suggestedText,
      exampleCode: cached.exampleCode,
      steps: cached.steps,
      warnings: cached.warnings,
      removedFields: cached.removedFields,
      usage: cached.usage,
      imageUrl: chosenImageUrl,
      createdAt: cached.createdAt.toISOString(),
    });
  }

  // Per-client burst rate limit (honors DISABLE_RATE_LIMIT in explicit dev only).
  if (!isRateLimitDisabled()) {
    const rate = await checkRateLimit({
      bucket: 'llm-suggest',
      clientKey,
      limit: env.RATE_LIMIT_MAX_LLM_SUGGESTIONS,
      windowSeconds: env.RATE_LIMIT_LLM_WINDOW_SECONDS,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'AI suggestion rate limit exceeded. Please wait before trying again.' },
        { status: 429, headers: { 'Retry-After': String(rate.retryAfterSeconds) } }
      );
    }
  }

  // Fetch the actual image via safeFetch BEFORE reserving quota or calling Gemini.
  let inlineImage: FetchedImageInlineData | null = null;
  if (checkId === 'image-alt' && chosenImageUrl) {
    try {
      inlineImage = params.deps?.imageFetcher
        ? await params.deps.imageFetcher(chosenImageUrl)
        : await fetchSafeImageForLlm(chosenImageUrl, {
            maxBytes: env.LLM_MAX_IMAGE_BYTES,
            timeoutMs: Math.min(env.FETCH_TIMEOUT_MS, 8000),
            userAgent: env.SCAN_USER_AGENT,
          });
    } catch (error) {
      const msg =
        error instanceof ImageFetchError
          ? error.message
          : 'Could not fetch the image for alt-text generation.';
      return NextResponse.json(
        { error: `Alt text was not suggested because the image could not be fetched: ${msg}` },
        { status: 422 }
      );
    }
  }

  // Atomically reserve AI suggestion quota BEFORE calling Gemini (using live DB cycle when not mocked).
  const monthlyStore = params.deps?.monthlyQuotaStore ?? mongoUsageQuotaStore;
  const liveQuotaContext = params.deps?.monthlyQuotaStore
    ? undefined
    : await resolveUserQuotaContext(user.id);
  const planLimits = liveQuotaContext
    ? {
        plan: liveQuotaContext.plan,
        label: liveQuotaContext.planLabel,
        maxPagesPerScan: liveQuotaContext.maxPagesPerScan,
        siteScansLimit: liveQuotaContext.siteScansLimit,
        siteScansWindow: liveQuotaContext.siteScansWindow,
        aiSuggestionsPerMonth: liveQuotaContext.aiSuggestionsLimit,
      }
    : getPlanLimits(user.plan, env);
  const monthlyReservation = await reserveMonthlyQuota({
    userId: user.id,
    plan: planLimits.plan,
    metric: 'aiSuggestionsUsed',
    store: monthlyStore,
    limitsOverride: planLimits,
    quotaContext: liveQuotaContext,
  });

  if (!monthlyReservation.allowed) {
    return NextResponse.json(
      {
        error: `Monthly AI suggestion limit reached (${monthlyReservation.limit}/${monthlyReservation.limit} used on ${planLimits.label} plan). Resets on ${monthlyReservation.resetAt.slice(0, 10)} (UTC).`,
        code: 'PLAN_QUOTA_EXCEEDED',
        remaining: 0,
        limit: monthlyReservation.limit,
        resetAt: monthlyReservation.resetAt,
      },
      { status: 429 }
    );
  }

  const refundMonthly = async () => {
    try {
      await monthlyStore.refund({
        userId: user.id,
        period: monthlyReservation.period,
        metric: 'aiSuggestionsUsed',
      });
    } catch {
      // Ignore transient refund error
    }
  };

  // Atomically reserve daily request + token quota BEFORE calling Gemini (keyed by userId + global cap).
  const quotaStore = params.deps?.quotaStore ?? createRedisLlmQuotaStore();
  const reservedTokens = estimateReservedTokens({
    evidence: targetCheck.evidence,
    pageSnippet: truncatedSnippet,
    hasImage: inlineImage !== null,
    maxOutputTokens: env.LLM_MAX_OUTPUT_TOKENS,
  });

  const reservation = await quotaStore.reserve({
    clientKey,
    reservedTokens,
    maxClientRequests: env.LLM_DAILY_MAX_REQUESTS_PER_CLIENT,
    maxClientTokens: env.LLM_DAILY_MAX_TOKENS_PER_CLIENT,
    maxGlobalTokens: env.LLM_DAILY_MAX_TOKENS_GLOBAL,
  });

  if (!reservation.allowed) {
    await refundMonthly();
    return NextResponse.json(
      { error: quotaRejectMessage(reservation.reason), reason: reservation.reason },
      { status: 429 }
    );
  }

  const provider = params.deps?.provider ?? getLlmProvider();
  try {
    const result = await provider.suggestFix({
      url: targetUrl,
      checkId,
      evidence: targetCheck.evidence,
      pageSnippet: truncatedSnippet,
      targetStack: stack,
      image: inlineImage,
    });

    // Adjust reservation to exact billed tokens (includes thoughtsTokenCount!).
    await reservation.adjust(result.usage.totalTokens, false);

    // Cache validated suggestion (30-day TTL).
    const now = new Date();
    const expiresAt = new Date(now.getTime() + CACHE_TTL_MS);
    await FixSuggestionModel.findOneAndUpdate(
      {
        scanId: new mongoose.Types.ObjectId(scanId),
        pageIdKey,
        checkId,
        stack,
        promptHash,
      },
      {
        $set: {
          provider: result.provider,
          model: result.model,
          summary: result.suggestion,
          suggestedText: result.suggestedText,
          exampleCode: result.exampleCode,
          steps: result.steps,
          warnings: result.warnings,
          removedFields: result.removedFields,
          usage: result.usage,
          expiresAt,
        },
      },
      { upsert: true, new: true }
    );

    return NextResponse.json({
      cached: false,
      provider: result.provider,
      model: result.model,
      suggestion: result.suggestion,
      suggestedText: result.suggestedText,
      exampleCode: result.exampleCode,
      steps: result.steps,
      warnings: result.warnings,
      removedFields: result.removedFields,
      usage: result.usage,
      imageUrl: chosenImageUrl,
      remainingAiSuggestions: monthlyReservation.remaining,
      createdAt: now.toISOString(),
    });
  } catch (error) {
    await refundMonthly();
    if (error instanceof LlmServiceError) {
      if (error.usage && error.usage.totalTokens > 0) {
        // Bill actual tokens consumed (including thinking tokens on truncated/invalid outputs).
        await reservation.adjust(error.usage.totalTokens, false);
      } else {
        await reservation.refund();
      }

      if (error.code === 'NOT_CONFIGURED') {
        return NextResponse.json({ error: error.message }, { status: 503 });
      }
      if (error.code === 'QUOTA_EXCEEDED') {
        const headers: Record<string, string> = {};
        if (error.retryAfterSeconds !== null) {
          headers['Retry-After'] = String(error.retryAfterSeconds);
        }
        return NextResponse.json({ error: error.message }, { status: 429, headers });
      }
      if (error.code === 'TIMEOUT') {
        return NextResponse.json({ error: error.message }, { status: 504 });
      }
      if (error.code === 'IMAGE_UNAVAILABLE') {
        return NextResponse.json({ error: error.message }, { status: 422 });
      }
      return NextResponse.json({ error: error.message }, { status: 502 });
    }

    await reservation.refund();
    console.error('[suggest-fix] Unexpected LLM error:', error);
    return NextResponse.json(
      { error: 'Could not generate a fix suggestion right now. Please try again.' },
      { status: 502 }
    );
  }
}
