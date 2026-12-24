import type { Types } from 'mongoose';
import { PaymentModel, type PaymentDocument, type PaymentStatus } from '@/lib/models/Payment';
import { SubscriptionModel } from '@/lib/models/Subscription';
import { SubscriptionHistoryModel } from '@/lib/models/SubscriptionHistory';
import { UserModel } from '@/lib/models/User';
import { getEffectiveUserPlan, type PaidPlan, type UserPlan } from '@/lib/plans';
import type { BtcpayClient, BtcpayInvoice, BtcpayPaymentMethod } from '@/lib/services/btcpay';
import { allocateSubscriptionQuota } from '@/lib/services/quotaAllocations';
import { generateSubscriptionId, PLAN_NAMES } from '@/lib/services/subscriptions';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface ParsedBtcAmounts {
  expectedBtc: string | null;
  amountBtc: string | null;
  exchangeRateInrPerBtc: number | null;
  paidNumeric: number;
  expectedNumeric: number;
}

export function extractBtcPaymentDetails(methods: BtcpayPaymentMethod[]): ParsedBtcAmounts {
  const btcMethod =
    methods.find(
      (m) =>
        (m.paymentMethodId ?? '').toUpperCase().includes('BTC') ||
        (m.cryptoCode ?? '').toUpperCase() === 'BTC'
    ) ?? methods[0];

  if (!btcMethod) {
    return {
      expectedBtc: null,
      amountBtc: null,
      exchangeRateInrPerBtc: null,
      paidNumeric: 0,
      expectedNumeric: 0,
    };
  }

  const expectedBtc = btcMethod.amount ?? null;
  const amountBtc = btcMethod.totalPaid ?? '0';
  const rateNum = btcMethod.rate !== undefined ? Number(btcMethod.rate) : Number.NaN;
  const paidNumeric = Number(amountBtc);
  const expectedNumeric = expectedBtc !== null ? Number(expectedBtc) : 0;

  return {
    expectedBtc,
    amountBtc,
    exchangeRateInrPerBtc: Number.isFinite(rateNum) && rateNum > 0 ? rateNum : null,
    paidNumeric: Number.isFinite(paidNumeric) ? paidNumeric : 0,
    expectedNumeric: Number.isFinite(expectedNumeric) ? expectedNumeric : 0,
  };
}

/**
 * Checks whether a user can buy or activate `requestedPlan` right now.
 * Change #2: Block switching to a different paid plan while a paid plan is active,
 * so nobody loses remaining paid days. Renewing the same plan extends expiry.
 */
export function checkPlanSwitchConflict(params: {
  currentPlan: UserPlan;
  currentExpiresAt: Date | null | undefined;
  requestedPlan: PaidPlan;
  now?: Date;
}): { conflict: boolean; reason: string | null; effectiveExpiry: Date | null } {
  const now = params.now ?? new Date();
  const effective = getEffectiveUserPlan(
    { plan: params.currentPlan, planExpiresAt: params.currentExpiresAt },
    now
  );

  if (effective.plan === 'free') {
    return { conflict: false, reason: null, effectiveExpiry: null };
  }

  if (effective.plan !== params.requestedPlan) {
    const expiryLabel = effective.planExpiresAt
      ? effective.planExpiresAt.toISOString().slice(0, 10)
      : 'manual perpetual plan';
    return {
      conflict: true,
      reason: `Active ${effective.plan} plan (expires ${expiryLabel}) conflicts with ${params.requestedPlan} pass. Renew the same plan or wait until expiry so no paid days are lost.`,
      effectiveExpiry: effective.planExpiresAt,
    };
  }

  return { conflict: false, reason: null, effectiveExpiry: effective.planExpiresAt };
}

