import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { AdminAuditLogModel } from '@/lib/models/AdminAuditLog';
import {
  ManualPaymentModel,
  type BitcoinNetwork,
  type ManualPaymentDocument,
} from '@/lib/models/ManualPayment';
import { NotificationModel } from '@/lib/models/Notification';
import {
  PAYMENT_SETTINGS_ID,
  PaymentSettingsModel,
  type PaymentSettingsDocument,
} from '@/lib/models/PaymentSettings';
import {
  SubscriptionModel,
  type SubscriptionLifecycleStatus,
} from '@/lib/models/Subscription';
import {
  SubscriptionHistoryModel,
  type SubscriptionHistoryStatus,
} from '@/lib/models/SubscriptionHistory';
import { UserModel } from '@/lib/models/User';
import {
  getPassOffer,
  type PaidPlan,
  type PassDuration,
  type UserPlan,
} from '@/lib/plans';
import {
  formatBtcAmount,
  isValidBtcAmountString,
  normalizeTxid,
  validateBitcoinAddress,
} from '@/lib/security/bitcoinAddress';
import {
  normalizeCryptoTxid,
  SUPPORTED_CRYPTO_NETWORKS,
  validateCryptoAddress,
  type CryptoNetworkKey,
} from '@/lib/security/cryptoAddress';
import type { BtcInrQuote } from '@/lib/services/btcPrice';
import { getInrToCryptoQuote } from '@/lib/services/cryptoRates';
import { getEnabledManualAssets, loadRawPaymentSettings } from '@/lib/services/paymentConfig';
import { addUtcMonths, allocateSubscriptionQuota } from '@/lib/services/quotaAllocations';
import {
  generateSubscriptionId,
  PLAN_NAMES,
} from '@/lib/services/subscriptions';
import { addUtcDays } from '@/lib/subscriptions/dates';

export class ManualPaymentError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number = 400
  ) {
    super(message);
    this.name = 'ManualPaymentError';
  }
}

export async function getPaymentSettings(): Promise<PaymentSettingsDocument> {
  return loadRawPaymentSettings();
}

export async function updatePaymentSettings(input: {
  btcReceivingAddress: string;
  network: BitcoinNetwork;
  paymentInstructions: string;
  minConfirmations: number;
  quoteValidityMinutes: number;
  actorUserId: string;
  actorEmail: string | null;
}): Promise<PaymentSettingsDocument> {
  const validation = validateBitcoinAddress(input.btcReceivingAddress, input.network);
  if (!validation.valid || !validation.normalized) {
    throw new ManualPaymentError(validation.reason ?? 'Invalid Bitcoin address.', 400);
  }
  const instructions = input.paymentInstructions.trim();
  if (instructions.length < 10 || instructions.length > 2000) {
    throw new ManualPaymentError('Payment instructions must be between 10 and 2000 characters.', 400);
  }
  if (!Number.isInteger(input.minConfirmations) || input.minConfirmations < 1 || input.minConfirmations > 6) {
    throw new ManualPaymentError('Minimum confirmations must be an integer between 1 and 6.', 400);
  }
  if (
    !Number.isInteger(input.quoteValidityMinutes) ||
    input.quoteValidityMinutes < 5 ||
    input.quoteValidityMinutes > 1440
  ) {
    throw new ManualPaymentError('Quote validity must be between 5 and 1440 minutes.', 400);
  }

  const previous = await PaymentSettingsModel.findById(PAYMENT_SETTINGS_ID).lean();
  const actorOid = new mongoose.Types.ObjectId(input.actorUserId);

  const updated = await PaymentSettingsModel.findOneAndUpdate(
    { _id: PAYMENT_SETTINGS_ID },
    {
      $set: {
        btcReceivingAddress: validation.normalized,
        network: input.network,
        paymentInstructions: instructions,
        minConfirmations: input.minConfirmations,
        quoteValidityMinutes: input.quoteValidityMinutes,
        supportedCurrency: 'INR',
        updatedBy: actorOid,
        updatedByEmail: input.actorEmail,
      },
    },
    { upsert: true, new: true }
  ).lean();

  await AdminAuditLogModel.create({
    actorUserId: actorOid,
    actorEmail: input.actorEmail,
    action: 'wallet_settings_updated',
    targetType: 'settings',
    targetId: PAYMENT_SETTINGS_ID,
    details: {
      previousNetwork: previous?.network ?? null,
      newNetwork: input.network,
      addressChanged: previous?.btcReceivingAddress !== validation.normalized,
      minConfirmations: input.minConfirmations,
      quoteValidityMinutes: input.quoteValidityMinutes,
    },
  });

  if (!updated) {
    throw new ManualPaymentError('Could not save wallet settings.', 500);
  }
  return updated;
}

