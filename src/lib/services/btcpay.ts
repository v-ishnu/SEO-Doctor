import crypto from 'node:crypto';
import { getEnv, type AppEnv } from '@/lib/env';
import type { PaymentNetwork } from '@/lib/models/Payment';
import type { PaidPlan, PassDuration } from '@/lib/plans';

export class BtcpayConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BtcpayConfigError';
  }
}

export class BtcpayApiError extends Error {
  public readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'BtcpayApiError';
    this.status = status;
  }
}

export interface BtcpayConfig {
  network: PaymentNetwork;
  baseUrl: string;
  storeId: string;
  apiKey: string;
  webhookSecret: string;
  expirationMinutes: number;
  timeoutMs: number;
}

export interface BtcpayInvoice {
  id: string;
  storeId?: string;
  amount: string;
  currency: string;
  status: string;
  additionalStatus: string;
  checkoutLink: string | null;
  createdTime?: number;
  expirationTime?: number;
  metadata?: Record<string, unknown>;
}

export interface BtcpayPaymentMethod {
  paymentMethodId?: string;
  cryptoCode?: string;
  rate?: string;
  amount?: string;
  due?: string;
  totalPaid?: string;
  networkFee?: string;
  payments?: Array<{
    id?: string;
    status?: string;
    value?: string;
    fee?: string;
  }>;
}

export interface BtcpayClient {
  network: PaymentNetwork;
  storeId: string;
  createInvoice(params: {
    amountInr: number;
    currency: 'INR';
    orderId: string;
    plan: PaidPlan;
    duration: PassDuration;
    userId: string;
    redirectUrl: string;
    expirationMinutes?: number;
  }): Promise<BtcpayInvoice>;
  getInvoice(invoiceId: string): Promise<BtcpayInvoice>;
  getInvoicePaymentMethods(invoiceId: string): Promise<BtcpayPaymentMethod[]>;
}

/**
 * Enforces regtest/testnet-only operation until mainnet is explicitly approved.
 */
export function assertTestNetwork(rawNetwork: string | undefined): PaymentNetwork {
  const normalized = (rawNetwork ?? 'testnet').trim().toLowerCase();
  if (normalized === 'mainnet') {
    throw new BtcpayConfigError(
      'BTCPAY_NETWORK=mainnet is blocked. Use "regtest" or "testnet" until mainnet is explicitly approved.'
    );
  }
  if (normalized !== 'regtest' && normalized !== 'testnet') {
    throw new BtcpayConfigError(
      `Invalid BTCPAY_NETWORK "${rawNetwork}". Allowed values: "regtest" or "testnet".`
    );
  }
  return normalized;
}

export function getBtcpayConfig(env?: AppEnv): BtcpayConfig {
  const e = env ?? getEnv();
  const network = assertTestNetwork(e.BTCPAY_NETWORK);
  const baseUrl = e.BTCPAY_URL?.trim().replace(/\/+$/, '') ?? '';
  const storeId = e.BTCPAY_STORE_ID?.trim() ?? '';
  const apiKey = e.BTCPAY_API_KEY?.trim() ?? '';
  const webhookSecret = e.BTCPAY_WEBHOOK_SECRET?.trim() ?? '';

  if (!baseUrl || !storeId || !apiKey) {
    throw new BtcpayConfigError(
      'BTCPay Server is not configured. Set BTCPAY_URL, BTCPAY_STORE_ID, and BTCPAY_API_KEY in .env.'
    );
  }
  if (!/^https?:\/\//i.test(baseUrl)) {
    throw new BtcpayConfigError('BTCPAY_URL must start with http:// or https://.');
  }

  return {
    network,
    baseUrl,
    storeId,
    apiKey,
    webhookSecret,
    expirationMinutes: e.BTCPAY_INVOICE_EXPIRATION_MINUTES,
    timeoutMs: e.BTCPAY_TIMEOUT_MS,
  };
}

export function isBtcpayConfigured(env?: AppEnv): boolean {
  try {
    getBtcpayConfig(env);
    return true;
  } catch {
    return false;
  }
}

/**
 * Verifies BTCPay Server's `BTCPay-Sig: sha256=<hex>` header against the exact
 * raw request body using HMAC-SHA256 and constant-time comparison.
 */
export function verifyBtcpayWebhookSignature(
  rawBody: string,
  signatureHeader: string | null | undefined,
  secret: string | null | undefined
): boolean {
  if (!signatureHeader || !secret) return false;
  const trimmedSecret = secret.trim();
  if (trimmedSecret.length === 0) return false;

  const trimmedSig = signatureHeader.trim();
  const match = /^sha256=([0-9a-fA-F]{64})$/.exec(trimmedSig);
  if (!match) return false;

  const providedHex = match[1]!.toLowerCase();
  const expectedHex = crypto
    .createHmac('sha256', trimmedSecret)
    .update(rawBody, 'utf8')
    .digest('hex');

  const a = Buffer.from(providedHex, 'hex');
  const b = Buffer.from(expectedHex, 'hex');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Least-privilege BTCPay Server Greenfield API v1 client.
 * Requires ONLY store permissions:
 * - `btcpay.store.cancreateinvoice`
 * - `btcpay.store.canviewinvoices`
 * Never asks for, accepts, or stores wallet private keys or seed phrases.
 */
export function createBtcpayClient(config?: BtcpayConfig): BtcpayClient {
  const cfg = config ?? getBtcpayConfig();

  async function requestJson<T>(path: string, init: RequestInit): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);
    try {
      const res = await fetch(`${cfg.baseUrl}${path}`, {
        ...init,
        signal: controller.signal,
        headers: {
          Authorization: `token ${cfg.apiKey}`,
          'Content-Type': 'application/json',
          ...(init.headers ?? {}),
        },
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new BtcpayApiError(
          `BTCPay API ${res.status}: ${text.slice(0, 200) || res.statusText}`,
          res.status
        );
      }
      return (await res.json()) as T;
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    network: cfg.network,
    storeId: cfg.storeId,

    async createInvoice(params) {
      return requestJson<BtcpayInvoice>(
        `/api/v1/stores/${encodeURIComponent(cfg.storeId)}/invoices`,
        {
          method: 'POST',
          body: JSON.stringify({
            amount: String(params.amountInr),
            currency: params.currency,
            metadata: {
              orderId: params.orderId,
              userId: params.userId,
              plan: params.plan,
              duration: params.duration,
              network: cfg.network,
            },
            checkout: {
              expirationMinutes: params.expirationMinutes ?? cfg.expirationMinutes,
              redirectURL: params.redirectUrl,
              redirectAutomatically: false,
            },
          }),
        }
      );
    },

    async getInvoice(invoiceId) {
      return requestJson<BtcpayInvoice>(
        `/api/v1/stores/${encodeURIComponent(cfg.storeId)}/invoices/${encodeURIComponent(invoiceId)}`,
        { method: 'GET' }
      );
    },

    async getInvoicePaymentMethods(invoiceId) {
      return requestJson<BtcpayPaymentMethod[]>(
        `/api/v1/stores/${encodeURIComponent(cfg.storeId)}/invoices/${encodeURIComponent(invoiceId)}/payment-methods`,
        { method: 'GET' }
      );
    },
  };
}