export function computeExtendedPassWindow(params: {
  currentPlan: UserPlan;
  currentExpiresAt: Date | null | undefined;
  purchasedPlan: PaidPlan;
  durationDays: number;
  now?: Date;
}): { periodStart: Date; periodEnd: Date } {
  const now = params.now ?? new Date();
  const effective = getEffectiveUserPlan(
    { plan: params.currentPlan, planExpiresAt: params.currentExpiresAt },
    now
  );
  const baseMs =
    effective.plan === params.purchasedPlan &&
    effective.planExpiresAt &&
    effective.planExpiresAt.getTime() > now.getTime()
      ? effective.planExpiresAt.getTime()
      : now.getTime();
  const periodStart = new Date(baseMs);
  const periodEnd = new Date(baseMs + params.durationDays * DAY_MS);
  return { periodStart, periodEnd };
}

export interface ClassificationResult {
  status: PaymentStatus;
  paidLate: boolean;
  paidOver: boolean;
  paidPartial: boolean;
  shouldActivate: boolean;
  reviewReason: string | null;
}

/**
 * Classifies a freshly re-fetched BTCPay invoice into SEO Doctor's PaymentStatus.
 *
 * Rules:
 * - Late payments (`PaidLate`) NEVER auto-activate → `needs_review`.
 * - Expired invoices that received ANY BTC (Change #3) → `underpaid` (if partial)
 *   or `needs_review` (if full/late), NEVER bare `expired`.
 * - Underpaid invoices (`PaidPartial` or `0 < paid < expected`) → `underpaid`.
 * - Overpaid settled invoices (`PaidOver` + `Settled`, not late) → `settled` (activates,
 *   flags `paidOver: true` for accounting).
 * - Standard `Settled` invoice with full amount → `settled` (activates).
 */
export function classifyBtcpayInvoiceState(params: {
  invoice: Pick<BtcpayInvoice, 'status' | 'additionalStatus'>;
  amounts: ParsedBtcAmounts;
}): ClassificationResult {
  const btStatus = (params.invoice.status ?? '').trim();
  const addStatus = (params.invoice.additionalStatus ?? 'None').trim();
  const lowerStatus = btStatus.toLowerCase();
  const lowerAdd = addStatus.toLowerCase();

  const paidLate = lowerAdd === 'paidlate';
  const paidOver = lowerAdd === 'paidover';
  const paidPartial = lowerAdd === 'paidpartial';
  const hasAnyPayment = params.amounts.paidNumeric > 0 || paidPartial || paidLate || paidOver;
  const isShortPaid =
    params.amounts.expectedNumeric > 0 &&
    params.amounts.paidNumeric < params.amounts.expectedNumeric * 0.999999;

  // Late payment always held for manual review (no auto-activation).
  if (paidLate) {
    return {
      status: 'needs_review',
      paidLate: true,
      paidOver,
      paidPartial: paidPartial || isShortPaid,
      shouldActivate: false,
      reviewReason: 'Late payment detected after invoice expiration window; held for manual review.',
    };
  }

  // Expired invoice with some BTC received must NOT show as bare `expired` (Change #3).
  if (lowerStatus === 'expired') {
    if (hasAnyPayment) {
      if (paidPartial || isShortPaid) {
        return {
          status: 'underpaid',
          paidLate: false,
          paidOver,
          paidPartial: true,
          shouldActivate: false,
          reviewReason: `Invoice expired after receiving partial BTC payment (${params.amounts.amountBtc ?? '0'} / ${params.amounts.expectedBtc ?? '?'} BTC).`,
        };
      }
      return {
        status: 'needs_review',
        paidLate: false,
        paidOver,
        paidPartial: false,
        shouldActivate: false,
        reviewReason: `Invoice expired with BTC received (${params.amounts.amountBtc ?? '?'} BTC); held for manual review.`,
      };
    }
    return {
      status: 'expired',
      paidLate: false,
      paidOver: false,
      paidPartial: false,
      shouldActivate: false,
      reviewReason: null,
    };
  }

  if (lowerStatus === 'invalid') {
    return {
      status: hasAnyPayment && (paidPartial || isShortPaid) ? 'underpaid' : 'invalid',
      paidLate: false,
      paidOver,
      paidPartial: paidPartial || isShortPaid,
      shouldActivate: false,
      reviewReason: hasAnyPayment
        ? 'Invoice marked invalid by BTCPay after receiving payment; review required.'
        : null,
    };
  }

  if (lowerStatus === 'settled') {
    if (paidPartial || isShortPaid) {
      return {
        status: 'underpaid',
        paidLate: false,
        paidOver: false,
        paidPartial: true,
        shouldActivate: false,
        reviewReason: `Settled amount (${params.amounts.amountBtc ?? '0'} BTC) is below expected (${params.amounts.expectedBtc ?? '?'} BTC).`,
      };
    }
    return {
      status: 'settled',
      paidLate: false,
      paidOver,
      paidPartial: false,
      shouldActivate: true,
      reviewReason: null,
    };
  }

  if (lowerStatus === 'processing') {
    return {
      status: 'processing',
      paidLate: false,
      paidOver,
      paidPartial,
      shouldActivate: false,
      reviewReason: null,
    };
  }

  // Status is "New" or intermediate; if partial BTC arrived before expiry, surface underpaid.
  if (paidPartial || (hasAnyPayment && isShortPaid)) {
    return {
      status: 'underpaid',
      paidLate: false,
      paidOver: false,
      paidPartial: true,
      shouldActivate: false,
      reviewReason: null,
    };
  }

  return {
    status: 'pending',
    paidLate: false,
    paidOver,
    paidPartial: false,
    shouldActivate: false,
    reviewReason: null,
  };
}

