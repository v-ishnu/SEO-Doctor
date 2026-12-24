export interface BtcInrQuote {
  rateInrPerBtc: number;
  source: string;
  fetchedAt: Date;
}

const CACHE_TTL_MS = 60_000;
const REQUEST_TIMEOUT_MS = 8_000;

let cachedQuote: { quote: BtcInrQuote; expiresAtMs: number } | null = null;

async function fetchCoinGeckoRate(fetchImpl: typeof fetch): Promise<BtcInrQuote | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetchImpl(
      'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=inr',
      { signal: controller.signal, cache: 'no-store' }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { bitcoin?: { inr?: unknown } };
    const rate = Number(data.bitcoin?.inr);
    if (!Number.isFinite(rate) || rate <= 0) return null;
    return {
      rateInrPerBtc: rate,
      source: 'coingecko',
      fetchedAt: new Date(),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchCoinbaseRate(fetchImpl: typeof fetch): Promise<BtcInrQuote | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetchImpl('https://api.coinbase.com/v2/prices/BTC-INR/spot', {
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { data?: { amount?: unknown } };
    const rate = Number(data.data?.amount);
    if (!Number.isFinite(rate) || rate <= 0) return null;
    return {
      rateInrPerBtc: rate,
      source: 'coinbase',
      fetchedAt: new Date(),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetches live BTC/INR spot price with CoinGecko primary and Coinbase fallback.
 * Never fabricates a fallback rate if external APIs are unavailable.
 */
export async function getBtcInrExchangeRate(
  options: { fetchImpl?: typeof fetch; bypassCache?: boolean } = {}
): Promise<BtcInrQuote> {
  const fetchImpl = options.fetchImpl ?? fetch;
  if (!options.bypassCache && cachedQuote && cachedQuote.expiresAtMs > Date.now()) {
    return cachedQuote.quote;
  }

  const quote =
    (await fetchCoinGeckoRate(fetchImpl)) ?? (await fetchCoinbaseRate(fetchImpl));
  if (!quote) {
    throw new Error(
      'Live BTC/INR exchange rate is temporarily unavailable. Please try again in a moment.'
    );
  }

  if (!options.fetchImpl) {
    cachedQuote = { quote, expiresAtMs: Date.now() + CACHE_TTL_MS };
  }
  return quote;
}

export function clearBtcRateCache(): void {
  cachedQuote = null;
}
