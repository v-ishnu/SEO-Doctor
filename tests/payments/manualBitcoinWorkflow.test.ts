import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AdminAuditLogModel } from '@/lib/models/AdminAuditLog';
import { ManualPaymentModel } from '@/lib/models/ManualPayment';
import { NotificationModel } from '@/lib/models/Notification';
import { PAYMENT_SETTINGS_ID, PaymentSettingsModel } from '@/lib/models/PaymentSettings';
import { SubscriptionHistoryModel } from '@/lib/models/SubscriptionHistory';
import { UserModel } from '@/lib/models/User';
import { getEffectiveUserPlan } from '@/lib/plans';
import {
  approveManualPayment,
  assignOrManageSubscription,
  createManualPaymentQuote,
  rejectManualPayment,
  submitManualPaymentProof,
  updatePaymentSettings,
} from '@/lib/services/manualPayments';

vi.mock('@/lib/auth', () => ({
  getSessionUser: vi.fn(async () => ({
    id: '000000000000000000000001',
    email: 'customer@example.test',
    name: 'Customer',
    image: null,
    plan: 'free',
  })),
}));

const mongoUri = process.env.MONGODB_URI;
const describeWithMongo = mongoUri ? describe : describe.skip;

describeWithMongo('Manual Bitcoin payment & admin subscription workflow', () => {
  let customerId: string;
  let adminId: string;
  const createdUserIds: mongoose.Types.ObjectId[] = [];
  const createdPaymentIds: mongoose.Types.ObjectId[] = [];

  beforeAll(async () => {
    await mongoose.connect(mongoUri!);
    await ManualPaymentModel.init();

    const admin = await UserModel.create({
      name: 'Test Admin',
      email: `manual-btc-admin-${Date.now()}@example.invalid`,
      role: 'admin',
      plan: 'free',
    });
    const customer = await UserModel.create({
      name: 'Test Customer',
      email: `manual-btc-cust-${Date.now()}@example.invalid`,
      role: 'user',
      plan: 'free',
    });
    adminId = admin._id.toString();
    customerId = customer._id.toString();
    createdUserIds.push(admin._id, customer._id);
  });

  afterAll(async () => {
    await ManualPaymentModel.deleteMany({ _id: { $in: createdPaymentIds } });
    await SubscriptionHistoryModel.deleteMany({ userId: { $in: createdUserIds } });
    await NotificationModel.deleteMany({ userId: { $in: createdUserIds } });
    await AdminAuditLogModel.deleteMany({ actorUserId: { $in: createdUserIds } });
    await UserModel.deleteMany({ _id: { $in: createdUserIds } });
    await mongoose.disconnect();
  });

  it('runs quote → submit → duplicate TXID block → separate approve → separate assign → expiry', async () => {
    const prevSettings = await PaymentSettingsModel.findById(PAYMENT_SETTINGS_ID).lean();
    try {
      await updatePaymentSettings({
        btcReceivingAddress: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
        network: 'mainnet',
        paymentInstructions: 'Send exact BTC on Bitcoin Mainnet and submit TXID plus screenshot.',
        minConfirmations: 1,
        quoteValidityMinutes: 30,
        actorUserId: adminId,
        actorEmail: 'admin@example.invalid',
      });

      const quote = await createManualPaymentQuote({
        userId: customerId,
        plan: 'pro',
        duration: '30d',
        rateProvider: async () => ({
          rateInrPerBtc: 8_000_000,
          source: 'mock',
          fetchedAt: new Date(),
        }),
      });
      createdPaymentIds.push(quote._id);
      expect(quote.status).toBe('awaiting_payment');
      expect(quote.expectedAmountBtc).toBe((quote.expectedAmountInr / 8_000_000).toFixed(8));

      const txid = `${Date.now().toString(16).padStart(16, '0')}${'b'.repeat(48)}`;
      const submitted = await submitManualPaymentProof({
        userId: customerId,
        paymentReference: quote.paymentReference,
        transactionId: txid,
        submittedAmountBtc: quote.expectedAmountBtc,
        screenshotFilename: '550e8400-e29b-41d4-a716-446655440000.png',
        screenshotMimeType: 'image/png',
        screenshotSizeBytes: 1234,
      });
      expect(submitted.status).toBe('pending');

      // Duplicate TXID on a second quote must fail
      const quote2 = await createManualPaymentQuote({
        userId: customerId,
        plan: 'agency',
        duration: '30d',
        rateProvider: async () => ({
          rateInrPerBtc: 8_000_000,
          source: 'mock',
          fetchedAt: new Date(),
        }),
      });
      createdPaymentIds.push(quote2._id);
      await expect(
        submitManualPaymentProof({
          userId: customerId,
          paymentReference: quote2.paymentReference,
          transactionId: txid,
          submittedAmountBtc: quote2.expectedAmountBtc,
          screenshotFilename: '550e8400-e29b-41d4-a716-446655440001.png',
          screenshotMimeType: 'image/png',
          screenshotSizeBytes: 1234,
        })
      ).rejects.toThrow(/already been submitted|already been used/i);

      // Rejection requires reason and keeps history
      const rejected = await rejectManualPayment({
        paymentId: quote2._id.toString(),
        actorUserId: adminId,
        actorEmail: 'admin@example.invalid',
        rejectionReason: 'Duplicate transaction ID',
      });
      expect(rejected.status).toBe('rejected');

      // Separate approve MUST NOT auto-activate subscription
      const approved = await approveManualPayment({
        paymentId: quote._id.toString(),
        actorUserId: adminId,
        actorEmail: 'admin@example.invalid',
        adminNote: 'Verified on explorer',
      });
      expect(approved.status).toBe('approved');
      expect(approved.subscriptionAssigned).toBe(false);
      const userBeforeAssign = await UserModel.findById(customerId).lean();
      expect(userBeforeAssign?.plan).toBe('free');

      // Separate assign subscription activates the plan & records SubscriptionHistory
      const start = new Date();
      const end = new Date(start.getTime() + 30 * 86_400_000);
      await assignOrManageSubscription({
        userId: customerId,
        planId: 'pro',
        action: 'assign',
        startDate: start,
        endDate: end,
        paymentId: quote._id.toString(),
        actorUserId: adminId,
        actorEmail: 'admin@example.invalid',
      });
      const userAfterAssign = await UserModel.findById(customerId).lean();
      expect(userAfterAssign?.plan).toBe('pro');
      expect(getEffectiveUserPlan(userAfterAssign).plan).toBe('pro');

      // Expiry automatically reverts effective plan to free
      expect(
        getEffectiveUserPlan(userAfterAssign, new Date(end.getTime() + 60_000)).plan
      ).toBe('free');

      const historyCount = await SubscriptionHistoryModel.countDocuments({
        userId: new mongoose.Types.ObjectId(customerId),
      });
      expect(historyCount).toBe(1);
    } finally {
      if (prevSettings) {
        await PaymentSettingsModel.replaceOne({ _id: PAYMENT_SETTINGS_ID }, prevSettings, {
          upsert: true,
        });
      } else {
        await PaymentSettingsModel.deleteOne({ _id: PAYMENT_SETTINGS_ID });
      }
    }
  });
});
