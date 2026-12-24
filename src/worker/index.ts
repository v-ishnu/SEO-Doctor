import { Worker } from 'bullmq';
import { getEnv } from '@/lib/env';
import { createRedisConnection } from '@/lib/queue/connection';
import {
  SCAN_QUEUE_NAME,
  SITE_SCAN_QUEUE_NAME,
  type ScanJobPayload,
} from '@/lib/queue/scanQueue';
import { processScanJob } from './processScan';

const env = getEnv();
const singleConnection = createRedisConnection(env.REDIS_URL);
const siteConnection = createRedisConnection(env.REDIS_URL);

const WORKER_VERSION = '2026-12-23-unlimited-batched-v1';

// Dedicated worker for single-page audits so long site crawls never starve them.
const singleScanWorker = new Worker<ScanJobPayload>(
  SCAN_QUEUE_NAME,
  async (job) => {
    const { scanId, url } = job.data;
    console.log(`[worker:single] Starting job ${job.id ?? 'unknown'} for scanId=${scanId}`);
    await processScanJob(scanId, url, 'single', job.timestamp);
    console.log(`[worker:single] Completed job ${job.id ?? 'unknown'} for scanId=${scanId}`);
  },
  {
    connection: singleConnection,
    concurrency: env.SCAN_WORKER_CONCURRENCY,
  }
);

// Dedicated worker for multi-page site crawls (unlimited by default, processed in batches).
const siteScanWorker = new Worker<ScanJobPayload>(
  SITE_SCAN_QUEUE_NAME,
  async (job) => {
    const { scanId, url, mode } = job.data;
    const resolvedMode = mode === 'list' ? 'list' : 'site';
    console.log(`[worker:${resolvedMode}] Starting job ${job.id ?? 'unknown'} for scanId=${scanId}`);
    await processScanJob(scanId, url, resolvedMode, job.timestamp);
    console.log(`[worker:${resolvedMode}] Completed job ${job.id ?? 'unknown'} for scanId=${scanId}`);
  },
  {
    connection: siteConnection,
    concurrency: env.SITE_SCAN_WORKER_CONCURRENCY,
  }
);

singleScanWorker.on('failed', (job, err) => {
  console.error(`[worker:single] Job ${job?.id ?? 'unknown'} failed:`, err.message);
});

siteScanWorker.on('failed', (job, err) => {
  console.error(`[worker:site] Job ${job?.id ?? 'unknown'} failed:`, err.message);
});

singleScanWorker.on('ready', () => {
  console.log(
    `[worker:single] Ready on "${SCAN_QUEUE_NAME}" (concurrency=${env.SCAN_WORKER_CONCURRENCY})`
  );
});

siteScanWorker.on('ready', () => {
  console.log(
    `[worker:site] Ready (${WORKER_VERSION}) on "${SITE_SCAN_QUEUE_NAME}" (concurrency=${env.SITE_SCAN_WORKER_CONCURRENCY}, pageLimit=${env.CRAWL_MAX_PAGES_LIMIT === 0 ? 'unlimited' : env.CRAWL_MAX_PAGES_LIMIT}, batchSize=${env.CRAWL_BATCH_SIZE}, hostDelayMs=${env.CRAWL_HOST_DELAY_MS})`
  );
});

async function shutdown(signal: string): Promise<void> {
  console.log(`[worker] Received ${signal}, shutting down gracefully...`);
  await Promise.all([singleScanWorker.close(), siteScanWorker.close()]);
  await Promise.all([singleConnection.quit(), siteConnection.quit()]);
  process.exit(0);
}

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});
process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});
