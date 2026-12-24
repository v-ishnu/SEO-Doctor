import mongoose from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BtcpayClient } from '@/lib/services/btcpay';
import {
  applyManualPaymentReview,
  reconcileBtcpayInvoice,
} from '@/lib/services/paymentReconcile';

interface MemPayment {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  invoiceId: string;
  plan: 'pro' | 'agency';
  duration: '30d' | '1y';
  durationDays: number;
  amountInr: number;
  expectedBtc: string | null;
  amountBtc: string | null;
  exchangeRateInrPerBtc: number | null;
  status: string;
  btcpayStatus: string | null;
  additionalStatus: string | null;
  paidLate: boolean;
  paidOver: boolean;
  paidPartial: boolean;
  activated: boolean;
  activatedAt: Date | null;
  periodStart: Date | null;
  periodEnd: Date | null;
  reviewReason: string | null;
  reviewedAt: Date | null;
  reviewNote: string | null;
  processedEventIds: string[];
  settledAt: Date | null;
}

interface MemUser {
  _id: mongoose.Types.ObjectId;
  plan: 'free' | 'pro' | 'agency';
  planExpiresAt: Date | null;
}

let payments = new Map<string, MemPayment>();
let users = new Map<string, MemUser>();
let subscriptions = new Map<string, Record<string, unknown>>();
let subHistory: Record<string, unknown>[] = [];
let quotaAllocations = new Map<string, Record<string, unknown>>();
let monthlyCycles = new Map<string, Record<string, unknown>>();

vi.mock('@/lib/models/Payment', () => ({
  PaymentModel: {
    findOne: (filter: { invoiceId?: string }) => ({
      lean: async () => (filter.invoiceId ? payments.get(filter.invoiceId) ?? null : null),
    }),
    findById: (id: mongoose.Types.ObjectId) => ({
      lean: async () => [...payments.values()].find((p) => p._id.equals(id)) ?? null,
    }),
    findOneAndUpdate: (
      filter: { _id: mongoose.Types.ObjectId; activated?: boolean; status?: { $ne?: string } },
      update: { $set?: Partial<MemPayment>; $addToSet?: { processedEventIds?: string } }
    ) => ({
      lean: async () => {
        const doc = [...payments.values()].find((p) => p._id.equals(filter._id));
        if (!doc) return null;
        if (filter.activated !== undefined && doc.activated !== filter.activated) return null;
        if (filter.status?.$ne && doc.status === filter.status.$ne) return null;
        if (update.$set) Object.assign(doc, update.$set);
        if (update.$addToSet?.processedEventIds) {
          if (!doc.processedEventIds.includes(update.$addToSet.processedEventIds)) {
            doc.processedEventIds.push(update.$addToSet.processedEventIds);
          }
        }
        return { ...doc, processedEventIds: [...doc.processedEventIds] };
      },
    }),
  },
}));

vi.mock('@/lib/models/User', () => ({
  UserModel: {
    findById: (id: mongoose.Types.ObjectId) => ({
      lean: async () => users.get(id.toString()) ?? null,
    }),
    findByIdAndUpdate: async (
      id: mongoose.Types.ObjectId,
      update: { $set: Partial<MemUser> }
    ) => {
      const u = users.get(id.toString());
      if (u) Object.assign(u, update.$set);
      return u ?? null;
    },
  },
}));

vi.mock('@/lib/models/Subscription', () => ({
  SubscriptionModel: {
    findOneAndUpdate: async (
      filter: { userId: mongoose.Types.ObjectId },
      update: { $set?: Record<string, unknown>; $setOnInsert?: Record<string, unknown> }
    ) => {
      const key = filter.userId.toString();
      const prev = subscriptions.get(key) ?? {};
      const next = {
        ...prev,
        ...(prev.subscriptionId ? {} : update.$setOnInsert ?? {}),
        ...(update.$set ?? {}),
        userId: filter.userId,
      };
      subscriptions.set(key, next);
      return next;
    },
    updateOne: async () => ({ modifiedCount: 1 }),
  },
}));

