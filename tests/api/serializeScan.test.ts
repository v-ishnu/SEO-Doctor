import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import { serializeScan } from '@/lib/api/scanTypes';
import type { ScanDocument } from '@/lib/models/Scan';

describe('serializeScan', () => {
  it('strips internal fields like clientKey and jobId from API responses', () => {
    const now = new Date('2026-01-01T00:00:00.000Z');
    const doc: ScanDocument = {
      _id: new mongoose.Types.ObjectId('507f1f77bcf86cd799439011'),
      inputUrl: 'https://example.com',
      inputUrls: [],
      normalizedUrl: 'https://example.com/',
      finalUrl: 'https://example.com/',
      mode: 'single',
      pageLimit: null,
      status: 'completed',
      cancelRequested: false,
      phase: 1,
      activeAttemptId: 'attempt-internal-1',
      ownerTokenHash: 'secret-owner-token-hash',
      error: null,
      jobId: 'internal-job-123',
      renderMode: 'static',
      httpStatus: 200,
      redirectChain: [],
      overallScore: 90,
      siteHealthScore: null,
      siteHealthBreakdown: null,
      categoryScores: [],
      checks: [],
      siteChecks: [],
      crawlProgress: null,
      crawlSummary: null,
      coreWebVitals: {
        field: {
          source: 'crux',
          status: 'no_data',
          lcpMs: null,
          inpMs: null,
          cls: null,
          formFactor: 'PHONE',
          originFallback: false,
          note: 'No field data.',
          fetchedAt: now,
        },
        lab: {
          source: 'pagespeed',
          status: 'available',
          lcpMs: 2100,
          cls: 0.02,
          tbtMs: 120,
          performanceScore: 92,
          strategy: 'mobile',
          note: 'TBT is not INP.',
          fetchedAt: now,
        },
      },
      pageSnippet: 'Title: Example',
      imagesMissingAlt: [],
      meta: {
        responseTimeMs: 320,
        htmlSizeBytes: 12000,
        robotsAllowed: true,
        fetchedAt: now,
      },
      clientKey: 'super-secret-hmac-digest',
      createdAt: now,
      updatedAt: now,
    };

    const serialized = serializeScan(doc);
    expect(serialized.id).toBe('507f1f77bcf86cd799439011');
    expect('clientKey' in serialized).toBe(false);
    expect('jobId' in serialized).toBe(false);
    expect('activeAttemptId' in serialized).toBe(false);
    expect('ownerTokenHash' in serialized).toBe(false);
    expect('cancelRequested' in serialized).toBe(false);
    expect(serialized.coreWebVitals?.field.status).toBe('no_data');
    expect(serialized.coreWebVitals?.lab.tbtMs).toBe(120);
  });
});