export async function expireStaleQuotes(now: Date = new Date()): Promise<number> {
  const res = await ManualPaymentModel.updateMany(
    {
      status: 'awaiting_payment',
      quoteExpiresAt: { $lte: now },
    },
    { $set: { status: 'expired' } }
  );
  return res.modifiedCount;
}

function generatePaymentReference(): string {
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `SEOD-${stamp}-${rand}`;
}

export async function createManualPaymentQuote(input: {
  userId: string;
  plan: PaidPlan;
  duration: PassDuration;
  assetId?: string | null;
  rateProvider?: () => Promise<BtcInrQuote>;
  now?: Date;
}): Promise<ManualPaymentDocument> {
  const now = input.now ?? new Date();
  await expireStaleQuotes(now);

  const settings = await getPaymentSettings();
  if (!settings.manualCryptoEnabled) {
    throw new ManualPaymentError('Manual cryptocurrency payments are currently disabled.', 503);
  }

  const enabledAssets = getEnabledManualAssets(settings);
  if (enabledAssets.length === 0) {
    throw new ManualPaymentError(
      'Manual cryptocurrency payments are not configured yet. Please contact the administrator.',
      503
    );
  }

  const selectedAsset = input.assetId
    ? enabledAssets.find((a) => a.id === input.assetId)
    : enabledAssets[0];
  if (!selectedAsset) {
    throw new ManualPaymentError('Selected cryptocurrency or network is not available.', 400);
  }

  const addrCheck = validateCryptoAddress(selectedAsset.receivingAddress, selectedAsset.network);
  if (!addrCheck.valid || !addrCheck.normalized) {
    throw new ManualPaymentError(
      addrCheck.reason ?? 'Receiving address for this asset is invalid.',
      503
    );
  }

  // Server decides plan price from canonical env/config — never trusts client price.
  const offer = getPassOffer(input.plan, input.duration);

  const userOid = new mongoose.Types.ObjectId(input.userId);
  const openCount = await ManualPaymentModel.countDocuments({
    userId: userOid,
    status: { $in: ['awaiting_payment', 'pending'] },
    quoteExpiresAt: { $gt: now },
  });
  if (openCount >= 5) {
    throw new ManualPaymentError(
      'You already have several open payment requests. Please complete or wait for them to expire before creating another.',
      429
    );
  }

  let expectedAmountBtc: string;
  let exchangeRateInrPerBtc: number;
  let exchangeRateSource: string;
  let quoteTimestamp: Date;
  let usdEquivalent: number | null = null;
  let inrPerUsdRate: number | null = null;

  try {
    if (input.rateProvider) {
      const q = await input.rateProvider();
      expectedAmountBtc = formatBtcAmount(offer.amountInr / q.rateInrPerBtc);
      exchangeRateInrPerBtc = q.rateInrPerBtc;
      exchangeRateSource = q.source;
      quoteTimestamp = q.fetchedAt;
    } else {
      const q = await getInrToCryptoQuote({
        amountInr: offer.amountInr,
        symbol: selectedAsset.symbol,
      });
      expectedAmountBtc = q.cryptoAmount;
      exchangeRateInrPerBtc = q.inrPerCrypto;
      exchangeRateSource = q.source;
      quoteTimestamp = q.fetchedAt;
      usdEquivalent = q.usdAmount;
      inrPerUsdRate = q.inrPerUsd;
    }
  } catch (err) {
    throw new ManualPaymentError(
      err instanceof Error ? err.message : 'Unable to fetch live crypto exchange rate.',
      503
    );
  }

  const netMeta = SUPPORTED_CRYPTO_NETWORKS[selectedAsset.network];
  const quoteExpiresAt = new Date(now.getTime() + settings.quoteValidityMinutes * 60_000);
  const legacyNet: BitcoinNetwork =
    selectedAsset.network === 'bitcoin-testnet'
      ? 'testnet'
      : selectedAsset.network === 'bitcoin-regtest'
        ? 'regtest'
        : 'mainnet';

  const doc = await ManualPaymentModel.create({
    userId: userOid,
    subscriptionPlanId: offer.plan,
    duration: offer.duration,
    durationDays: offer.durationDays,
    paymentReference: generatePaymentReference(),
    paymentMethod: 'manual_crypto',
    paymentCurrency: 'INR',
    cryptoAsset: selectedAsset.symbol,
    networkKey: selectedAsset.network,
    networkLabel: selectedAsset.networkLabel || netMeta?.label || selectedAsset.network,
    assetConfigId: selectedAsset.id,
    network: netMeta?.family === 'bitcoin' ? legacyNet : selectedAsset.network,
    expectedAmountInr: offer.amountInr,
    usdEquivalent,
    inrPerUsdRate,
    expectedAmountBtc,
    submittedAmountBtc: null,
    exchangeRateInrPerBtc,
    exchangeRateSource,
    quoteTimestamp,
    quoteExpiresAt,
    btcReceivingAddress: addrCheck.normalized,
    minConfirmations: selectedAsset.minConfirmations || settings.minConfirmations,
    status: 'awaiting_payment',
  });

  return doc.toObject();
}

