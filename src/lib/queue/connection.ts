import IORedis from 'ioredis';
import { getEnv } from '@/lib/env';

declare global {
  var __seoDoctorRedis: IORedis | undefined;
}

export function createRedisConnection(url?: string): IORedis {
  const redisUrl = url ?? getEnv().REDIS_URL;
  return new IORedis(redisUrl, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  });
}

export function getSharedRedisConnection(): IORedis {
  if (!globalThis.__seoDoctorRedis) {
    globalThis.__seoDoctorRedis = createRedisConnection();
  }
  return globalThis.__seoDoctorRedis;
}
