export interface CryptoConversionQuote {
  symbol: string;
  inrPerUsd: number;
  usdAmount: number;
  cryptoPerUsd: number; // e.g. 1.00 for USDT/USDC, ~0.000010 for BTC
  inrPerCrypto: number;
  cryptoAmount: string;
  source: string;
  fetchedAt: Date;
}

const CACHE_TTL_MS = 60_000;
const TIMEOUT_MS = 8_000;

const COINGECKO_IDS: Record<string, string> = {
  BTC: 'bitcoin',
  ETH: 'ethereum',
  USDT: 'tether',
  USDC: 'usd-coin',
  BNB: 'binancecoin',
  POL: 'polygon-ecosystem-token',
  MATIC: 'polygon-ecosystem-token',
  TRX: 'tron',
};

const cachedRates = new Map<string, { data: { inr: number; usd: number; source: string; fetchedAt: Date }; expiresAtMs: number }>();

function formatCryptoAmount(symbol: string, amount: number): string {
  const upper = symbol.toUpperCase();
  if (upper === 'USDT' || upper === 'USDC') {
    return amount.toFixed(2);
  }
  return amount.toFixed(8);
}

async function fetchCoinGeckoPrices(
  symbol: string,
  fetchImpl: typeof fetch
): Promise<{ inr: number; usd: number; source: string; fetchedAt: Date } | null> {
  const upper = symbol.toUpperCase();
  const id = COINGECKO_IDS[upper];
  if (!id) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetchImpl(
      `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(id)},tether&vs_currencies=inr,usd`,
      { signal: controller.signal, cache: 'no-store' }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as Record<string, { inr?: unknown; usd?: unknown }>;
    const inr = Number(data[id]?.inr);
    const usd = Number(data[id]?.usd);
    if (!Number.isFinite(inr) || inr <= 0 || !Number.isFinite(usd) || usd <= 0) {
      return null;
    }
    return { inr, usd, source: 'coingecko', fetchedAt: new Date() };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchCoinbasePrices(
  symbol: string,
  fetchImpl: typeof fetch
): Promise<{ inr: number; usd: number; source: string; fetchedAt: Date } | null> {
  const upper = symbol.toUpperCase();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const [inrRes, usdRes] = await Promise.all([
      fetchImpl(`https://api.coinbase.com/v2/prices/${encodeURIComponent(upper)}-INR/spot`, {
        signal: controller.signal,
        cache: 'no-store',
      }),
      fetchImpl(`https://api.coinbase.com/v2/prices/${encodeURIComponent(upper)}-USD/spot`, {
        signal: controller.signal,
        cache: 'no-store',
      }),
    ]);
    if (!inrRes.ok || !usdRes.ok) return null;
    const inrJson = (await inrRes.json()) as { data?: { amount?: unknown } };
    const usdJson = (await usdRes.json()) as { data?: { amount?: unknown } };
    const inr = Number(inrJson.data?.amount);
    const usd = Number(usdJson.data?.amount);
    if (!Number.isFinite(inr) || inr <= 0 || !Number.isFinite(usd) || usd <= 0) {
      return null;
    }
    return { inr, usd, source: 'coinbase', fetchedAt: new Date() };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetches live INR → USD → Crypto conversion transparently.
 * Never fabricates rates when external APIs fail.
 */
export async function getInrToCryptoQuote(params: {
  amountInr: number;
  symbol: string;
  fetchImpl?: typeof fetch;
  bypassCache?: boolean;
}): Promise<CryptoConversionQuote> {
  const upper = params.symbol.toUpperCase();
  const fetchImpl = params.fetchImpl ?? fetch;
  const cached = cachedRates.get(upper);

  let spot = !params.bypassCache && cached && cached.expiresAtMs > Date.now() ? cached.data : null;
  if (!spot) {
    spot =
      (await fetchCoinGeckoPrices(upper, fetchImpl)) ??
      (await fetchCoinbasePrices(upper, fetchImpl));
    if (!spot) {
      throw new Error(
        `Live INR/USD/${upper} exchange rate is temporarily unavailable. Please try again shortly.`
      );
    }
    if (!params.fetchImpl) {
      cachedRates.set(upper, { data: spot, expiresAtMs: Date.now() + CACHE_TTL_MS });
    }
  }

  const inrPerUsd = spot.inr / spot.usd;
  const usdAmount = params.amountInr / inrPerUsd;
  const cryptoAmountNum = params.amountInr / spot.inr;
  return {
    symbol: upper,
    inrPerUsd: Number(inrPerUsd.toFixed(4)),
    usdAmount: Number(usdAmount.toFixed(2)),
    cryptoPerUsd: 1 / spot.usd,
    inrPerCrypto: spot.inr,
    cryptoAmount: formatCryptoAmount(upper, cryptoAmountNum),
    source: spot.source,
    fetchedAt: spot.fetchedAt,
  };
}

export function clearCryptoRateCache(): void {
  cachedRates.clear();
}