vi.mock('@/lib/models/QuotaAllocation', () => ({
  QuotaAllocationModel: {
    create: async (doc: Record<string, unknown>) => {
      const ref = String(doc.allocationRef);
      if (quotaAllocations.has(ref)) {
        const err = Object.assign(new Error('Duplicate key'), { code: 11000 });
        throw err;
      }
      quotaAllocations.set(ref, doc);
      return { toObject: () => doc };
    },
    findOne: (filter: { allocationRef?: string }) => ({
      lean: async () => (filter.allocationRef ? quotaAllocations.get(filter.allocationRef) ?? null : null),
    }),
  },
}));

vi.mock('@/lib/models/MonthlyQuotaCycle', () => ({
  MonthlyQuotaCycleModel: {
    updateOne: async (
      filter: { subscriptionId: string; quotaType: string; billingPeriodStart: Date },
      update: { $setOnInsert?: Record<string, unknown> }
    ) => {
      const key = `${filter.subscriptionId}:${filter.quotaType}:${filter.billingPeriodStart.toISOString()}`;
      if (!monthlyCycles.has(key) && update.$setOnInsert) {
        monthlyCycles.set(key, update.$setOnInsert);
      }
      return { upsertedCount: 1 };
    },
    updateMany: async () => ({ modifiedCount: 0 }),
    findOne: () => ({ lean: async () => null }),
  },
}));

vi.mock('@/lib/models/UsageQuota', () => ({
  UsageQuotaModel: {
    updateOne: async () => ({ upsertedCount: 1 }),
  },
}));

vi.mock('@/lib/models/SubscriptionHistory', () => ({
  SubscriptionHistoryModel: {
    create: async (doc: Record<string, unknown>) => {
      subHistory.push(doc);
      return doc;
    },
  },
}));

function makeClient(
  status: string,
  additionalStatus: string,
  totalPaid: string,
  shouldThrow = false
): BtcpayClient {
  return {
    network: 'testnet',
    storeId: 'store_1',
    createInvoice: async () => {
      throw new Error('unused');
    },
    getInvoice: async (id) => {
      if (shouldThrow) throw new Error('BTCPay unreachable');
      return {
        id,
        amount: '299',
        currency: 'INR',
        status,
        additionalStatus,
        checkoutLink: 'https://btcpay.test/i/' + id,
      };
    },
    getInvoicePaymentMethods: async () => [
      {
        paymentMethodId: 'BTC-CHAIN',
        cryptoCode: 'BTC',
        amount: '0.00003738',
        totalPaid,
        rate: '8000000',
      },
    ],
  };
}