export async function submitManualPaymentProof(input: {
  userId: string;
  paymentReference: string;
  transactionId: string;
  submittedAmountBtc: string;
  customerNotes?: string | null;
  screenshotFilename: string;
  screenshotMimeType: string;
  screenshotSizeBytes: number;
  now?: Date;
}): Promise<ManualPaymentDocument> {
  const now = input.now ?? new Date();
  await expireStaleQuotes(now);

  const userOid = new mongoose.Types.ObjectId(input.userId);
  const existing = await ManualPaymentModel.findOne({
    paymentReference: input.paymentReference.trim(),
    userId: userOid,
  });

  if (!existing) {
    throw new ManualPaymentError('Payment request not found.', 404);
  }

  const netKey = (existing.networkKey ?? 'bitcoin-mainnet') as CryptoNetworkKey;
  const txid = normalizeCryptoTxid(input.transactionId, netKey) ?? normalizeTxid(input.transactionId);
  if (!txid) {
    throw new ManualPaymentError(
      `Invalid Transaction ID (TXID) for ${existing.networkLabel ?? existing.network}.`,
      400
    );
  }

  if (!isValidBtcAmountString(input.submittedAmountBtc)) {
    throw new ManualPaymentError(
      'Invalid crypto amount sent. Enter a positive decimal amount with up to 8 decimal places.',
      400
    );
  }
  if (existing.status === 'expired' || existing.quoteExpiresAt.getTime() <= now.getTime()) {
    if (existing.status !== 'expired') {
      existing.status = 'expired';
      await existing.save();
    }
    throw new ManualPaymentError(
      'This payment quote has expired. Please start a fresh payment request to lock a new BTC quote.',
      409
    );
  }
  if (existing.status !== 'awaiting_payment') {
    throw new ManualPaymentError(
      `Payment proof has already been submitted (current status: ${existing.status}).`,
      409
    );
  }

  const duplicate = await ManualPaymentModel.findOne({
    transactionId: txid,
    _id: { $ne: existing._id },
  })
    .select({ _id: 1 })
    .lean();
  if (duplicate) {
    throw new ManualPaymentError(
      'This Bitcoin Transaction ID (TXID) has already been submitted for another payment request.',
      409
    );
  }

  const cleanNotes = input.customerNotes?.trim().slice(0, 1000) || null;
  const submittedBtc = formatBtcAmount(Number(input.submittedAmountBtc.trim()));

  let updated: ManualPaymentDocument | null;
  try {
    updated = await ManualPaymentModel.findOneAndUpdate(
      {
        _id: existing._id,
        userId: userOid,
        status: 'awaiting_payment',
        quoteExpiresAt: { $gt: now },
      },
      {
        $set: {
          transactionId: txid,
          submittedAmountBtc: submittedBtc,
          screenshotFilename: input.screenshotFilename,
          screenshotMimeType: input.screenshotMimeType,
          screenshotSizeBytes: input.screenshotSizeBytes,
          customerNotes: cleanNotes,
          status: 'pending',
          submittedAt: now,
        },
      },
      { new: true }
    ).lean();
  } catch (err) {
    const code = (err as { code?: number }).code;
    if (code === 11000) {
      throw new ManualPaymentError(
        'This Bitcoin Transaction ID (TXID) has already been used for another payment request.',
        409
      );
    }
    throw err;
  }

  if (!updated) {
    throw new ManualPaymentError('Could not update payment request. It may have expired or changed.', 409);
  }

  await NotificationModel.create({
    userId: userOid,
    type: 'payment_submitted',
    title: 'Payment Proof Submitted',
    message: `Payment ${updated.paymentReference} is now pending admin verification. Your subscription will be activated only after blockchain confirmation and manual approval.`,
    paymentReference: updated.paymentReference,
    read: false,
  });

  return updated;
}

