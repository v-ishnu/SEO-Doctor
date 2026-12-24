import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchPageSpeedLabVitals } from '@/lib/services/pagespeed';

describe('fetchPageSpeedLabVitals', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns unavailable when PAGESPEED_API_KEY is missing', async () => {
    const res = await fetchPageSpeedLabVitals('https://example.com/', { apiKey: '' });
    expect(res.source).toBe('pagespeed');
    expect(res.status).toBe('unavailable');
    expect(res.tbtMs).toBeNull();
  });

  it('returns lab LCP, CLS, TBT, and performanceScore without presenting TBT as INP', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          loadingExperience: {
            metrics: {
              INTERACTION_TO_NEXT_PAINT: { percentile: 999 },
            },
          },
          lighthouseResult: {
            categories: { performance: { score: 0.87 } },
            audits: {
              'largest-contentful-paint': { numericValue: 2410.7 },
              'cumulative-layout-shift': { numericValue: 0.04321 },
              'total-blocking-time': { numericValue: 185.2 },
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const res = await fetchPageSpeedLabVitals('https://example.com/', { apiKey: 'test-key' });
    expect(res.status).toBe('available');
    expect(res.lcpMs).toBe(2411);
    expect(res.cls).toBe(0.0432);
    expect(res.tbtMs).toBe(185);
    expect(res.performanceScore).toBe(87);
    expect('inpMs' in res).toBe(false);
    expect(res.note).toMatch(/not INP/i);
  });
});
