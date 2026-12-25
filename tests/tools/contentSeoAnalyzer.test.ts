import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { isContentAnalyzerEligible, getPlanLimits } from '@/lib/plans';
import { analyzeContentSeo } from '@/lib/services/contentSeoAnalyzer';
import { ContentAnalysisModel } from '@/lib/models/ContentAnalysis';
import { MonthlyQuotaCycleModel } from '@/lib/models/MonthlyQuotaCycle';
import { SubscriptionModel } from '@/lib/models/Subscription';
import { UserModel } from '@/lib/models/User';
import {
  getContentAnalysisQuotaStatus,
  refundContentAnalysisQuota,
  reserveContentAnalysisQuota,
} from '@/lib/services/contentAnalysisQuota';

describe('Content SEO Analyzer — Plan eligibility helper', () => {
  const baseEnv = {
    CRAWL_MAX_PAGES_LIMIT: 0,
    PLAN_FREE_MAX_PAGES: 50,
    PLAN_FREE_SITE_SCANS_PER_WEEK: 3,
    PLAN_FREE_AI_SUGGESTIONS_PER_MONTH: 5,
    PLAN_PRO_MAX_PAGES: 2000,
    PLAN_PRO_SITE_SCANS_PER_MONTH: 30,
    PLAN_PRO_AI_SUGGESTIONS_PER_MONTH: 100,
    PLAN_AGENCY_MAX_PAGES: 10000,
    PLAN_AGENCY_SITE_SCANS_PER_MONTH: 200,
    PLAN_AGENCY_AI_SUGGESTIONS_PER_MONTH: 500,
    PLAN_FREE_CONTENT_ANALYSES_PER_MONTH: 0,
    PLAN_PRO_CONTENT_ANALYSES_PER_MONTH: 30,
    PLAN_AGENCY_CONTENT_ANALYSES_PER_MONTH: 150,
  };

  it('excludes Free users unconditionally and allows Pro & Agency', () => {
    expect(isContentAnalyzerEligible('free', getPlanLimits('free', baseEnv))).toBe(false);
    expect(isContentAnalyzerEligible('free', { contentAnalysesPerMonth: 999 })).toBe(false);
    expect(isContentAnalyzerEligible('pro', getPlanLimits('pro', baseEnv))).toBe(true);
    expect(isContentAnalyzerEligible('agency', getPlanLimits('agency', baseEnv))).toBe(true);
    expect(getPlanLimits('pro', baseEnv).contentAnalysesPerMonth).toBe(30);
    expect(getPlanLimits('agency', baseEnv).contentAnalysesPerMonth).toBe(150);
  });
});