export interface ReconcileResult {
  payment: PaymentDocument | null;
  status: PaymentStatus | 'ignored' | 'duplicate_event';
  activatedNow: boolean;
  message: string;
}

/**
 * Re-fetches an invoice directly from BTCPay Server and updates MongoDB + user
 * plan atomically. Shared by both the webhook endpoint and pending-invoice recheck.
 *
 * Change #5: If `deliveryId` is supplied, it is appended to `processedEventIds`
 * ONLY AFTER reconciliation finishes without error, so transient failures allow
 * BTCPay Server to retry cleanly.
 */
export async function reconcileBtcpayInvoice(params: {
  invoiceId: string;
  btcpayClient: BtcpayClient;
  deliveryId?: string | null;
  now?: Date;
}): Promise<ReconcileResult> {
  const { invoiceId, btcpayClient, deliveryId } = params;
  const now = params.now ?? new Date();

  const existing = await PaymentModel.findOne({ invoiceId }).lean<PaymentDocument>();
  if (!existing) {
    return {
      payment: null,
      status: 'ignored',
      activatedNow: false,
      message: 'Invoice does not belong to this application.',
    };
  }

  if (deliveryId && existing.processedEventIds?.includes(deliveryId)) {
    return {
      payment: existing,
      status: 'duplicate_event',
      activatedNow: false,
      message: 'Webhook delivery already processed.',
    };
  }

  // Always re-fetch live state from BTCPay Server (never trust webhook payload fields).
  const [invoice, methods] = await Promise.all([
    btcpayClient.getInvoice(invoiceId),
    btcpayClient.getInvoicePaymentMethods(invoiceId),
  ]);

  const amounts = extractBtcPaymentDetails(methods);
  const classified = classifyBtcpayInvoiceState({ invoice, amounts });

  const markEvent = deliveryId ? { $addToSet: { processedEventIds: deliveryId } } : {};

  // Never downgrade an already activated/manually reviewed payment.
  if (existing.activated || existing.status === 'rejected') {
    const updated = await PaymentModel.findOneAndUpdate(
      { _id: existing._id },
      {
        $set: {
          btcpayStatus: invoice.status,
          additionalStatus: invoice.additionalStatus,
          expectedBtc: amounts.expectedBtc ?? existing.expectedBtc,
          amountBtc: amounts.amountBtc ?? existing.amountBtc,
          exchangeRateInrPerBtc: amounts.exchangeRateInrPerBtc ?? existing.exchangeRateInrPerBtc,
          paidOver: existing.paidOver || classified.paidOver,
        },
        ...markEvent,
      },
      { new: true }
    ).lean<PaymentDocument>();

    return {
      payment: updated ?? existing,
      status: existing.status,
      activatedNow: false,
      message: existing.activated
        ? 'Payment was already activated (duplicate webhook ignored safely).'
        : 'Payment was already manually rejected.',
    };
  }

  // If invoice settled cleanly, attempt atomic single-use activation.
  if (classified.shouldActivate) {
    const userDoc = await UserModel.findById(existing.userId).lean();
    if (!userDoc) {
      throw new Error(`User not found for payment ${invoiceId}`);
    }

    // Re-check plan switch conflict at activation time (Change #2).
    const conflictCheck = checkPlanSwitchConflict({
      currentPlan: userDoc.plan,
      currentExpiresAt: userDoc.planExpiresAt ?? null,
      requestedPlan: existing.plan,
      now,
    });

    if (conflictCheck.conflict) {
      const held = await PaymentModel.findOneAndUpdate(
        { _id: existing._id, activated: false },
        {
          $set: {
            status: 'needs_review',
            btcpayStatus: invoice.status,
            additionalStatus: invoice.additionalStatus,
            expectedBtc: amounts.expectedBtc ?? existing.expectedBtc,
            amountBtc: amounts.amountBtc ?? existing.amountBtc,
            exchangeRateInrPerBtc: amounts.exchangeRateInrPerBtc ?? existing.exchangeRateInrPerBtc,
            paidLate: classified.paidLate,
            paidOver: classified.paidOver,
            paidPartial: classified.paidPartial,
            reviewReason: conflictCheck.reason,
          },
          ...markEvent,
        },
        { new: true }
      ).lean<PaymentDocument>();

      return {
        payment: held ?? existing,
        status: 'needs_review',
        activatedNow: false,
        message: conflictCheck.reason ?? 'Plan conflict held for manual review.',
      };
    }

    const window = computeExtendedPassWindow({
      currentPlan: userDoc.plan,
      currentExpiresAt: userDoc.planExpiresAt ?? null,
      purchasedPlan: existing.plan,
      durationDays: existing.durationDays,
      now,
    });

    // Atomic activation lock so parallel settled webhooks activate strictly once.
    const claimed = await PaymentModel.findOneAndUpdate(
      { _id: existing._id, activated: false },
      {
        $set: {
          status: 'settled',
          btcpayStatus: invoice.status,
          additionalStatus: invoice.additionalStatus,
          expectedBtc: amounts.expectedBtc ?? existing.expectedBtc,
          amountBtc: amounts.amountBtc ?? existing.amountBtc,
          exchangeRateInrPerBtc: amounts.exchangeRateInrPerBtc ?? existing.exchangeRateInrPerBtc,
          paidLate: classified.paidLate,
          paidOver: classified.paidOver,
          paidPartial: classified.paidPartial,
          activated: true,
          activatedAt: now,
          settledAt: now,
          periodStart: window.periodStart,
          periodEnd: window.periodEnd,
          reviewReason: null,
        },
        ...markEvent,
      },
      { new: true }
    ).lean<PaymentDocument>();

    if (!claimed) {
      // Another parallel webhook already activated this invoice.
      const latest = await PaymentModel.findById(existing._id).lean<PaymentDocument>();
      return {
        payment: latest ?? existing,
        status: 'settled',
        activatedNow: false,
        message: 'Duplicate settled webhook ignored (already activated).',
      };
    }

    await UserModel.findByIdAndUpdate(existing.userId, {
      $set: {
        plan: existing.plan,
        planExpiresAt: window.periodEnd,
      },
    });

    const subDoc = await SubscriptionModel.findOneAndUpdate(
      { userId: existing.userId },
      {
        $set: {
          planId: existing.plan,
          planName: PLAN_NAMES[existing.plan],
          status: 'ACTIVE',
          startDate: window.periodStart,
          endDate: window.periodEnd,
          activatedAt: now,
          assignedBy: existing.userId,
          assignedByEmail: 'btcpay-webhook@seo-doctor',
          paymentReference: existing.invoiceId,
          autoRenew: false,
          cancelledAt: null,
          cancellationReason: null,
        },
        $setOnInsert: { subscriptionId: generateSubscriptionId(now) },
      },
      { upsert: true, new: true }
    );

    const subId = subDoc?.subscriptionId ?? generateSubscriptionId(now);
    await allocateSubscriptionQuota({
      allocationRef: `btcpay:${existing.invoiceId}`,
      userId: existing.userId.toString(),
      subscriptionId: subId,
      paymentReference: existing.invoiceId,
      source: 'btcpay',
      planId: existing.plan,
      cycleStart: window.periodStart,
      cycleEnd: window.periodEnd,
      durationDays: existing.durationDays,
      note: `BTCPay Server settled invoice (${existing.network}, ${existing.duration}).`,
      allocatedBy: existing.userId.toString(),
      allocatedByEmail: 'btcpay-webhook@seo-doctor',
      now,
    });

    const isRenewal =
      userDoc.plan === existing.plan &&
      Boolean(userDoc.planExpiresAt && userDoc.planExpiresAt.getTime() > now.getTime());

    await SubscriptionHistoryModel.create({
      userId: existing.userId,
      planId: existing.plan,
      paymentId: null,
      paymentReference: existing.invoiceId,
      startDate: window.periodStart,
      endDate: window.periodEnd,
      status: isRenewal ? 'renewed' : 'active',
      note: `Activated automatically via verified BTCPay Server invoice (${existing.network}).`,
      assignedBy: existing.userId,
      assignedByEmail: 'btcpay-webhook@seo-doctor',
    });

    return {
      payment: claimed,
      status: 'settled',
      activatedNow: true,
      message: `${existing.plan} pass activated until ${window.periodEnd.toISOString().slice(0, 10)}.`,
    };
  }

  // Non-activating update (pending, processing, expired, underpaid, invalid, needs_review).
  const updated = await PaymentModel.findOneAndUpdate(
    { _id: existing._id, activated: false },
    {
      $set: {
        status: classified.status,
        btcpayStatus: invoice.status,
        additionalStatus: invoice.additionalStatus,
        expectedBtc: amounts.expectedBtc ?? existing.expectedBtc,
        amountBtc: amounts.amountBtc ?? existing.amountBtc,
        exchangeRateInrPerBtc: amounts.exchangeRateInrPerBtc ?? existing.exchangeRateInrPerBtc,
        paidLate: existing.paidLate || classified.paidLate,
        paidOver: existing.paidOver || classified.paidOver,
        paidPartial: existing.paidPartial || classified.paidPartial,
        reviewReason: classified.reviewReason ?? existing.reviewReason,
      },
      ...markEvent,
    },
    { new: true }
  ).lean<PaymentDocument>();

  return {
    payment: updated ?? existing,
    status: classified.status,
    activatedNow: false,
    message: classified.reviewReason ?? `Invoice status updated to ${classified.status}.`,
  };
}

