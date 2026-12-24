import type { CrawlDiscoverySource } from '@/lib/models/CrawlPage';

const CALENDAR_PARAM_NAMES = new Set([
  'year',
  'month',
  'day',
  'date',
  'cal',
  'calendar',
  'startdate',
  'enddate',
  'week',
  'period',
  'from',
  'to',
]);

// Matches pure calendar/archive paths like /2025/04, /2025/04/12, /calendar/2025-04-12
const PURE_DATE_PATH_RE = /\/(?:19|20)\d{2}(?:[-/](?:0?[1-9]|1[0-2]))(?:[-/](?:0?[1-9]|[12]\d|3[01]))?\/?$/;
const CALENDAR_SEGMENT_RE = /\/(?:calendar|cal|schedule|events|archive)\/(?:19|20)\d{2}(?:[-/]\d{1,2})?(?:[-/]\d{1,2})?/i;

export interface UrlTrapCheckResult {
  trapped: boolean;
  reason: string | null;
}

export interface UrlTrapDetectorOptions {
  maxUrlLength?: number;
  maxPathSegments?: number;
  maxRepeatedSegment?: number;
  maxQueryParams?: number;
  maxRepeatedParamKey?: number;
  maxCalendarUrlsPerTemplate?: number;
  maxQueryUrlsPerTemplate?: number;
  maxSampleReasons?: number;
}

/**
 * Detects endless crawl traps (repeating path segments, excessive query
 * parameters, combinatorial query-string explosion, and calendar/date links).
 *
 * Designed to avoid false positives on large legitimate sitemaps (e.g.
 * 1,000+ `/blog/post-slug` or `/products/item-123` URLs with no query loops).
 */
export class UrlTrapDetector {
  private readonly maxUrlLength: number;
  private readonly maxPathSegments: number;
  private readonly maxRepeatedSegment: number;
  private readonly maxQueryParams: number;
  private readonly maxRepeatedParamKey: number;
  private readonly maxCalendarUrlsPerTemplate: number;
  private readonly maxQueryUrlsPerTemplate: number;
  private readonly maxSampleReasons: number;

  private readonly calendarCounts = new Map<string, number>();
  private readonly queryTemplateCounts = new Map<string, number>();
  private readonly sampleReasons: string[] = [];
  private readonly seenReasonKeys = new Set<string>();
  private stoppedCount = 0;

  constructor(options: UrlTrapDetectorOptions = {}) {
    this.maxUrlLength = options.maxUrlLength ?? 1024;
    this.maxPathSegments = options.maxPathSegments ?? 12;
    this.maxRepeatedSegment = options.maxRepeatedSegment ?? 3;
    this.maxQueryParams = options.maxQueryParams ?? 10;
    this.maxRepeatedParamKey = options.maxRepeatedParamKey ?? 3;
    this.maxCalendarUrlsPerTemplate = options.maxCalendarUrlsPerTemplate ?? 24;
    this.maxQueryUrlsPerTemplate = options.maxQueryUrlsPerTemplate ?? 50;
    this.maxSampleReasons = options.maxSampleReasons ?? 5;
  }

  private recordTrap(key: string, reason: string): UrlTrapCheckResult {
    this.stoppedCount += 1;
    if (!this.seenReasonKeys.has(key) && this.sampleReasons.length < this.maxSampleReasons) {
      this.seenReasonKeys.add(key);
      this.sampleReasons.push(reason);
    }
    return { trapped: true, reason };
  }

  public check(url: string, source: CrawlDiscoverySource = 'internal_link'): UrlTrapCheckResult {
    const isSitemap = source === 'sitemap';

    if (url.length > this.maxUrlLength) {
      return this.recordTrap(
        `len:${url.slice(0, 60)}`,
        `URL length exceeded ${this.maxUrlLength} characters (${url.slice(0, 80)}…)`
      );
    }

    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return { trapped: false, reason: null };
    }