/**
 * Marks a pending manual payment as APPROVED (verification ONLY — does NOT activate the subscription).
 */
export async function approveManualPayment(input: {
  paymentId: string;
  actorUserId: string;
  actorEmail: string | null;
  adminNote?: string | null;
}): Promise<ManualPaymentDocument> {
  if (!mongoose.Types.ObjectId.isValid(input.paymentId)) {
    throw new ManualPaymentError('Invalid payment ID.', 400);
  }
  const paymentOid = new mongoose.Types.ObjectId(input.paymentId);
  const actorOid = new mongoose.Types.ObjectId(input.actorUserId);
  const now = new Date();
  const existing = await ManualPaymentModel.findById(paymentOid).lean();
  if (!existing) {
    throw new ManualPaymentError('Payment request not found.', 404);
  }
  if (!existing.transactionId) {
    throw new ManualPaymentError('Cannot approve a payment without a submitted TXID.', 400);
  }
  if (existing.status !== 'pending') {
    throw new ManualPaymentError(`Only pending payments can be approved (current status: ${existing.status}).`, 409);
  }

  // Re-verify no other approved payment uses the same TXID.
  const otherWithTxid = await ManualPaymentModel.findOne({
    transactionId: existing.transactionId,
    _id: { $ne: paymentOid },
  })
    .select({ _id: 1 })
    .lean();
  if (otherWithTxid) {
    throw new ManualPaymentError(
      'Duplicate TXID detected: this transaction is already linked to another payment request.',
      409
    );
  }

  const cleanNote = input.adminNote?.trim().slice(0, 1000) || null;
  const updated = await ManualPaymentModel.findOneAndUpdate(
    { _id: paymentOid, status: 'pending' },
    {
      $set: {
        status: 'approved',
        verifiedBy: actorOid,
        verifiedByEmail: input.actorEmail,
        verifiedAt: now,
        adminNote: cleanNote,
        rejectionReason: null,
      },
    },
    { new: true }
  ).lean();

  if (!updated) {
    throw new ManualPaymentError('Payment status changed concurrently. Please refresh.', 409);
  }

  await Promise.all([
    NotificationModel.create({
      userId: updated.userId,
      type: 'payment_approved',
      title: 'Payment Verified & Approved',
      message: `Your Bitcoin payment ${updated.paymentReference} has been verified and approved. An administrator will activate your ${updated.subscriptionPlanId.toUpperCase()} subscription shortly.`,
      paymentReference: updated.paymentReference,
      read: false,
    }),
    AdminAuditLogModel.create({
      actorUserId: actorOid,
      actorEmail: input.actorEmail,
      action: 'payment_approved',
      targetType: 'payment',
      targetId: updated._id.toString(),
      details: {
        paymentReference: updated.paymentReference,
        transactionId: updated.transactionId,
        expectedAmountBtc: updated.expectedAmountBtc,
        submittedAmountBtc: updated.submittedAmountBtc,
        note: cleanNote,
      },
    }),
  ]);

  return updated;
}