/**
 * Idempotent manual decision helper used ONLY by CLI script `scripts/review-payment.ts`.
 * Safe to run twice: repeating approve on an already activated payment or reject
 * on an already rejected payment is a no-op returning `changed: false`.
 */
export async function applyManualPaymentReview(params: {
  invoiceId: string;
  decision: 'approve' | 'reject';
  note?: string;
  now?: Date;
}): Promise<{ changed: boolean; status: PaymentStatus; message: string }> {
  const now = params.now ?? new Date();
  const payment = await PaymentModel.findOne({ invoiceId: params.invoiceId }).lean<PaymentDocument>();
  if (!payment) {
    throw new Error(`Payment not found for invoiceId: ${params.invoiceId}`);
  }

  if (params.decision === 'approve') {
    if (payment.activated) {
      return {
        changed: false,
        status: payment.status,
        message: `Payment ${params.invoiceId} is already approved/activated (no-op).`,
      };
    }
    if (payment.status !== 'needs_review' && payment.status !== 'underpaid') {
      throw new Error(
        `Cannot approve payment ${params.invoiceId} in status "${payment.status}". Only "needs_review" or "underpaid" payments can be manually approved.`
      );
    }

    const userDoc = await UserModel.findById(payment.userId as Types.ObjectId).lean();
    if (!userDoc) {
      throw new Error(`User not found for payment ${params.invoiceId}`);
    }

    const window = computeExtendedPassWindow({
      currentPlan: userDoc.plan,
      currentExpiresAt: userDoc.planExpiresAt ?? null,
      purchasedPlan: payment.plan,
      durationDays: payment.durationDays,
      now,
    });

    const claimed = await PaymentModel.findOneAndUpdate(
      { _id: payment._id, activated: false },
      {
        $set: {
          status: 'settled',
          activated: true,
          activatedAt: now,
          settledAt: payment.settledAt ?? now,
          periodStart: window.periodStart,
          periodEnd: window.periodEnd,
          reviewedAt: now,
          reviewNote: params.note?.trim() || 'Manually approved via CLI',
        },
      },
      { new: true }
    ).lean<PaymentDocument>();

    if (!claimed) {
      return {
        changed: false,
        status: 'settled',
        message: `Payment ${params.invoiceId} was already approved concurrently (no-op).`,
      };
    }

    await UserModel.findByIdAndUpdate(payment.userId, {
      $set: {
        plan: payment.plan,
        planExpiresAt: window.periodEnd,
      },
    });

    const subDoc = await SubscriptionModel.findOneAndUpdate(
      { userId: payment.userId },
      {
        $set: {
          planId: payment.plan,
          planName: PLAN_NAMES[payment.plan],
          status: 'ACTIVE',
          startDate: window.periodStart,
          endDate: window.periodEnd,
          activatedAt: now,
          assignedBy: payment.userId,
          assignedByEmail: 'cli-review@seo-doctor',
          paymentReference: payment.invoiceId,
          autoRenew: false,
          cancelledAt: null,
          cancellationReason: null,
        },
        $setOnInsert: { subscriptionId: generateSubscriptionId(now) },
      },
      { upsert: true, new: true }
    );

    const subId = subDoc?.subscriptionId ?? generateSubscriptionId(now);
    await allocateSubscriptionQuota({
      allocationRef: `btcpay:${payment.invoiceId}`,
      userId: payment.userId.toString(),
      subscriptionId: subId,
      paymentReference: payment.invoiceId,
      source: 'cli_approve',
      planId: payment.plan,
      cycleStart: window.periodStart,
      cycleEnd: window.periodEnd,
      durationDays: payment.durationDays,
      note: params.note?.trim() || 'Manually approved BTCPay payment via CLI',
      allocatedBy: payment.userId.toString(),
      allocatedByEmail: 'cli-review@seo-doctor',
      now,
    });

    await SubscriptionHistoryModel.create({
      userId: payment.userId,
      planId: payment.plan,
      paymentId: null,
      paymentReference: payment.invoiceId,
      startDate: window.periodStart,
      endDate: window.periodEnd,
      status: 'active',
      note: params.note?.trim() || 'Manually approved BTCPay payment via CLI',
      assignedBy: payment.userId,
      assignedByEmail: 'cli-review@seo-doctor',
    });

    return {
      changed: true,
      status: 'settled',
      message: `Approved ${params.invoiceId}: ${payment.plan} active until ${window.periodEnd.toISOString()}.`,
    };
  }

  // reject
  if (payment.status === 'rejected') {
    return {
      changed: false,
      status: 'rejected',
      message: `Payment ${params.invoiceId} is already rejected (no-op).`,
    };
  }
  if (payment.activated) {
    throw new Error(
      `Cannot reject payment ${params.invoiceId} because it has already been activated.`
    );
  }
  if (payment.status !== 'needs_review' && payment.status !== 'underpaid') {
    throw new Error(
      `Cannot reject payment ${params.invoiceId} in status "${payment.status}".`
    );
  }

  const updated = await PaymentModel.findOneAndUpdate(
    { _id: payment._id, activated: false, status: { $ne: 'rejected' } },
    {
      $set: {
        status: 'rejected',
        reviewedAt: now,
        reviewNote: params.note?.trim() || 'Manually rejected via CLI',
      },
    },
    { new: true }
  ).lean<PaymentDocument>();

  return {
    changed: Boolean(updated),
    status: 'rejected',
    message: updated
      ? `Rejected ${params.invoiceId}.`
      : `Payment ${params.invoiceId} was already updated concurrently (no-op).`,
  };
}
