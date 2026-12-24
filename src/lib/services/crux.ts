import { getEnv } from '@/lib/env';
import type { FieldVitalsDoc } from '@/lib/models/Scan';

interface CruxMetricPayload {
  percentiles?: {
    p75?: number | string;
  };
}

interface CruxResponsePayload {
  record?: {
    metrics?: {
      largest_contentful_paint?: CruxMetricPayload;
      interaction_to_next_paint?: CruxMetricPayload;
      cumulative_layout_shift?: CruxMetricPayload;
    };
  };
}

function toNumberOrNull(value: number | string | undefined): number | null {
  if (value === undefined) return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

const CRUX_ENDPOINT = 'https://chromeuxreport.googleapis.com/v1/records:queryRecord';

async function queryCruxRecord(
  apiKey: string,
  body: Record<string, string>,
  timeoutMs: number
): Promise<{ ok: true; data: CruxResponsePayload } | { ok: false; status: number; message: string }> {
  const endpoint = `${CRUX_ENDPOINT}?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      message: res.status === 404 ? 'No CrUX record found.' : `CrUX API returned HTTP ${res.status}.`,
    };
  }

  const data = (await res.json()) as CruxResponsePayload;
  return { ok: true, data };
}

/**
 * Fetches real-user FIELD Core Web Vitals (LCP, INP, CLS) from the Chrome UX Report (CrUX) API.
 * Never falls back to lab metrics (e.g. TBT). If CrUX has no record, returns status "no_data".
 */
export async function fetchCruxFieldVitals(
  targetUrl: string,
  options: { apiKey?: string; timeoutMs?: number; formFactor?: 'PHONE' | 'DESKTOP' | 'ALL_FORM_FACTORS' } = {}
): Promise<FieldVitalsDoc> {
  const env = getEnv();
  const apiKey = (options.apiKey ?? env.CRUX_API_KEY)?.trim();
  const timeoutMs = options.timeoutMs ?? 12000;
  const formFactor = options.formFactor ?? 'PHONE';
  const fetchedAt = new Date();

  if (!apiKey) {
    return {
      source: 'crux',
      status: 'unavailable',
      lcpMs: null,
      inpMs: null,
      cls: null,
      formFactor: null,
      originFallback: false,
      note: 'CrUX field data unavailable: CRUX_API_KEY is not configured.',
      fetchedAt,
    };
  }

  try {
    const pageBody: Record<string, string> = { url: targetUrl };
    if (formFactor !== 'ALL_FORM_FACTORS') {
      pageBody.formFactor = formFactor;
    }

    let originFallback = false;
    let result = await queryCruxRecord(apiKey, pageBody, timeoutMs);

    if (!result.ok && result.status === 404) {
      const origin = new URL(targetUrl).origin;
      const originBody: Record<string, string> = { origin };
      if (formFactor !== 'ALL_FORM_FACTORS') {
        originBody.formFactor = formFactor;
      }
      result = await queryCruxRecord(apiKey, originBody, timeoutMs);
      originFallback = true;
    }

    if (!result.ok) {
      if (result.status === 404) {
        return {
          source: 'crux',
          status: 'no_data',
          lcpMs: null,
          inpMs: null,
          cls: null,
          formFactor,
          originFallback: false,
          note: 'No real-user field data is available in the Chrome UX Report (CrUX) for this URL or origin.',
          fetchedAt,
        };
      }
      return {
        source: 'crux',
        status: 'unavailable',
        lcpMs: null,
        inpMs: null,
        cls: null,
        formFactor: null,
        originFallback: false,
        note: result.message,
        fetchedAt,
      };
    }

    const metrics = result.data.record?.metrics;
    const lcpMs = toNumberOrNull(metrics?.largest_contentful_paint?.percentiles?.p75);
    const inpMs = toNumberOrNull(metrics?.interaction_to_next_paint?.percentiles?.p75);
    const cls = toNumberOrNull(metrics?.cumulative_layout_shift?.percentiles?.p75);

    if (lcpMs === null && inpMs === null && cls === null) {
      return {
        source: 'crux',
        status: 'no_data',
        lcpMs: null,
        inpMs: null,
        cls: null,
        formFactor,
        originFallback,
        note: 'No real-user field metrics were reported in the CrUX response for this URL or origin.',
        fetchedAt,
      };
    }

    return {
      source: 'crux',
      status: 'available',
      lcpMs,
      inpMs,
      cls,
      formFactor,
      originFallback,
      note: originFallback
        ? 'No URL-level field data was available; showing origin-level CrUX p75 real-user data.'
        : 'Showing URL-level CrUX p75 real-user field data.',
      fetchedAt,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown CrUX API error';
    return {
      source: 'crux',
      status: 'unavailable',
      lcpMs: null,
      inpMs: null,
      cls: null,
      formFactor: null,
      originFallback: false,
      note: `CrUX API request failed: ${message}`,
      fetchedAt,
    };
  }
}
