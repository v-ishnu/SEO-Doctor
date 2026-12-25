import { z } from 'zod';

const booleanFromEnv = z
  .enum(['true', 'false', '1', '0'])
  .optional()
  .transform((value) => {
    if (value === undefined) return true;
    return value === 'true' || value === '1';
  });

const booleanDefaultFalse = z
  .enum(['true', 'false', '1', '0'])
  .optional()
  .transform((value) => value === 'true' || value === '1');

const optionalNonNegativeInt = z
  .string()
  .optional()
  .transform((value) => {
    if (!value || value.trim() === '') return 0;
    const num = Number(value);
    if (!Number.isInteger(num) || num < 0) {
      throw new Error(`Expected non-negative integer, received "${value}"`);
    }
    return num;
  });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  MONGODB_URI: z.string().min(1).default('mongodb://127.0.0.1:27017/seo-doctor'),
  REDIS_URL: z.string().min(1).default('redis://127.0.0.1:6379'),
  IP_HASH_SECRET: z.string().optional(),
  TRUSTED_PROXY_IPS: z.string().default(''),
  CLIENT_IP_HEADER: z.string().optional(),
  DISABLE_RATE_LIMIT: booleanDefaultFalse,
  RATE_LIMIT_MAX_SCANS: z.coerce.number().int().positive().default(10),
  RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().positive().default(3600),
  RATE_LIMIT_MAX_SITE_SCANS: z.coerce.number().int().positive().default(2),
  RATE_LIMIT_SITE_WINDOW_SECONDS: z.coerce.number().int().positive().default(3600),
  RATE_LIMIT_MAX_RESCANS: z.coerce.number().int().positive().default(20),
  RATE_LIMIT_RESCAN_WINDOW_SECONDS: z.coerce.number().int().positive().default(3600),
  RATE_LIMIT_MAX_VITALS: z.coerce.number().int().positive().default(30),
  RATE_LIMIT_VITALS_WINDOW_SECONDS: z.coerce.number().int().positive().default(3600),
  RATE_LIMIT_MAX_STATUS_READS: z.coerce.number().int().positive().default(120),
  RATE_LIMIT_STATUS_WINDOW_SECONDS: z.coerce.number().int().positive().default(60),
  SCAN_USER_AGENT: z
    .string()
    .min(1)
    .default('SEODoctorBot/1.0 (+https://example.com/seo-doctor-bot)'),
  SCAN_WORKER_CONCURRENCY: z.coerce.number().int().positive().max(20).default(2),
  SITE_SCAN_WORKER_CONCURRENCY: z.coerce.number().int().positive().max(5).default(1),
  /** Optional server cap for multi-page scans. 0 or unset means unlimited. */
  CRAWL_MAX_PAGES_LIMIT: optionalNonNegativeInt,
  /** Number of URLs claimed & evaluated per persistent-queue batch (keeps memory flat). */
  CRAWL_BATCH_SIZE: z.coerce.number().int().min(1).max(100).default(10),
  CRAWL_CONCURRENCY: z.coerce.number().int().positive().max(5).default(2),
  CRAWL_HOST_DELAY_MS: z.coerce.number().int().min(0).max(10000).default(350),
  CRAWL_BACKOFF_MAX_RETRIES: z.coerce.number().int().min(0).max(5).default(2),
  FETCH_TIMEOUT_MS: z.coerce.number().int().positive().max(60000).default(10000),
  FETCH_MAX_BYTES: z.coerce.number().int().positive().max(10 * 1024 * 1024).default(2 * 1024 * 1024),
  AUX_FETCH_MAX_BYTES: z.coerce.number().int().positive().max(2 * 1024 * 1024).default(256 * 1024),
  MAX_REDIRECTS: z.coerce.number().int().min(0).max(10).default(5),
  MAX_BROKEN_LINK_CHECKS: z.coerce.number().int().min(0).max(100).default(25),
  PLAYWRIGHT_ENABLED: booleanFromEnv,
  PLAYWRIGHT_TIMEOUT_MS: z.coerce.number().int().positive().max(60000).default(20000),
  PLAYWRIGHT_PROXY_MAX_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .max(50 * 1024 * 1024)
    .default(10 * 1024 * 1024),
  CRUX_API_KEY: z.string().optional(),
  PAGESPEED_API_KEY: z.string().optional(),
  LLM_PROVIDER: z.enum(['mock', 'gemini']).default('mock'),
  LLM_API_KEY: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().trim().min(1).default('gemini-3.5-flash-lite'),
  GEMINI_THINKING_LEVEL: z.enum(['MINIMAL', 'LOW', 'MEDIUM', 'HIGH']).default('MINIMAL'),
  LLM_TIMEOUT_MS: z.coerce.number().int().positive().max(60000).default(15000),
  LLM_MAX_INPUT_CHARS: z.coerce.number().int().positive().max(12000).default(2000),
  LLM_MAX_OUTPUT_TOKENS: z.coerce.number().int().positive().max(8192).default(2048),
  LLM_MAX_IMAGE_BYTES: z.coerce.number().int().positive().max(5 * 1024 * 1024).default(2 * 1024 * 1024),
  RATE_LIMIT_MAX_LLM_SUGGESTIONS: z.coerce.number().int().positive().default(15),
  RATE_LIMIT_LLM_WINDOW_SECONDS: z.coerce.number().int().positive().default(3600),
  LLM_DAILY_MAX_REQUESTS_PER_CLIENT: z.coerce.number().int().positive().default(30),
  LLM_DAILY_MAX_TOKENS_PER_CLIENT: z.coerce.number().int().positive().default(50000),
  LLM_DAILY_MAX_TOKENS_GLOBAL: z.coerce.number().int().positive().default(200000),
  // Auth.js (Google OAuth + MongoDB database sessions)
  AUTH_SECRET: z.string().optional(),
  AUTH_GOOGLE_ID: z.string().optional(),
  AUTH_GOOGLE_SECRET: z.string().optional(),
  AUTH_URL: z.string().optional(),
  // Configurable plan limits (single source of truth in src/lib/plans.ts)
  PLAN_FREE_MAX_PAGES: z.coerce.number().int().positive().default(50),
  PLAN_FREE_SITE_SCANS_PER_WEEK: z.coerce.number().int().min(0).default(3),
  PLAN_FREE_AI_SUGGESTIONS_PER_MONTH: z.coerce.number().int().min(0).default(5),
  PLAN_PRO_MAX_PAGES: z.coerce.number().int().positive().default(2000),
  PLAN_PRO_SITE_SCANS_PER_MONTH: z.coerce.number().int().min(0).default(30),
  PLAN_PRO_AI_SUGGESTIONS_PER_MONTH: z.coerce.number().int().min(0).default(100),
  PLAN_AGENCY_MAX_PAGES: z.coerce.number().int().positive().default(10000),
  PLAN_AGENCY_SITE_SCANS_PER_MONTH: z.coerce.number().int().min(0).default(200),
  PLAN_AGENCY_AI_SUGGESTIONS_PER_MONTH: z.coerce.number().int().min(0).default(500),
  // Content SEO Analyzer limits (paid plans only; Free is explicitly 0)
  PLAN_FREE_CONTENT_ANALYSES_PER_MONTH: z.coerce.number().int().min(0).default(0),
  PLAN_PRO_CONTENT_ANALYSES_PER_MONTH: z.coerce.number().int().min(0).default(30),
  PLAN_AGENCY_CONTENT_ANALYSES_PER_MONTH: z.coerce.number().int().min(0).default(150),
  CONTENT_ANALYSIS_MAX_CHARS: z.coerce.number().int().positive().max(250000).default(100000),
  RATE_LIMIT_MAX_CONTENT_ANALYSES: z.coerce.number().int().positive().default(20),
  RATE_LIMIT_CONTENT_ANALYSIS_WINDOW_SECONDS: z.coerce.number().int().positive().default(3600),
  // Prepaid pass prices in INR (no auto-renewal)
  PLAN_PRO_PRICE_30D_INR: z.coerce.number().int().positive().default(299),
  PLAN_PRO_PRICE_1Y_INR: z.coerce.number().int().positive().default(4500),
  PLAN_AGENCY_PRICE_30D_INR: z.coerce.number().int().positive().default(2999),
  PLAN_AGENCY_PRICE_1Y_INR: z.coerce.number().int().positive().default(46500),
  // BTCPay Server (regtest or testnet ONLY until mainnet is explicitly approved)
  BTCPAY_NETWORK: z.enum(['regtest', 'testnet']).default('testnet'),
  BTCPAY_URL: z.string().optional(),
  BTCPAY_STORE_ID: z.string().optional(),
  BTCPAY_API_KEY: z.string().optional(),
  BTCPAY_WEBHOOK_SECRET: z.string().optional(),
  BTCPAY_INVOICE_EXPIRATION_MINUTES: z.coerce.number().int().min(5).max(1440).default(15),
  BTCPAY_TIMEOUT_MS: z.coerce.number().int().positive().max(30000).default(10000),
  BTCPAY_MAX_OPEN_INVOICES_PER_USER: z.coerce.number().int().positive().max(20).default(3),
  RATE_LIMIT_MAX_CHECKOUTS: z.coerce.number().int().positive().default(10),
  RATE_LIMIT_CHECKOUT_WINDOW_SECONDS: z.coerce.number().int().positive().default(3600),
  RATE_LIMIT_MAX_PAYMENT_RECHECKS: z.coerce.number().int().positive().default(20),
  RATE_LIMIT_PAYMENT_RECHECK_WINDOW_SECONDS: z.coerce.number().int().positive().default(3600),
});

