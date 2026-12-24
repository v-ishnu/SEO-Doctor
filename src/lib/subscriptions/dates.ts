/**
 * Single source of truth for UTC subscription date math and human-readable formatting.
 * Never mixes browser-local timezone dates with UTC expiration comparisons.
 */

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

const MS_PER_DAY = 86_400_000;

export function parseUtcDate(raw: Date | string | null | undefined): Date | null {
  if (!raw) return null;
  const date = raw instanceof Date ? raw : new Date(raw);
  if (!Number.isFinite(date.getTime())) return null;
  return date;
}

/**
 * Strict expiration rule:
 * - `currentTime < endDate` => NOT expired
 * - `currentTime >= endDate` => EXPIRED
 * Missing or invalid `endDate` is always treated as expired (never grants unlimited access).
 */
export function isSubscriptionExpiredAt(
  endDate: Date | string | null | undefined,
  now: Date = new Date()
): boolean {
  const parsedEnd = parseUtcDate(endDate);
  if (!parsedEnd) return true;
  return now.getTime() >= parsedEnd.getTime();
}

/**
 * Formats a UTC timestamp deterministically as e.g. `"15 January 2027"`.
 */
export function formatReadableUtcDate(raw: Date | string | null | undefined): string | null {
  const d = parseUtcDate(raw);
  if (!d) return null;
  const day = d.getUTCDate();
  const month = MONTH_NAMES[d.getUTCMonth()] ?? '';
  const year = d.getUTCFullYear();
  return `${day} ${month} ${year}`;
}

function toUtcDayIndex(d: Date): number {
  return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / MS_PER_DAY);
}

export interface RemainingDaysInfo {
  /** Non-negative days remaining (0 when expires today or already expired). */
  daysRemaining: number;
  /** Non-negative days since expiration (0 when not expired or expired today). */
  daysSinceExpiry: number;
  expired: boolean;
  /** Human-readable label with no negative numbers. */
  label: string;
}

/**
 * Computes timezone-independent remaining time labels from UTC timestamps.
 */
export function getRemainingDaysInfo(
  endDate: Date | string | null | undefined,
  now: Date = new Date()
): RemainingDaysInfo {
  const parsedEnd = parseUtcDate(endDate);
  if (!parsedEnd) {
    return {
      daysRemaining: 0,
      daysSinceExpiry: 0,
      expired: true,
      label: 'Expired',
    };
  }

  const endDay = toUtcDayIndex(parsedEnd);
  const nowDay = toUtcDayIndex(now);
  const dayDiff = endDay - nowDay;

  if (now.getTime() >= parsedEnd.getTime()) {
    const overdueDays = Math.max(0, nowDay - endDay);
    return {
      daysRemaining: 0,
      daysSinceExpiry: overdueDays,
      expired: true,
      label:
        overdueDays === 0
          ? 'Expired today.'
          : overdueDays === 1
            ? 'Expired 1 day ago.'
            : `Expired ${overdueDays} days ago.`,
    };
  }

  if (dayDiff <= 0) {
    return {
      daysRemaining: 0,
      daysSinceExpiry: 0,
      expired: false,
      label: 'Expires today.',
    };
  }

  return {
    daysRemaining: dayDiff,
    daysSinceExpiry: 0,
    expired: false,
    label: dayDiff === 1 ? '1 day remaining.' : `${dayDiff} days remaining.`,
  };
}

/**
 * Adds a whole number of UTC days to a base UTC timestamp.
 */
export function addUtcDays(base: Date, days: number): Date {
  return new Date(base.getTime() + days * MS_PER_DAY);
}
