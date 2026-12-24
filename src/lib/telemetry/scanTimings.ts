export interface PageFetchTiming {
  url: string;
  renderMode: 'static' | 'playwright' | null;
  status: string;
  httpStatus: number | null;
  limiterWaitMs: number;
  fetchMs: number;
  retries: number;
  backoffWaitMs: number;
  totalMs: number;
}

export interface DbWriteTiming {
  op: 'claim' | 'progress' | 'upsertPages' | 'commit' | 'cleanup' | 'save';
  durationMs: number;
}

export interface ScanTimingSummary {
  scanId: string;
  mode: 'single' | 'site';
  url: string;
  status: 'completed' | 'failed' | 'superseded';
  queueWaitMs: number | null;
  robotsMs: number | null;
  sitemapMs: number | null;
  sitemapFilesFetched: number;
  sitemapUrlsFound: number;
  pages: PageFetchTiming[];
  totalLimiterWaitMs: number;
  totalRetries: number;
  totalBackoffWaitMs: number;
  linkChecksMs: number | null;
  sitemapChecksMs: number | null;
  cruxMs: number | null;
  pagespeedMs: number | null;
  dbWritesMs: number;
  dbWrites: DbWriteTiming[];
  totalMs: number;
}

export class ScanTimer {
  private readonly startedAt = Date.now();
  private readonly scanId: string;
  private readonly mode: 'single' | 'site';
  private readonly url: string;
  public queueWaitMs: number | null = null;
  public robotsMs: number | null = null;
  public sitemapMs: number | null = null;
  public sitemapFilesFetched = 0;
  public sitemapUrlsFound = 0;
  public readonly pages: PageFetchTiming[] = [];
  public linkChecksMs: number | null = null;
  public sitemapChecksMs: number | null = null;
  public cruxMs: number | null = null;
  public pagespeedMs: number | null = null;
  public readonly dbWrites: DbWriteTiming[] = [];

  constructor(params: {
    scanId: string;
    mode: 'single' | 'site';
    url: string;
    jobEnqueuedAtMs?: number;
  }) {
    this.scanId = params.scanId;
    this.mode = params.mode;
    this.url = params.url;
    if (typeof params.jobEnqueuedAtMs === 'number' && Number.isFinite(params.jobEnqueuedAtMs)) {
      this.queueWaitMs = Math.max(0, this.startedAt - params.jobEnqueuedAtMs);
    }
  }

  public recordPage(timing: PageFetchTiming): void {
    this.pages.push(timing);
  }

  public recordDbWrite(op: DbWriteTiming['op'], durationMs: number): void {
    this.dbWrites.push({ op, durationMs: Math.round(durationMs) });
  }

  public async timeDbWrite<T>(op: DbWriteTiming['op'], fn: () => Promise<T>): Promise<T> {
    const t0 = Date.now();
    try {
      return await fn();
    } finally {
      this.recordDbWrite(op, Date.now() - t0);
    }
  }

  public snapshot(status: ScanTimingSummary['status']): ScanTimingSummary {
    const totalLimiterWaitMs = this.pages.reduce((sum, p) => sum + p.limiterWaitMs, 0);
    const totalRetries = this.pages.reduce((sum, p) => sum + p.retries, 0);
    const totalBackoffWaitMs = this.pages.reduce((sum, p) => sum + p.backoffWaitMs, 0);
    const dbWritesMs = this.dbWrites.reduce((sum, w) => sum + w.durationMs, 0);

    return {
      scanId: this.scanId,
      mode: this.mode,
      url: this.url,
      status,
      queueWaitMs: this.queueWaitMs,
      robotsMs: this.robotsMs,
      sitemapMs: this.sitemapMs,
      sitemapFilesFetched: this.sitemapFilesFetched,
      sitemapUrlsFound: this.sitemapUrlsFound,
      pages: this.pages,
      totalLimiterWaitMs,
      totalRetries,
      totalBackoffWaitMs,
      linkChecksMs: this.linkChecksMs,
      sitemapChecksMs: this.sitemapChecksMs,
      cruxMs: this.cruxMs,
      pagespeedMs: this.pagespeedMs,
      dbWritesMs,
      dbWrites: this.dbWrites,
      totalMs: Date.now() - this.startedAt,
    };
  }

  public logSummary(status: ScanTimingSummary['status']): ScanTimingSummary {
    const summary = this.snapshot(status);
    console.log(`[scan-timing] ${JSON.stringify(summary)}`);
    return summary;
  }
}