export async function rejectManualPayment(input: {
  paymentId: string;
  actorUserId: string;
  actorEmail: string | null;
  rejectionReason: string;
}): Promise<ManualPaymentDocument> {
  if (!mongoose.Types.ObjectId.isValid(input.paymentId)) {
    throw new ManualPaymentError('Invalid payment ID.', 400);
  }
  const reason = input.rejectionReason.trim();
  if (reason.length < 3 || reason.length > 1000) {
    throw new ManualPaymentError('A clear rejection reason (3–1000 characters) is required.', 400);
  }

  const paymentOid = new mongoose.Types.ObjectId(input.paymentId);
  const actorOid = new mongoose.Types.ObjectId(input.actorUserId);
  const now = new Date();

  const updated = await ManualPaymentModel.findOneAndUpdate(
    { _id: paymentOid, status: { $in: ['pending', 'awaiting_payment'] } },
    {
      $set: {
        status: 'rejected',
        rejectionReason: reason,
        verifiedBy: actorOid,
        verifiedByEmail: input.actorEmail,
        verifiedAt: now,
      },
    },
    { new: true }
  ).lean();

  if (!updated) {
    throw new ManualPaymentError('Payment not found or cannot be rejected in its current status.', 409);
  }

  await Promise.all([
    NotificationModel.create({
      userId: updated.userId,
      type: 'payment_rejected',
      title: 'Payment Rejected',
      message: `Your payment request ${updated.paymentReference} was rejected. Reason: ${reason}`,
      paymentReference: updated.paymentReference,
      read: false,
    }),
    AdminAuditLogModel.create({
      actorUserId: actorOid,
      actorEmail: input.actorEmail,
      action: 'payment_rejected',
      targetType: 'payment',
      targetId: updated._id.toString(),
      details: {
        paymentReference: updated.paymentReference,
        transactionId: updated.transactionId,
        rejectionReason: reason,
      },
    }),
  ]);

  return updated;
}

