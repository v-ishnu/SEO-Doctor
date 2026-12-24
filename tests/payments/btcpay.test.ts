import crypto from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { getEnv } from '@/lib/env';
import { buildCsvDocument } from '@/lib/export/csv';
import { getEffectiveUserPlan, getPassOffer } from '@/lib/plans';
import {
  assertTestNetwork,
  verifyBtcpayWebhookSignature,
} from '@/lib/services/btcpay';
import {
  checkPlanSwitchConflict,
  classifyBtcpayInvoiceState,
  computeExtendedPassWindow,
  extractBtcPaymentDetails,
} from '@/lib/services/paymentReconcile';
import { assertCliOnly } from '../../scripts/review-payment';

vi.mock('@/lib/auth', () => ({
  getSessionUser: vi.fn(async () => null),
}));

vi.mock('@/lib/db/mongoose', () => ({
  connectToDatabase: vi.fn(async () => undefined),
}));

vi.mock('@/lib/services/paymentConfig', () => ({
  resolveBtcpayConfig: vi.fn(async () => ({
    enabled: true,
    configured: true,
    source: 'env',
    config: {
      network: 'testnet',
      baseUrl: 'https://btcpay.test',
      storeId: 'store_123',
      apiKey: 'key_123',
      webhookSecret: 'wh_secret_123',
      expirationMinutes: 15,
      timeoutMs: 10000,
    },
  })),
}));

