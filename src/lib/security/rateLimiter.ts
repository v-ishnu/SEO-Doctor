import { getSharedRedisConnection } from '@/lib/queue/connection';

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
}

export interface RateLimitStore {
  increment(key: string, windowSeconds: number): Promise<{ count: number; ttlSeconds: number }>;
}

const FIXED_WINDOW_LUA = `
local current = redis.call("INCR", KEYS[1])
if current == 1 then
  redis.call("EXPIRE", KEYS[1], ARGV[1])
end
local ttl = redis.call("TTL", KEYS[1])
if ttl < 0 then
  redis.call("EXPIRE", KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return {current, ttl}
`;

export function createRedisRateLimitStore(): RateLimitStore {
  return {
    async increment(key: string, windowSeconds: number) {
      const redis = getSharedRedisConnection();
      const raw = (await redis.eval(FIXED_WINDOW_LUA, 1, key, windowSeconds)) as [
        number | string,
        number | string,
      ];
      const count = Number(raw[0]);
      const ttlSeconds = Math.max(1, Number(raw[1]));
      return { count, ttlSeconds };
    },
  };
}

export async function checkRateLimit(params: {
  bucket: string;
  clientKey: string;
  limit: number;
  windowSeconds: number;
  store?: RateLimitStore;
}): Promise<RateLimitResult> {
  const store = params.store ?? createRedisRateLimitStore();
  const key = `seodoctor:rl:${params.bucket}:${params.clientKey}`;
  const { count, ttlSeconds } = await store.increment(key, params.windowSeconds);
  const nowSec = Math.floor(Date.now() / 1000);
  const allowed = count <= params.limit;

  return {
    allowed,
    limit: params.limit,
    remaining: Math.max(0, params.limit - count),
    resetAt: (nowSec + ttlSeconds) * 1000,
    retryAfterSeconds: allowed ? 0 : ttlSeconds,
  };
}
