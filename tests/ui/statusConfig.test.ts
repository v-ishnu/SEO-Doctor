import { describe, expect, it } from 'vitest';
import {
  getQuotaTone,
  mapCheckStatus,
  mapCycleStatus,
  mapPaymentStatus,
  mapScanStatus,
  mapSubscriptionStatus,
  summarizeChecks,
} from '@/lib/ui/statusConfig';

describe('Centralized semantic status mappings', () => {
  it('maps SEO check statuses distinctly and summarizes overall verdict without hiding unchecked items', () => {
    expect(mapCheckStatus('pass')).toEqual({ tone: 'success', label: 'Pass' });
    expect(mapCheckStatus('fail')).toEqual({ tone: 'error', label: 'Fail' });
    expect(mapCheckStatus('warn')).toEqual({ tone: 'warning', label: 'Warning' });
    expect(mapCheckStatus('not_checked')).toEqual({ tone: 'neutral', label: 'Not checked' });

    expect(summarizeChecks([{ status: 'pass' }, { status: 'pass' }])).toMatchObject({
      overallTone: 'success',
      overallLabel: 'PASS',
      pass: 2,
      fail: 0,
      warn: 0,
      notChecked: 0,
    });
    expect(summarizeChecks([{ status: 'pass' }, { status: 'not_checked' }])).toMatchObject({
      overallTone: 'warning',
      overallLabel: 'PARTIAL',
      pass: 1,
      notChecked: 1,
    });
    expect(summarizeChecks([{ status: 'pass' }, { status: 'warn' }])).toMatchObject({
      overallTone: 'warning',
      overallLabel: 'WARNING',
    });
    expect(summarizeChecks([{ status: 'pass' }, { status: 'warn' }, { status: 'fail' }])).toMatchObject({
      overallTone: 'error',
      overallLabel: 'FAIL',
    });
    expect(summarizeChecks([{ status: 'not_checked' }])).toMatchObject({
      overallTone: 'neutral',
      overallLabel: 'NOT CHECKED',
    });
  });

  it('maps subscription, quota, payment, scan, and cycle statuses consistently', () => {
    expect(mapSubscriptionStatus('ACTIVE', { planId: 'pro', remainingDays: 20 }).tone).toBe('success');
    expect(mapSubscriptionStatus('ACTIVE', { planId: 'pro', remainingDays: 5 }).tone).toBe('warning');
    expect(mapSubscriptionStatus('ACTIVE', { planId: 'free' }).tone).toBe('neutral');
    expect(mapSubscriptionStatus('EXPIRED').tone).toBe('error');
    expect(mapSubscriptionStatus('REVOKED').tone).toBe('error');
    expect(mapSubscriptionStatus('CANCELLED').tone).toBe('error');
    expect(mapSubscriptionStatus('PENDING').tone).toBe('pending');

    expect(getQuotaTone(10, 100)).toBe('success');
    expect(getQuotaTone(80, 100)).toBe('warning');
    expect(getQuotaTone(100, 100)).toBe('error');

    expect(mapPaymentStatus('approved').tone).toBe('success');
    expect(mapPaymentStatus('settled').tone).toBe('success');
    expect(mapPaymentStatus('pending').tone).toBe('pending');
    expect(mapPaymentStatus('awaiting_payment').tone).toBe('info');
    expect(mapPaymentStatus('needs_review').tone).toBe('warning');
    expect(mapPaymentStatus('rejected').tone).toBe('error');
    expect(mapPaymentStatus('expired').tone).toBe('neutral');

    expect(mapScanStatus('completed').tone).toBe('success');
    expect(mapScanStatus('running').tone).toBe('pending');
    expect(mapScanStatus('queued').tone).toBe('pending');
    expect(mapScanStatus('failed').tone).toBe('error');
    expect(mapScanStatus('cancelled').tone).toBe('neutral');

    expect(mapCycleStatus('ACTIVE').tone).toBe('success');
    expect(mapCycleStatus('UPCOMING').tone).toBe('pending');
    expect(mapCycleStatus('COMPLETED').tone).toBe('neutral');
    expect(mapCycleStatus('SUPERSEDED').tone).toBe('warning');
  });
});