describe('BTCPay Server payments, pricing, security, and edge cases', () => {
  it('loads approved INR prepaid pass prices from env config', () => {
    const env = getEnv({ NODE_ENV: 'test' });
    expect(getPassOffer('pro', '30d', env).amountInr).toBe(299);
    expect(getPassOffer('pro', '1y', env).amountInr).toBe(4500);
    expect(getPassOffer('agency', '30d', env).amountInr).toBe(2999);
    expect(getPassOffer('agency', '1y', env).amountInr).toBe(46500);
  });

  it('allows regtest/testnet only and rejects mainnet', () => {
    expect(assertTestNetwork('regtest')).toBe('regtest');
    expect(assertTestNetwork('testnet')).toBe('testnet');
    expect(() => assertTestNetwork('mainnet')).toThrow(/blocked/i);
    expect(() => getEnv({ NODE_ENV: 'test', BTCPAY_NETWORK: 'mainnet' })).toThrow();
  });

  it('verifies BTCPay-Sig HMAC-SHA256 webhook signatures strictly', () => {
    const secret = 'test-webhook-secret';
    const body = JSON.stringify({ deliveryId: 'd1', invoiceId: 'inv_1', type: 'InvoiceSettled' });
    const sig = `sha256=${crypto.createHmac('sha256', secret).update(body, 'utf8').digest('hex')}`;

    expect(verifyBtcpayWebhookSignature(body, sig, secret)).toBe(true);
    expect(verifyBtcpayWebhookSignature(`${body} `, sig, secret)).toBe(false);
    expect(verifyBtcpayWebhookSignature(body, sig, 'wrong-secret')).toBe(false);
    expect(verifyBtcpayWebhookSignature(body, null, secret)).toBe(false);
    expect(verifyBtcpayWebhookSignature(body, 'sha256=bad', secret)).toBe(false);
  });

  it('handles settled, overpaid, underpaid, late, and expired-with-BTC invoices correctly', () => {
    const rateMethods = (amount: string, totalPaid: string) =>
      extractBtcPaymentDetails([
        { paymentMethodId: 'BTC-CHAIN', cryptoCode: 'BTC', amount, totalPaid, rate: '8000000' },
      ]);

    // Standard settled
    expect(
      classifyBtcpayInvoiceState({
        invoice: { status: 'Settled', additionalStatus: 'None' },
        amounts: rateMethods('0.00003738', '0.00003738'),
      })
    ).toMatchObject({ status: 'settled', shouldActivate: true, paidOver: false, paidLate: false });

    // Overpaid settled -> activates and flags paidOver
    expect(
      classifyBtcpayInvoiceState({
        invoice: { status: 'Settled', additionalStatus: 'PaidOver' },
        amounts: rateMethods('0.00003738', '0.00005000'),
      })
    ).toMatchObject({ status: 'settled', shouldActivate: true, paidOver: true });

    // Underpaid / PaidPartial -> does NOT activate
    expect(
      classifyBtcpayInvoiceState({
        invoice: { status: 'Settled', additionalStatus: 'PaidPartial' },
        amounts: rateMethods('0.00003738', '0.00002000'),
      })
    ).toMatchObject({ status: 'underpaid', shouldActivate: false, paidPartial: true });

    // Late payment -> ALWAYS held as needs_review, NO auto-activation
    expect(
      classifyBtcpayInvoiceState({
        invoice: { status: 'Settled', additionalStatus: 'PaidLate' },
        amounts: rateMethods('0.00003738', '0.00003738'),
      })
    ).toMatchObject({ status: 'needs_review', shouldActivate: false, paidLate: true });

    // Change #3: Expired invoice with partial BTC -> underpaid (NOT bare expired)
    expect(
      classifyBtcpayInvoiceState({
        invoice: { status: 'Expired', additionalStatus: 'PaidPartial' },
        amounts: rateMethods('0.00003738', '0.00001000'),
      })
    ).toMatchObject({ status: 'underpaid', shouldActivate: false, paidPartial: true });

    // Change #3: Expired invoice with full BTC -> needs_review (NOT bare expired)
    expect(
      classifyBtcpayInvoiceState({
        invoice: { status: 'Expired', additionalStatus: 'None' },
        amounts: rateMethods('0.00003738', '0.00003738'),
      })
    ).toMatchObject({ status: 'needs_review', shouldActivate: false });

    // Expired with 0 BTC -> expired
    expect(
      classifyBtcpayInvoiceState({
        invoice: { status: 'Expired', additionalStatus: 'None' },
        amounts: rateMethods('0.00003738', '0'),
      })
    ).toMatchObject({ status: 'expired', shouldActivate: false });
  });

  it('blocks switching to a different active plan (#2), extends same-plan renewals, and expires to free', () => {
    const now = new Date('2026-12-23T00:00:00.000Z');
    const future = new Date('2027-01-22T00:00:00.000Z');
    const past = new Date('2026-12-01T00:00:00.000Z');

    // Different paid plan while active -> conflict!
    expect(
      checkPlanSwitchConflict({
        currentPlan: 'pro',
        currentExpiresAt: future,
        requestedPlan: 'agency',
        now,
      }).conflict
    ).toBe(true);

    // Same plan while active -> allowed and extends existing expiry
    expect(
      checkPlanSwitchConflict({
        currentPlan: 'pro',
        currentExpiresAt: future,
        requestedPlan: 'pro',
        now,
      }).conflict
    ).toBe(false);

    const renewed = computeExtendedPassWindow({
      currentPlan: 'pro',
      currentExpiresAt: future,
      purchasedPlan: 'pro',
      durationDays: 30,
      now,
    });
    expect(renewed.periodStart.toISOString()).toBe(future.toISOString());
    expect(renewed.periodEnd.toISOString()).toBe('2027-02-21T00:00:00.000Z');

    // Expired paid plan reverts to free automatically
    expect(getEffectiveUserPlan({ plan: 'pro', planExpiresAt: past }, now)).toMatchObject({
      plan: 'free',
      expired: true,
    });
    expect(
      checkPlanSwitchConflict({
        currentPlan: 'pro',
        currentExpiresAt: past,
        requestedPlan: 'agency',
        now,
      }).conflict
    ).toBe(false);
  });

  it('blocks unauthenticated checkout requests (401) and rejects invalid webhook signatures (401)', async () => {
    Object.assign(process.env, {
      BTCPAY_NETWORK: 'testnet',
      BTCPAY_URL: 'https://btcpay.test',
      BTCPAY_STORE_ID: 'store_123',
      BTCPAY_API_KEY: 'key_123',
      BTCPAY_WEBHOOK_SECRET: 'wh_secret_123',
    });
    const { resetEnvCache } = await import('@/lib/env');
    resetEnvCache();

    const { POST: checkoutPost } = await import('@/app/api/payments/checkout/route');
    const checkoutRes = await checkoutPost(
      new Request('http://localhost:3000/api/payments/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ plan: 'pro', duration: '30d', amountInr: 1 }),
      })
    );
    expect(checkoutRes.status).toBe(401);

    const { POST: webhookPost } = await import('@/app/api/payments/btcpay/webhook/route');
    const whRes = await webhookPost(
      new Request('http://localhost:3000/api/payments/btcpay/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'btcpay-sig': 'sha256=' + '0'.repeat(64) },
        body: JSON.stringify({ invoiceId: 'inv_1', type: 'InvoiceSettled' }),
      })
    );
    expect(whRes.status).toBe(401);
  });

  it('enforces CLI-only execution of scripts/review-payment.ts (#1)', () => {
    expect(() =>
      assertCliOnly('/some/api/route.ts', 'file:///project/scripts/review-payment.ts')
    ).toThrow(/command line/i);
  });

  it('exports formula-injection-safe accounting CSV', () => {
    const csv = buildCsvDocument(
      ['invoice_id', 'amount_btc', 'amount_inr', 'date'],
      [['=inv_evil', '0.00003738', 299, '2026-12-23T00:00:00.000Z']]
    );
    expect(csv).toContain("'=inv_evil");
    expect(csv).toContain('0.00003738');
    expect(csv).toContain('299');
  });
});