describe('Content SEO Analyzer — Deterministic analysis engine', () => {
  it('flags missing target keyword and thin very short content', () => {
    const result = analyzeContentSeo({
      title: 'Quick Update',
      targetKeyword: 'technical seo audit',
      contentType: 'blog_post',
      contentText: 'Hello world. This is a very short note without the main phrase.',
    });

    expect(result.overallScore).toBeGreaterThanOrEqual(0);
    expect(result.overallScore).toBeLessThan(60);
    expect(result.issues.some((i) => i.id === 'kw-missing' && i.severity === 'critical')).toBe(true);
    expect(result.issues.some((i) => i.id === 'comp-thin' && i.severity === 'critical')).toBe(true);
    // Missing optional searchIntent is marked unavailable, NEVER failed.
    const intentCat = result.categoryScores.find((c) => c.id === 'search_intent_alignment');
    expect(intentCat?.status).toBe('unavailable');
    expect(intentCat?.score).toBeNull();
    expect(result.scoringFormulaNote).toMatch(/not a Google ranking prediction/i);
  });

  it('detects excessive keyword repetition without claiming an arbitrary ideal density', () => {
    const stuffed = Array.from(
      { length: 18 },
      () => 'seo audit checklist helps your seo audit checklist improve every seo audit checklist fast.'
    ).join(' ');
    const result = analyzeContentSeo({
      title: 'SEO Audit Checklist',
      targetKeyword: 'seo audit checklist',
      contentType: 'article',
      contentText: stuffed,
    });

    const stuffingIssue = result.issues.find((i) => i.id === 'kw-stuffing');
    expect(stuffingIssue).toBeDefined();
    expect(stuffingIssue?.severity).toBe('high');
    expect(stuffingIssue?.whyItMatters).toMatch(/no universal ideal density/i);
  });

  it('scores well-structured long content highly with strengths, headings, lists, and no fabricated internal URLs', () => {
    const draft = [
      '# Technical SEO Audit Guide',
      '',
      'A thorough technical seo audit helps website owners uncover crawl errors, indexing blockers, and mobile usability gaps before they hold back organic visibility. In this guide, you will learn how to structure each step clearly and verify your results systematically.',
      '',
      '## Step 1: Check Crawlability and Indexing',
      '',
      'Start by confirming your robots.txt file allows essential pages to be crawled and that your XML sitemap lists clean canonical URLs. Broken links and accidental noindex tags prevent search engines from discovering valuable sections of your site. Always inspect redirect chains carefully and fix any 404 responses on internal links.',
      '',
      '- Verify robots.txt syntax and sitemap declarations',
      '- Confirm important pages return HTTP 200 status codes',
      '- Check canonical tags point to preferred URLs',
      '',
      '## Step 2: Review On-Page Structure and Readability',
      '',
      'A strong page pairs one descriptive H1 with logical H2 subheadings. Keep paragraphs concise so mobile visitors can scan comfortably. Add meaningful image alt text describing what each visual shows, and cite primary documentation when stating technical specifications.',
      '',
      '## Step 3: Monitor Performance and Core Web Vitals',
      '',
      'Track both real-user field data and synthetic lab diagnostics during a technical seo audit. Real-user INP reflects actual interactivity, while lab TBT acts as a diagnostic proxy. Address heavy scripts, unoptimized images, and unexpected layout shifts systematically.',
      '',
      '## Frequently Asked Questions',
      '',
      '### How often should I run a technical seo audit?',
      '',
      'Run a baseline technical seo audit after major template changes or site migrations, and check key crawl errors on a steady schedule so issues do not pile up silently.',
      '',
      '## Conclusion and Next Steps',
      '',
      'Overall, combining structured technical checks with clear writing creates a durable foundation. Review the checklist above, resolve critical errors first, and re-verify every fix directly on your live pages.',
    ].join('\n');

    const result = analyzeContentSeo({
      title: 'Technical SEO Audit Guide: Step-by-Step Checklist',
      targetKeyword: 'technical seo audit',
      secondaryKeywords: ['robots.txt', 'xml sitemap'],
      searchIntent: 'informational',
      contentType: 'guide',
      contentText: draft,
    });

    expect(result.overallScore).toBeGreaterThanOrEqual(80);
    expect(result.metrics.h1Count).toBe(1);
    expect(result.metrics.h2Count).toBe(5);
    expect(result.metrics.listCount).toBe(3);
    expect(result.metrics.primaryKeywordInTitle).toBe(true);
    expect(result.metrics.primaryKeywordInIntro).toBe(true);
    expect(result.metrics.primaryKeywordInHeadings).toBe(true);
    expect(result.metrics.secondaryKeywordStats.every((s) => s.count > 0)).toBe(true);
    expect(result.strengths.length).toBeGreaterThanOrEqual(4);
    expect(result.suggestions.internalLinkOpportunities.join(' ')).toMatch(/no URLs have been invented/i);
    expect(result.categoryScores.find((c) => c.id === 'search_intent_alignment')?.status).toBe('good');
    expect(result.aiEnhanced).toBe(false);
  });
});

// Route-level API auth checks (guest 401, Free 403, empty body 400).
const mocks = vi.hoisted(() => ({
  getSessionUser: vi.fn(),
  connectToDatabase: vi.fn(),
  isSameOriginRequest: vi.fn(() => ({ allowed: true })),
  isRateLimitDisabled: vi.fn(() => true),
  getContentAnalysisQuotaStatus: vi.fn(),
  reserveContentAnalysisQuota: vi.fn(),
  refundContentAnalysisQuota: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ getSessionUser: mocks.getSessionUser }));
vi.mock('@/lib/db/mongoose', () => ({ connectToDatabase: mocks.connectToDatabase }));
vi.mock('@/lib/security/originCheck', () => ({ isSameOriginRequest: mocks.isSameOriginRequest }));
vi.mock('@/lib/env', async (importOriginal) => {
  const orig = await importOriginal<typeof import('@/lib/env')>();
  return { ...orig, isRateLimitDisabled: mocks.isRateLimitDisabled };
});