export type AppEnv = z.infer<typeof envSchema>;

let cachedEnv: AppEnv | null = null;

export function getEnv(overrides?: NodeJS.ProcessEnv): AppEnv {
  if (overrides) {
    return envSchema.parse(overrides);
  }
  if (!cachedEnv) {
    cachedEnv = envSchema.parse(process.env);
  }
  return cachedEnv;
}

export function resetEnvCache(): void {
  cachedEnv = null;
}

export function getTrustedProxyList(raw?: string): string[] {
  const source = raw ?? getEnv().TRUSTED_PROXY_IPS;
  return source
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

const DEV_FALLBACK_SECRET = 'seo-doctor-dev-only-insecure-hmac-secret';

export function getIpHashSecret(env?: AppEnv): string {
  const resolved = env ?? getEnv();
  const secret = resolved.IP_HASH_SECRET?.trim();
  if (secret && secret.length >= 16) {
    return secret;
  }
  if (resolved.NODE_ENV === 'production') {
    throw new Error('IP_HASH_SECRET must be set to a strong secret (at least 16 characters) in production.');
  }
  return DEV_FALLBACK_SECRET;
}

let rateLimitWarningLogged = false;

export function resetRateLimitWarningFlag(): void {
  rateLimitWarningLogged = false;
}

function parseDisableRateLimitFlag(raw: string | undefined): boolean {
  if (!raw) return false;
  const normalized = raw.trim().toLowerCase();
  return normalized === 'true' || normalized === '1';
}

/**
 * Returns true ONLY when DISABLE_RATE_LIMIT is true/1 AND NODE_ENV is
 * explicitly set to "development" (never inferred from defaults, client IP,
 * or Host header). If DISABLE_RATE_LIMIT is set in any other environment,
 * rate limiting remains enabled and a warning is logged.
 */
export function isRateLimitDisabled(
  rawEnv: Record<string, string | undefined> = process.env,
  options: { warn?: (message: string) => void; alwaysLog?: boolean } = {}
): boolean {
  const requested = parseDisableRateLimitFlag(rawEnv.DISABLE_RATE_LIMIT);
  if (!requested) {
    return false;
  }

  const warn = options.warn ?? ((message: string) => console.warn(message));
  const rawNodeEnv = rawEnv.NODE_ENV;
  const isDefaultEnv = rawEnv === process.env;
  const shouldLog = options.alwaysLog === true || !isDefaultEnv || !rateLimitWarningLogged;

  if (rawNodeEnv === 'development') {
    if (options.alwaysLog === true) {
      warn(
        '[security] Scan rate limiting is DISABLED (DISABLE_RATE_LIMIT=true, NODE_ENV=development). Do not use this in production.'
      );
    }
    return true;
  }

  if (shouldLog) {
    if (isDefaultEnv) {
      rateLimitWarningLogged = true;
    }
    warn(
      `[security] DISABLE_RATE_LIMIT=true was ignored because NODE_ENV is ${rawNodeEnv ? `"${rawNodeEnv}"` : 'unset'} (must be explicitly "development"). Scan rate limiting remains ENABLED.`
    );
  }
  return false;
}