describe('reconcileBtcpayInvoice & idempotent manual review', () => {
  const userId = new mongoose.Types.ObjectId();

  beforeEach(() => {
    payments = new Map();
    subscriptions = new Map();
    subHistory = [];
    quotaAllocations = new Map();
    monthlyCycles = new Map();
    users = new Map([[userId.toString(), { _id: userId, plan: 'free', planExpiresAt: null }]]);
    payments.set('inv_test', {
      _id: new mongoose.Types.ObjectId(),
      userId,
      invoiceId: 'inv_test',
      plan: 'pro',
      duration: '30d',
      durationDays: 30,
      amountInr: 299,
      expectedBtc: '0.00003738',
      amountBtc: '0',
      exchangeRateInrPerBtc: 8000000,
      status: 'pending',
      btcpayStatus: 'New',
      additionalStatus: 'None',
      paidLate: false,
      paidOver: false,
      paidPartial: false,
      activated: false,
      activatedAt: null,
      periodStart: null,
      periodEnd: null,
      reviewReason: null,
      reviewedAt: null,
      reviewNote: null,
      processedEventIds: [],
      settledAt: null,
    });
  });

  it('never activates unless re-fetched BTCPay invoice is actually Settled', async () => {
    const res = await reconcileBtcpayInvoice({
      invoiceId: 'inv_test',
      btcpayClient: makeClient('New', 'None', '0'),
      deliveryId: 'evt-1',
    });
    expect(res.activatedNow).toBe(false);
    expect(res.status).toBe('pending');
    expect(users.get(userId.toString())?.plan).toBe('free');
  });

  it('activates strictly once under duplicate/parallel settled webhooks', async () => {
    const client = makeClient('Settled', 'None', '0.00003738');
    const [r1, r2] = await Promise.all([
      reconcileBtcpayInvoice({ invoiceId: 'inv_test', btcpayClient: client, deliveryId: 'evt-a' }),
      reconcileBtcpayInvoice({ invoiceId: 'inv_test', btcpayClient: client, deliveryId: 'evt-b' }),
    ]);
    const activatedCount = [r1, r2].filter((r) => r.activatedNow).length;
    expect(activatedCount).toBe(1);
    expect(users.get(userId.toString())?.plan).toBe('pro');
    expect(subscriptions.get(userId.toString())).toMatchObject({
      planId: 'pro',
      status: 'ACTIVE',
      paymentReference: 'inv_test',
    });
    expect(subHistory).toHaveLength(1);
    expect(quotaAllocations.size).toBe(1);
    expect(quotaAllocations.get('btcpay:inv_test')).toMatchObject({
      billingMonths: 1,
      planId: 'pro',
    });
    // Both quota types (`site_scans` and `ai_suggestions`) materialized once
    expect(monthlyCycles.size).toBe(2);
  });

  it('does NOT mark deliveryId processed when BTCPay re-fetch fails so retry succeeds (#5)', async () => {
    await expect(
      reconcileBtcpayInvoice({
        invoiceId: 'inv_test',
        btcpayClient: makeClient('Settled', 'None', '0.00003738', true),
        deliveryId: 'evt-retry',
      })
    ).rejects.toThrow('BTCPay unreachable');

    expect(payments.get('inv_test')?.processedEventIds).not.toContain('evt-retry');

    const retry = await reconcileBtcpayInvoice({
      invoiceId: 'inv_test',
      btcpayClient: makeClient('Settled', 'None', '0.00003738', false),
      deliveryId: 'evt-retry',
    });
    expect(retry.activatedNow).toBe(true);
    expect(payments.get('inv_test')?.processedEventIds).toContain('evt-retry');
  });

  it('holds activation as needs_review when a different paid plan became active (#2)', async () => {
    const activeAgency = users.get(userId.toString())!;
    activeAgency.plan = 'agency';
    activeAgency.planExpiresAt = new Date(Date.now() + 20 * 86_400_000);

    const res = await reconcileBtcpayInvoice({
      invoiceId: 'inv_test',
      btcpayClient: makeClient('Settled', 'None', '0.00003738'),
      deliveryId: 'evt-conflict',
    });
    expect(res.status).toBe('needs_review');
    expect(res.activatedNow).toBe(false);
    expect(users.get(userId.toString())?.plan).toBe('agency');
  });

  it('approves needs_review payment idempotently (safe to run twice, #1)', async () => {
    const p = payments.get('inv_test')!;
    p.status = 'needs_review';
    p.paidLate = true;

    const first = await applyManualPaymentReview({
      invoiceId: 'inv_test',
      decision: 'approve',
      note: 'Verified late tx',
    });
    expect(first.changed).toBe(true);
    expect(first.status).toBe('settled');
    const firstExpiry = users.get(userId.toString())?.planExpiresAt?.toISOString();

    const second = await applyManualPaymentReview({
      invoiceId: 'inv_test',
      decision: 'approve',
      note: 'Run again',
    });
    expect(second.changed).toBe(false);
    expect(users.get(userId.toString())?.planExpiresAt?.toISOString()).toBe(firstExpiry);
  });
});