    const segments = parsed.pathname
      .split('/')
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.length > 0);

    // 1. Excessive path depth / segment count
    if (segments.length > this.maxPathSegments) {
      return this.recordTrap(
        `depth:${parsed.origin}/${segments.slice(0, 2).join('/')}`,
        `Excessive path depth (${segments.length} segments) under /${segments.slice(0, 2).join('/')}/…`
      );
    }

    // 2. Repeated identical path segments (e.g., /a/b/a/b/a/b or /shop/shop/shop)
    const segCounts = new Map<string, number>();
    const repeatThreshold = isSitemap ? this.maxRepeatedSegment + 1 : this.maxRepeatedSegment;
    for (const seg of segments) {
      const next = (segCounts.get(seg) ?? 0) + 1;
      segCounts.set(seg, next);
      if (next >= repeatThreshold) {
        return this.recordTrap(
          `repeat-seg:${parsed.origin}:${seg}`,
          `Repeating path segment trap ("/${seg}/" repeated ${next}× in ${parsed.pathname})`
        );
      }
    }

    // 3. Query parameter count & repeated key traps
    const entries = [...parsed.searchParams.entries()];
    const maxParams = isSitemap ? this.maxQueryParams + 2 : this.maxQueryParams;
    if (entries.length > maxParams) {
      return this.recordTrap(
        `qcount:${parsed.origin}${parsed.pathname}`,
        `Too many query parameters (${entries.length}) on ${parsed.pathname}`
      );
    }

    const keyCounts = new Map<string, number>();
    for (const [rawKey] of entries) {
      const key = rawKey.toLowerCase();
      const next = (keyCounts.get(key) ?? 0) + 1;
      keyCounts.set(key, next);
      if (next >= this.maxRepeatedParamKey) {
        return this.recordTrap(
          `repeat-q:${parsed.origin}${parsed.pathname}:${key}`,
          `Repeated query parameter "${key}" (${next}×) on ${parsed.pathname}`
        );
      }
    }

    // Do not apply stateful calendar/query variant throttling to explicit sitemap entries.
    if (isSitemap) {
      return { trapped: false, reason: null };
    }

    // 4. Calendar/date loop trap (query params or pure date/calendar paths)
    const lowerKeys = [...keyCounts.keys()].sort();
    const hasCalendarParam = lowerKeys.some((k) => CALENDAR_PARAM_NAMES.has(k));
    const isDatePath =
      PURE_DATE_PATH_RE.test(parsed.pathname) || CALENDAR_SEGMENT_RE.test(parsed.pathname);

    if (hasCalendarParam || isDatePath) {
      const templatePath = isDatePath
        ? parsed.pathname.replace(/(?:19|20)\d{2}(?:[-/]\d{1,2})?(?:[-/]\d{1,2})?/g, '{date}')
        : parsed.pathname;
      const template = `${parsed.origin}${templatePath}?${lowerKeys.join('&')}`;
      const count = (this.calendarCounts.get(template) ?? 0) + 1;
      this.calendarCounts.set(template, count);
      if (count > this.maxCalendarUrlsPerTemplate) {
        const display =
          lowerKeys.length > 0 ? `${templatePath}?${lowerKeys.join('&')}` : templatePath;
        return this.recordTrap(
          `cal:${template}`,
          `Calendar/date URL trap stopped on ${display} (>${this.maxCalendarUrlsPerTemplate} variants)`
        );
      }
    }

    // 5. Combinatorial/endless query parameter trap (any path with >=1 query param
    // generating > maxQueryUrlsPerTemplate distinct URLs for the same template)
    if (lowerKeys.length > 0) {
      const template = `${parsed.origin}${parsed.pathname}?${lowerKeys.join('&')}`;
      const count = (this.queryTemplateCounts.get(template) ?? 0) + 1;
      this.queryTemplateCounts.set(template, count);
      if (count > this.maxQueryUrlsPerTemplate) {
        return this.recordTrap(
          `qloop:${template}`,
          `Endless query-parameter trap stopped on ${parsed.pathname}?${lowerKeys.join('&')} (>${this.maxQueryUrlsPerTemplate} variants)`
        );
      }
    }

    return { trapped: false, reason: null };
  }

  public getCount(): number {
    return this.stoppedCount;
  }

  public getSampleReasons(): string[] {
    return [...this.sampleReasons];
  }
}
