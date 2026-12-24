import { Queue } from 'bullmq';
import type { ScanMode } from '@/lib/models/Scan';
import { getSharedRedisConnection } from '@/lib/queue/connection';

export const SCAN_QUEUE_NAME = 'seo-doctor-scans';
export const SITE_SCAN_QUEUE_NAME = 'seo-doctor-site-scans';

export interface ScanJobPayload {
  scanId: string;
  url: string;
  mode?: ScanMode;
}

declare global {
  var __seoDoctorScanQueue: Queue<ScanJobPayload> | undefined;
  var __seoDoctorSiteScanQueue: Queue<ScanJobPayload> | undefined;
}

export function getQueueNameForMode(mode: ScanMode): string {
  return mode === 'single' ? SCAN_QUEUE_NAME : SITE_SCAN_QUEUE_NAME;
}

export function getScanQueue(): Queue<ScanJobPayload> {
  if (!globalThis.__seoDoctorScanQueue) {
    globalThis.__seoDoctorScanQueue = new Queue<ScanJobPayload>(SCAN_QUEUE_NAME, {
      connection: getSharedRedisConnection(),
      defaultJobOptions: {
        attempts: 2,
        backoff: {
          type: 'exponential',
          delay: 2000,
        },
        removeOnComplete: {
          count: 500,
          age: 24 * 3600,
        },
        removeOnFail: {
          count: 500,
          age: 7 * 24 * 3600,
        },
      },
    });
  }
  return globalThis.__seoDoctorScanQueue;
}

export function getSiteScanQueue(): Queue<ScanJobPayload> {
  if (!globalThis.__seoDoctorSiteScanQueue) {
    globalThis.__seoDoctorSiteScanQueue = new Queue<ScanJobPayload>(SITE_SCAN_QUEUE_NAME, {
      connection: getSharedRedisConnection(),
      defaultJobOptions: {
        attempts: 2,
        backoff: {
          type: 'exponential',
          delay: 5000,
        },
        removeOnComplete: {
          count: 200,
          age: 24 * 3600,
        },
        removeOnFail: {
          count: 200,
          age: 7 * 24 * 3600,
        },
      },
    });
  }
  return globalThis.__seoDoctorSiteScanQueue;
}

export function getQueueForMode(mode: ScanMode): Queue<ScanJobPayload> {
  return mode === 'single' ? getScanQueue() : getSiteScanQueue();
}