export async function assignOrManageSubscription(input: {
  userId: string;
  planId: UserPlan;
  action: 'assign' | 'change' | 'extend' | 'shorten' | 'renew' | 'cancel' | 'revoke';
  startDate?: Date;
  endDate?: Date | null;
  extendDays?: number;
  extendMonths?: number;
  paymentId?: string | null;
  idempotencyKey?: string | null;
  note?: string | null;
  cancellationReason?: string | null;
  actorUserId: string;
  actorEmail: string | null;
  now?: Date;
}): Promise<{
  subscriptionId: string;
  plan: UserPlan;
  status: SubscriptionLifecycleStatus;
  startDate: Date | null;
  planExpiresAt: Date | null;
  subscriptionStatus: 'none' | 'pending' | 'active' | 'expired' | 'cancelled' | 'revoked';
  quotaAllocated?: boolean;
  quotaBillingMonths?: number;
}> {
  if (!mongoose.Types.ObjectId.isValid(input.userId)) {
    throw new ManualPaymentError('Invalid user ID.', 400);
  }
  const userOid = new mongoose.Types.ObjectId(input.userId);
  const actorOid = new mongoose.Types.ObjectId(input.actorUserId);
  const now = input.now ?? new Date();

  const [targetUser, existingSub] = await Promise.all([
    UserModel.findById(userOid).lean(),
    SubscriptionModel.findOne({ userId: userOid }).lean(),
  ]);
  if (!targetUser) {
    throw new ManualPaymentError('User not found.', 404);
  }

  let linkedPayment: ManualPaymentDocument | null = null;
  if (input.paymentId) {
    if (!mongoose.Types.ObjectId.isValid(input.paymentId)) {
      throw new ManualPaymentError('Invalid payment ID.', 400);
    }
    linkedPayment = await ManualPaymentModel.findById(input.paymentId).lean();
    if (!linkedPayment) {
      throw new ManualPaymentError('Linked payment not found.', 404);
    }
    if (linkedPayment.userId.toString() !== input.userId) {
      throw new ManualPaymentError('Payment does not belong to the selected user.', 400);
    }
    if (linkedPayment.status !== 'approved') {
      throw new ManualPaymentError(
        'Only an APPROVED payment can be linked when activating a subscription.',
        409
      );
    }
    if (input.action === 'assign' && linkedPayment.subscriptionAssigned) {
      throw new ManualPaymentError(
        `Payment ${linkedPayment.paymentReference} has already been used to activate a subscription.`,
        409
      );
    }
  }

  let nextPlan: UserPlan = input.planId;
  let startDate: Date = input.startDate ?? existingSub?.startDate ?? now;
  let nextEndDate: Date | null = input.endDate ?? null;
  let allocationStart: Date | null = null;
  let allocationDurationDays: number | null = null;
  let activatedAt: Date | null = existingSub?.activatedAt ?? now;
  let cancelledAt: Date | null = null;
  let cancellationReason: string | null = null;
  let lifecycleStatus: SubscriptionLifecycleStatus = 'ACTIVE';
  let historyStatus: SubscriptionHistoryStatus = 'active';
  let subscriptionStatus: 'none' | 'pending' | 'active' | 'expired' | 'cancelled' | 'revoked' =
    'active';
  let auditAction:
    | 'subscription_assigned'
    | 'subscription_changed'
    | 'subscription_extended'
    | 'subscription_shortened'
    | 'subscription_renewed'
    | 'subscription_revoked' = 'subscription_assigned';

  if (input.action === 'revoke') {
    nextPlan = existingSub?.planId && existingSub.planId !== 'free' ? existingSub.planId : targetUser.plan;
    nextEndDate = existingSub?.endDate ?? now;
    lifecycleStatus = 'REVOKED';
    historyStatus = 'revoked';
    subscriptionStatus = 'revoked';
    cancelledAt = now;
    cancellationReason = input.cancellationReason?.trim().slice(0, 500) || input.note?.trim().slice(0, 500) || 'Revoked by administrator';
    auditAction = 'subscription_revoked';
  } else if (input.action === 'cancel') {
    nextPlan = existingSub?.planId && existingSub.planId !== 'free' ? existingSub.planId : targetUser.plan;
    nextEndDate = existingSub?.endDate ?? now;
    lifecycleStatus = 'CANCELLED';
    historyStatus = 'revoked';
    subscriptionStatus = 'cancelled';
    cancelledAt = now;
    cancellationReason = input.cancellationReason?.trim().slice(0, 500) || input.note?.trim().slice(0, 500) || 'Cancelled';
    auditAction = 'subscription_revoked';
  } else if (input.action === 'extend') {
    // Preserve remaining paid time: extend from existing active endDate if it is still in the future.
    const existingEnd =
      existingSub?.status === 'ACTIVE' && existingSub.endDate && existingSub.endDate.getTime() > now.getTime()
        ? existingSub.endDate
        : targetUser.plan !== 'free' && targetUser.planExpiresAt && targetUser.planExpiresAt.getTime() > now.getTime()
          ? targetUser.planExpiresAt
          : null;

    const base = existingEnd ?? now;
    if (input.extendMonths && Number.isInteger(input.extendMonths) && input.extendMonths > 0) {
      nextEndDate = addUtcMonths(base, input.extendMonths);
      startDate = existingSub?.startDate && existingEnd ? existingSub.startDate : now;
      allocationStart = base;
      allocationDurationDays = Math.max(
        1,
        Math.round((nextEndDate.getTime() - base.getTime()) / 86_400_000)
      );
    } else if (input.extendDays && Number.isInteger(input.extendDays) && input.extendDays > 0) {
      nextEndDate = addUtcDays(base, input.extendDays);
      startDate = existingSub?.startDate && existingEnd ? existingSub.startDate : now;
      allocationStart = base;
      allocationDurationDays = input.extendDays;
    } else if (nextEndDate) {
      allocationStart = existingEnd && nextEndDate.getTime() > existingEnd.getTime() ? existingEnd : base;
    } else {
      throw new ManualPaymentError('Provide extendMonths, extendDays, or an explicit expiration date.', 400);
    }

    if (nextPlan === 'free') {
      throw new ManualPaymentError('Cannot extend a Free plan.', 400);
    }
    if (nextEndDate.getTime() <= now.getTime()) {
      throw new ManualPaymentError('Extended expiration date must be in the future.', 400);
    }
    lifecycleStatus = 'ACTIVE';
    historyStatus = 'extended';
    subscriptionStatus = 'active';
    auditAction = 'subscription_extended';
  } else {
    // Active same-plan renewal extends from the existing expiry; expired/new/changed starts at activation.
    const activeSamePlanEnd =
      input.action === 'renew' &&
      existingSub?.status === 'ACTIVE' &&
      existingSub.planId === nextPlan &&
      existingSub.endDate &&
      existingSub.endDate.getTime() > now.getTime()
        ? existingSub.endDate
        : null;

    startDate = input.startDate ?? now;
    if (nextPlan === 'free') {
      nextEndDate = null;
      activatedAt = null;
      lifecycleStatus = 'ACTIVE';
      subscriptionStatus = 'none';
    } else {
      if (input.action === 'renew' && input.extendMonths && input.extendMonths > 0) {
        const base = activeSamePlanEnd ?? now;
        startDate = activeSamePlanEnd && existingSub?.startDate ? existingSub.startDate : now;
        nextEndDate = addUtcMonths(base, input.extendMonths);
        allocationStart = base;
        allocationDurationDays = Math.max(
          1,
          Math.round((nextEndDate.getTime() - base.getTime()) / 86_400_000)
        );
      } else if (input.action === 'renew' && input.extendDays && input.extendDays > 0) {
        const base = activeSamePlanEnd ?? now;
        startDate = activeSamePlanEnd && existingSub?.startDate ? existingSub.startDate : now;
        nextEndDate = addUtcDays(base, input.extendDays);
        allocationStart = base;
        allocationDurationDays = input.extendDays;
      } else if (activeSamePlanEnd && nextEndDate && nextEndDate.getTime() > activeSamePlanEnd.getTime()) {
        startDate = existingSub?.startDate ?? now;
        allocationStart = activeSamePlanEnd;
      } else {
        allocationStart = startDate;
        allocationDurationDays = linkedPayment?.durationDays ?? null;
      }

      if (!nextEndDate || !Number.isFinite(nextEndDate.getTime())) {
        throw new ManualPaymentError(
          'A valid UTC expiration date is required for paid plans (unlimited access is not permitted).',
          400
        );
      }
      if (nextEndDate.getTime() <= (allocationStart ?? startDate).getTime()) {
        throw new ManualPaymentError('Expiration date must be after start date.', 400);
      }
      activatedAt = now;
      if (nextEndDate.getTime() <= now.getTime()) {
        lifecycleStatus = 'EXPIRED';
        subscriptionStatus = 'expired';
      } else if (startDate.getTime() > now.getTime()) {
        lifecycleStatus = 'PENDING';
        subscriptionStatus = 'pending';
      } else {
        lifecycleStatus = 'ACTIVE';
        subscriptionStatus = 'active';
      }
    }

    if (input.action === 'change') {
      historyStatus = 'changed';
      auditAction = 'subscription_changed';
    } else if (input.action === 'shorten') {
      historyStatus = 'shortened';
      auditAction = 'subscription_shortened';
    } else if (input.action === 'renew') {
      historyStatus = 'renewed';
      auditAction = 'subscription_renewed';
    }
  }

  // User entitlement fields: revoked, cancelled, expired, or pending NEVER grant paid plan access.
  const effectiveUserPlan: UserPlan =
    lifecycleStatus === 'ACTIVE' && nextPlan !== 'free' ? nextPlan : 'free';

  const subscriptionId = existingSub?.subscriptionId ?? generateSubscriptionId(now);
  await SubscriptionModel.findOneAndUpdate(
    { userId: userOid },
    {
      $set: {
        subscriptionId,
        planId: nextPlan,
        planName: PLAN_NAMES[nextPlan],
        status: lifecycleStatus,
        startDate: nextPlan === 'free' ? null : startDate,
        endDate: nextEndDate,
        activatedAt,
        assignedBy: actorOid,
        assignedByEmail: input.actorEmail,
        paymentReference: linkedPayment?.paymentReference ?? existingSub?.paymentReference ?? null,
        autoRenew: false,
        cancelledAt,
        cancellationReason,
      },
    },
    { upsert: true, new: true }
  );

  await UserModel.updateOne(
    { _id: userOid },
    {
      $set: {
        plan: effectiveUserPlan,
        planExpiresAt: nextEndDate,
        subscriptionStatus,
      },
    }
  );

  // Idempotent quota allocation for paid activations, renewals, extensions, and upgrades.
  let quotaAllocated = false;
  let quotaBillingMonths = 0;
  const shouldAllocateQuota =
    nextPlan !== 'free' &&
    nextEndDate !== null &&
    allocationStart !== null &&
    nextEndDate.getTime() > allocationStart.getTime() &&
    (lifecycleStatus === 'ACTIVE' || lifecycleStatus === 'PENDING') &&
    (input.action === 'assign' ||
      input.action === 'extend' ||
      input.action === 'renew' ||
      input.action === 'change');

  if (shouldAllocateQuota && nextPlan !== 'free' && nextEndDate && allocationStart) {
    const allocationRef = linkedPayment
      ? `manual:${linkedPayment.paymentReference}`
      : input.idempotencyKey?.trim()
        ? `admin:${input.idempotencyKey.trim()}`
        : `admin:${subscriptionId}:${input.action}:${nextPlan}:${nextEndDate.toISOString()}`;

    const allocResult = await allocateSubscriptionQuota({
      allocationRef,
      userId: userOid.toString(),
      subscriptionId,
      paymentReference: linkedPayment?.paymentReference ?? null,
      source: linkedPayment
        ? 'manual_payment'
        : input.action === 'extend'
          ? 'admin_extend'
          : input.action === 'renew'
            ? 'admin_renew'
            : input.action === 'change'
              ? 'admin_change'
              : 'admin_assign',
      planId: nextPlan,
      cycleStart: allocationStart,
      cycleEnd: nextEndDate,
      durationDays: allocationDurationDays,
      note: input.note ?? null,
      allocatedBy: input.actorUserId,
      allocatedByEmail: input.actorEmail,
      now,
    });
    quotaAllocated = allocResult.allocated;
    quotaBillingMonths = allocResult.allocation?.billingMonths ?? 0;
  }

  if (linkedPayment) {
    await ManualPaymentModel.updateOne(
      { _id: linkedPayment._id, subscriptionAssigned: false },
      {
        $set: {
          subscriptionAssigned: true,
          subscriptionStartDate: startDate,
          subscriptionEndDate: nextEndDate,
        },
      }
    );
  }

  const cleanNote = input.note?.trim().slice(0, 1000) || null;
  await Promise.all([
    SubscriptionHistoryModel.create({
      userId: userOid,
      planId: nextPlan,
      paymentId: linkedPayment ? linkedPayment._id : null,
      paymentReference: linkedPayment?.paymentReference ?? null,
      startDate,
      endDate: nextEndDate,
      status: historyStatus,
      note: cleanNote ?? cancellationReason,
      assignedBy: actorOid,
      assignedByEmail: input.actorEmail,
    }),
    NotificationModel.create({
      userId: userOid,
      type: 'subscription_updated',
      title:
        input.action === 'revoke'
          ? 'Subscription Revoked'
          : input.action === 'cancel'
            ? 'Subscription Cancelled'
            : `Subscription Updated: ${PLAN_NAMES[nextPlan]}`,
      message:
        input.action === 'revoke'
          ? 'Your paid subscription was revoked by an administrator. Your account is now on the Free plan.'
          : input.action === 'cancel'
            ? 'Your paid subscription was cancelled. Your account is now on the Free plan.'
            : nextEndDate
              ? `Your ${PLAN_NAMES[nextPlan]} subscription is ${lifecycleStatus} until ${nextEndDate.toISOString().slice(0, 10)} (UTC).${quotaBillingMonths > 0 ? ` Quota allocated for ${quotaBillingMonths} billing month(s).` : ''}`
              : `Your account is now on the ${PLAN_NAMES[nextPlan]} plan.`,
      paymentReference: linkedPayment?.paymentReference ?? null,
      read: false,
    }),
    AdminAuditLogModel.create({
      actorUserId: actorOid,
      actorEmail: input.actorEmail,
      action: auditAction,
      targetType: 'user',
      targetId: userOid.toString(),
      details: {
        subscriptionId,
        previousPlan: targetUser.plan,
        newPlan: nextPlan,
        lifecycleStatus,
        startDate: startDate.toISOString(),
        endDate: nextEndDate ? nextEndDate.toISOString() : null,
        extendDays: input.extendDays ?? null,
        extendMonths: input.extendMonths ?? null,
        quotaAllocated,
        quotaBillingMonths,
        paymentReference: linkedPayment?.paymentReference ?? null,
        cancellationReason,
        note: cleanNote,
      },
    }),
  ]);

  return {
    subscriptionId,
    plan: effectiveUserPlan,
    status: lifecycleStatus,
    startDate: nextPlan === 'free' ? null : startDate,
    planExpiresAt: nextEndDate,
    subscriptionStatus,
    quotaAllocated,
    quotaBillingMonths,
  };
}