describe('Content SEO Analyzer — API route auth & validation guards', () => {
  it('blocks Guest user with 401 on GET and POST', async () => {
    mocks.getSessionUser.mockResolvedValue(null);
    const { GET, POST } = await import('@/app/api/tools/content-seo-analyzer/route');

    const getRes = await GET();
    expect(getRes.status).toBe(401);

    const postRes = await POST(
      new Request('http://localhost:3000/api/tools/content-seo-analyzer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetKeyword: 'seo', contentText: 'some content' }),
      })
    );
    expect(postRes.status).toBe(401);
  });

  it('rejects empty content with 400 for signed-in user', async () => {
    mocks.getSessionUser.mockResolvedValue({ id: new mongoose.Types.ObjectId().toString(), plan: 'pro' });
    const { POST } = await import('@/app/api/tools/content-seo-analyzer/route');

    const res = await POST(
      new Request('http://localhost:3000/api/tools/content-seo-analyzer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetKeyword: 'seo tips', contentText: '   ' }),
      })
    );
    expect(res.status).toBe(400);
  });
});

const liveMongoUri = process.env.MONGODB_URI;
const describeMongo = liveMongoUri ? describe : describe.skip;

describeMongo('Content SEO Analyzer — Live MongoDB entitlements, quotas, idempotency & IDOR protection', () => {
  const idsToClean: { users: mongoose.Types.ObjectId[]; subs: string[] } = {
    users: [],
    subs: [],
  };

  async function seedUser(plan: 'free' | 'pro' | 'agency', expired = false) {
    const userId = new mongoose.Types.ObjectId();
    const now = new Date();
    const endDate =
      plan === 'free'
        ? null
        : expired
          ? new Date(now.getTime() - 86_400_000)
          : new Date(now.getTime() + 30 * 86_400_000);
    const startDate = new Date(now.getTime() - 86_400_000);
    const subId = `SUB-TEST-CA-${userId.toString().slice(-6).toUpperCase()}`;

    await UserModel.create({
      _id: userId,
      email: `ca-${userId.toString()}@test.local`,
      name: `Test ${plan}`,
      plan,
      planExpiresAt: endDate,
    });
    idsToClean.users.push(userId);

    if (plan !== 'free' && endDate) {
      await SubscriptionModel.create({
        subscriptionId: subId,
        userId,
        planId: plan,
        planName: plan === 'agency' ? 'Agency' : 'Pro',
        status: 'ACTIVE',
        startDate,
        endDate,
        activatedAt: startDate,
        autoRenew: false,
      });
      idsToClean.subs.push(subId);
    }
    return { userId: userId.toString(), subId };
  }

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(liveMongoUri!);
    }
  });

  afterAll(async () => {
    await Promise.all([
      UserModel.deleteMany({ _id: { $in: idsToClean.users } }),
      SubscriptionModel.deleteMany({ subscriptionId: { $in: idsToClean.subs } }),
      MonthlyQuotaCycleModel.deleteMany({ userId: { $in: idsToClean.users } }),
      ContentAnalysisModel.deleteMany({ userId: { $in: idsToClean.users } }),
    ]);
  });

  it('enforces Free (403), Expired (403), Pro (30/mo), Agency (150/mo), Exhausted (429), Refund, Retry Idempotency, and Owner Isolation', async () => {
    const freeUser = await seedUser('free');
    const expiredUser = await seedUser('pro', true);
    const proUser = await seedUser('pro');
    const agencyUser = await seedUser('agency');

    // 1. Free plan blocked
    const freeStatus = await getContentAnalysisQuotaStatus(freeUser.userId);
    expect(freeStatus.eligible).toBe(false);
    const freeRes = await reserveContentAnalysisQuota(freeUser.userId);
    expect(freeRes.allowed).toBe(false);
    if (!freeRes.allowed) expect(freeRes.httpStatus).toBe(403);

    // 2. Expired paid subscription blocked
    const expStatus = await getContentAnalysisQuotaStatus(expiredUser.userId);
    expect(expStatus.eligible).toBe(false);
    const expRes = await reserveContentAnalysisQuota(expiredUser.userId);
    expect(expRes.allowed).toBe(false);
    if (!expRes.allowed) expect(expRes.httpStatus).toBe(403);

    // 3. Agency allowed with separate `content_analyses` quota cycle (150/month)
    const agencyStatus = await getContentAnalysisQuotaStatus(agencyUser.userId);
    expect(agencyStatus.eligible).toBe(true);
    expect(agencyStatus.limit).toBe(150);
    expect(agencyStatus.remaining).toBe(150);

    // 4. Pro allowed with 30/month, atomic deduction & refund
    const proRes = await reserveContentAnalysisQuota(proUser.userId);
    expect(proRes.allowed).toBe(true);
    if (proRes.allowed) {
      expect(proRes.status.used).toBe(1);
      expect(proRes.status.remaining).toBe(29);
      await refundContentAnalysisQuota(proUser.userId, proRes.status.cycleId!);
    }
    const proAfterRefund = await getContentAnalysisQuotaStatus(proUser.userId);
    expect(proAfterRefund.used).toBe(0);
    expect(proAfterRefund.remaining).toBe(30);

    // 5. Exhausted monthly quota returns 429
    await MonthlyQuotaCycleModel.updateOne(
      { userId: new mongoose.Types.ObjectId(proUser.userId), quotaType: 'content_analyses' },
      { $set: { consumedQuota: 30, remainingQuota: 0 } }
    );
    const exhaustedRes = await reserveContentAnalysisQuota(proUser.userId);
    expect(exhaustedRes.allowed).toBe(false);
    if (!exhaustedRes.allowed) {
      expect(exhaustedRes.httpStatus).toBe(429);
      expect(exhaustedRes.code).toBe('QUOTA_EXCEEDED');
    }

    // 6. POST idempotency & owner-only GET/DELETE isolation via route handlers
    const { POST } = await import('@/app/api/tools/content-seo-analyzer/route');
    const { GET: GET_ONE, DELETE: DEL_ONE } = await import(
      '@/app/api/tools/content-seo-analyzer/[id]/route'
    );

    mocks.getSessionUser.mockResolvedValue({ id: agencyUser.userId, plan: 'agency' });
    const execKey = `idem-${Date.now()}`;
    const bodyPayload = JSON.stringify({
      title: 'Agency Guide',
      targetKeyword: 'content seo',
      contentType: 'blog_post',
      contentText: 'Content seo works best when headings, paragraphs, and reader intent align clearly.',
      executionId: execKey,
    });

    const first = await POST(
      new Request('http://localhost:3000/api/tools/content-seo-analyzer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Idempotency-Key': execKey },
        body: bodyPayload,
      })
    );
    expect(first.status).toBe(201);
    const firstJson = (await first.json()) as {
      analysis: { id: string };
      quota: { used: number };
      duplicateRetry: boolean;
    };
    expect(firstJson.duplicateRetry).toBe(false);
    expect(firstJson.quota.used).toBe(1);

    // Retry with exact same executionId -> NO double charge!
    const retry = await POST(
      new Request('http://localhost:3000/api/tools/content-seo-analyzer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Idempotency-Key': execKey },
        body: bodyPayload,
      })
    );
    expect(retry.status).toBe(200);
    const retryJson = (await retry.json()) as {
      analysis: { id: string };
      duplicateRetry: boolean;
    };
    expect(retryJson.duplicateRetry).toBe(true);
    expect(retryJson.analysis.id).toBe(firstJson.analysis.id);
    const agencyAfterRetry = await getContentAnalysisQuotaStatus(agencyUser.userId);
    expect(agencyAfterRetry.used).toBe(1);

    // Another paid user attempting to GET/DELETE Agency user's analysis -> 403!
    mocks.getSessionUser.mockResolvedValue({ id: proUser.userId, plan: 'pro' });
    const otherGet = await GET_ONE(
      new Request(`http://localhost:3000/api/tools/content-seo-analyzer/${firstJson.analysis.id}`),
      { params: Promise.resolve({ id: firstJson.analysis.id }) }
    );
    expect(otherGet.status).toBe(403);

    const otherDel = await DEL_ONE(
      new Request(`http://localhost:3000/api/tools/content-seo-analyzer/${firstJson.analysis.id}`, {
        method: 'DELETE',
      }),
      { params: Promise.resolve({ id: firstJson.analysis.id }) }
    );
    expect(otherDel.status).toBe(403);
  });
});
