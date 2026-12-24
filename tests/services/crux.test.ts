import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchCruxFieldVitals } from '@/lib/services/crux';

describe('fetchCruxFieldVitals', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns unavailable when CRUX_API_KEY is missing', async () => {
    const res = await fetchCruxFieldVitals('https://example.com/', { apiKey: '' });
    expect(res.source).toBe('crux');
    expect(res.status).toBe('unavailable');
    expect(res.lcpMs).toBeNull();
    expect(res.inpMs).toBeNull();
    expect(res.cls).toBeNull();
  });

  it('returns real-user LCP, INP, and CLS with origin fallback on page 404', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            record: {
              metrics: {
                largest_contentful_paint: { percentiles: { p75: 2150 } },
                interaction_to_next_paint: { percentiles: { p75: 140 } },
                cumulative_layout_shift: { percentiles: { p75: '0.07' } },
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

    const res = await fetchCruxFieldVitals('https://example.com/blog', { apiKey: 'test-key' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(res.status).toBe('available');
    expect(res.originFallback).toBe(true);
    expect(res.lcpMs).toBe(2150);
    expect(res.inpMs).toBe(140);
    expect(res.cls).toBe(0.07);
  });

  it('explicitly reports no_data when neither URL nor origin has CrUX data', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }));

    const res = await fetchCruxFieldVitals('https://tiny-site.example/', { apiKey: 'test-key' });
    expect(res.status).toBe('no_data');
    expect(res.note).toMatch(/No real-user field data/i);
  });
});
