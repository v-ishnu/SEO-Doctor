import { getEnv } from '@/lib/env';
import type { LabVitalsDoc } from '@/lib/models/Scan';

interface PsiResponsePayload {
  lighthouseResult?: {
    categories?: {
      performance?: {
        score?: number | null;
      };
    };
    audits?: {
      'largest-contentful-paint'?: { numericValue?: number };
      'cumulative-layout-shift'?: { numericValue?: number };
      'total-blocking-time'?: { numericValue?: number };
    };
  };
}

const PSI_ENDPOINT = 'https://www.googleapis.com/pagespeedonline/v5/runPagespeed';

/**
 * Fetches synthetic LAB data (LCP, CLS, TBT, performance score) from PageSpeed Insights.
 * Intentionally ignores field loadingExperience (real-user field data comes strictly from CrUX)
 * and never maps TBT to INP.
 */
export async function fetchPageSpeedLabVitals(
  targetUrl: string,
  options: { apiKey?: string; strategy?: 'mobile' | 'desktop'; timeoutMs?: number } = {}
): Promise<LabVitalsDoc> {
  const env = getEnv();
  const apiKey = (options.apiKey ?? env.PAGESPEED_API_KEY)?.trim();
  const strategy = options.strategy ?? 'mobile';
  const timeoutMs = options.timeoutMs ?? 25000;
  const fetchedAt = new Date();

  if (!apiKey) {
    return {
      source: 'pagespeed',
      status: 'unavailable',
      lcpMs: null,
      cls: null,
      tbtMs: null,
      performanceScore: null,
      strategy,
      note: 'Lab data unavailable: PAGESPEED_API_KEY is not configured.',
      fetchedAt,
    };
  }

  try {
    const query = new URLSearchParams({
      url: targetUrl,
      strategy,
      category: 'performance',
      key: apiKey,
    });

    const res = await fetch(`${PSI_ENDPOINT}?${query.toString()}`, {
      method: 'GET',
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) {
      return {
        source: 'pagespeed',
        status: 'unavailable',
        lcpMs: null,
        cls: null,
        tbtMs: null,
        performanceScore: null,
        strategy,
        note: `PageSpeed Insights API returned HTTP ${res.status}.`,
        fetchedAt,
      };
    }

    const data = (await res.json()) as PsiResponsePayload;
    const audits = data.lighthouseResult?.audits;
    const rawScore = data.lighthouseResult?.categories?.performance?.score;

    const lcpMs =
      typeof audits?.['largest-contentful-paint']?.numericValue === 'number'
        ? Math.round(audits['largest-contentful-paint'].numericValue)
        : null;
    const cls =
      typeof audits?.['cumulative-layout-shift']?.numericValue === 'number'
        ? Number(audits['cumulative-layout-shift'].numericValue.toFixed(4))
        : null;
    const tbtMs =
      typeof audits?.['total-blocking-time']?.numericValue === 'number'
        ? Math.round(audits['total-blocking-time'].numericValue)
        : null;
    const performanceScore =
      typeof rawScore === 'number' ? Math.round(rawScore * 100) : null;

    return {
      source: 'pagespeed',
      status: 'available',
      lcpMs,
      cls,
      tbtMs,
      performanceScore,
      strategy,
      note: 'Synthetic Lighthouse lab measurements. TBT is a lab proxy only and is not INP.',
      fetchedAt,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown PageSpeed Insights error';
    return {
      source: 'pagespeed',
      status: 'unavailable',
      lcpMs: null,
      cls: null,
      tbtMs: null,
      performanceScore: null,
      strategy,
      note: `PageSpeed Insights request failed: ${message}`,
      fetchedAt,
    };
  }
}
