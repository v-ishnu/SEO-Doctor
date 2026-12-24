import crypto from 'node:crypto';
import type IORedis from 'ioredis';
import { getSharedRedisConnection } from '@/lib/queue/connection';

export interface HostLease {
  host: string;
  token: string;
  release(): Promise<void>;
}

export interface HostAcquireOptions {
  maxConcurrency: number;
  minDelayMs: number;
  leaseTtlMs?: number;
  deadlineMs?: number;
}

export interface HostLimiter {
  tryAcquire(host: string, options: HostAcquireOptions): Promise<{ lease: HostLease | null; waitMs: number }>;
  acquire(host: string, options: HostAcquireOptions): Promise<HostLease | null>;
  reportBackoff(host: string, backoffMs: number): Promise<void>;
}

const DEFAULT_LEASE_TTL_MS = 60_000;

const ACQUIRE_LUA = `
local inflightKey = KEYS[1]
local nextKey = KEYS[2]
local maxConcurrency = tonumber(ARGV[1])
local minDelayMs = tonumber(ARGV[2])
local leaseTtlMs = tonumber(ARGV[3])
local token = ARGV[4]

local t = redis.call("TIME")
local nowMs = (tonumber(t[1]) * 1000) + math.floor(tonumber(t[2]) / 1000)

-- Prune expired leases so crashed workers never wedge a host permanently.
redis.call("ZREMRANGEBYSCORE", inflightKey, "-inf", nowMs)

local active = redis.call("ZCARD", inflightKey)
if active >= maxConcurrency then
  return {0, 150}
end

local nextRaw = redis.call("GET", nextKey)
local nextAllowed = nextRaw and tonumber(nextRaw) or 0
if nowMs < nextAllowed then
  return {0, math.max(10, nextAllowed - nowMs)}
end

local expiryMs = nowMs + leaseTtlMs
redis.call("ZADD", inflightKey, expiryMs, token)

-- Never shorten the ZSET key TTL when another holder may have a longer lease.
local desiredPttl = leaseTtlMs + 5000
local currentPttl = redis.call("PTTL", inflightKey)
if currentPttl < desiredPttl then
  redis.call("PEXPIRE", inflightKey, desiredPttl)
end

if minDelayMs > 0 then
  local newNext = nowMs + minDelayMs
  redis.call("SET", nextKey, tostring(newNext), "PX", minDelayMs + 60000)
end

return {1, 0}
`;

const RELEASE_LUA = `
redis.call("ZREM", KEYS[1], ARGV[1])
return 1
`;

const BACKOFF_LUA = `
local nextKey = KEYS[1]
local backoffMs = tonumber(ARGV[1])

local t = redis.call("TIME")
local nowMs = (tonumber(t[1]) * 1000) + math.floor(tonumber(t[2]) / 1000)

local candidate = nowMs + backoffMs
local currentRaw = redis.call("GET", nextKey)
local current = currentRaw and tonumber(currentRaw) or 0
if candidate > current then
  redis.call("SET", nextKey, tostring(candidate), "PX", backoffMs + 60000)
end
return 1
`;

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeHostKey(host: string): string {
  return host.trim().toLowerCase();
}

export function createRedisHostLimiter(
  redis?: IORedis,
  sleepFn: (ms: number) => Promise<void> = defaultSleep
): HostLimiter {
  const client = () => redis ?? getSharedRedisConnection();

  const tryAcquire: HostLimiter['tryAcquire'] = async (rawHost, options) => {
    const host = normalizeHostKey(rawHost);
    const inflightKey = `seodoctor:host:${host}:inflight`;
    const nextKey = `seodoctor:host:${host}:next`;
    const token = crypto.randomUUID();
    const leaseTtlMs = options.leaseTtlMs ?? DEFAULT_LEASE_TTL_MS;

    const raw = (await client().eval(
      ACQUIRE_LUA,
      2,
      inflightKey,
      nextKey,
      options.maxConcurrency,
      options.minDelayMs,
      leaseTtlMs,
      token
    )) as [number | string, number | string];

    const allowed = Number(raw[0]) === 1;
    const waitMs = Math.max(0, Number(raw[1]));

    if (!allowed) {
      return { lease: null, waitMs };
    }

    let released = false;
    return {
      lease: {
        host,
        token,
        release: async () => {
          if (released) return;
          released = true;
          await client().eval(RELEASE_LUA, 1, inflightKey, token);
        },
      },
      waitMs: 0,
    };
  };

  const acquire: HostLimiter['acquire'] = async (rawHost, options) => {
    while (true) {
      if (options.deadlineMs !== undefined && Date.now() >= options.deadlineMs) {
        return null;
      }

      const { lease, waitMs } = await tryAcquire(rawHost, options);
      if (lease) {
        return lease;
      }

      const remaining =
        options.deadlineMs !== undefined ? Math.max(0, options.deadlineMs - Date.now()) : waitMs;
      if (options.deadlineMs !== undefined && remaining <= 0) {
        return null;
      }

      const sleepMs = Math.min(waitMs > 0 ? waitMs : 100, remaining > 0 ? remaining : 100);
      await sleepFn(sleepMs);
    }
  };

  const reportBackoff: HostLimiter['reportBackoff'] = async (rawHost, backoffMs) => {
    if (backoffMs <= 0) return;
    const host = normalizeHostKey(rawHost);
    const nextKey = `seodoctor:host:${host}:next`;
    await client().eval(BACKOFF_LUA, 1, nextKey, Math.ceil(backoffMs));
  };

  return { tryAcquire, acquire, reportBackoff };
}

interface HostBucketState {
  inflight: Map<string, number>;
  nextAllowedMs: number;
}

/**
 * In-memory equivalent of `createRedisHostLimiter` sharing the exact same
 * lease/delay/backoff contract. Useful for unit testing concurrent workers.
 */
export function createInMemoryHostLimiter(options: {
  nowFn?: () => number;
  sleepFn?: (ms: number) => Promise<void>;
} = {}): HostLimiter {
  const nowFn = options.nowFn ?? (() => Date.now());
  const sleepFn = options.sleepFn ?? defaultSleep;
  const hosts = new Map<string, HostBucketState>();

  const getBucket = (host: string): HostBucketState => {
    let bucket = hosts.get(host);
    if (!bucket) {
      bucket = { inflight: new Map(), nextAllowedMs: 0 };
      hosts.set(host, bucket);
    }
    return bucket;
  };

  const tryAcquire: HostLimiter['tryAcquire'] = async (rawHost, opts) => {
    const host = normalizeHostKey(rawHost);
    const bucket = getBucket(host);
    const nowMs = nowFn();

    for (const [token, expiresAt] of bucket.inflight.entries()) {
      if (expiresAt <= nowMs) {
        bucket.inflight.delete(token);
      }
    }

    if (bucket.inflight.size >= opts.maxConcurrency) {
      return { lease: null, waitMs: 50 };
    }

    if (nowMs < bucket.nextAllowedMs) {
      return { lease: null, waitMs: Math.max(10, bucket.nextAllowedMs - nowMs) };
    }

    const token = crypto.randomUUID();
    const leaseTtlMs = opts.leaseTtlMs ?? DEFAULT_LEASE_TTL_MS;
    bucket.inflight.set(token, nowMs + leaseTtlMs);
    if (opts.minDelayMs > 0) {
      bucket.nextAllowedMs = nowMs + opts.minDelayMs;
    }

    let released = false;
    return {
      lease: {
        host,
        token,
        release: async () => {
          if (released) return;
          released = true;
          bucket.inflight.delete(token);
        },
      },
      waitMs: 0,
    };
  };

  const acquire: HostLimiter['acquire'] = async (rawHost, opts) => {
    while (true) {
      if (opts.deadlineMs !== undefined && nowFn() >= opts.deadlineMs) {
        return null;
      }

      const { lease, waitMs } = await tryAcquire(rawHost, opts);
      if (lease) return lease;

      const remaining =
        opts.deadlineMs !== undefined ? Math.max(0, opts.deadlineMs - nowFn()) : waitMs;
      if (opts.deadlineMs !== undefined && remaining <= 0) {
        return null;
      }

      await sleepFn(Math.min(waitMs > 0 ? waitMs : 25, remaining > 0 ? remaining : 25));
    }
  };

  const reportBackoff: HostLimiter['reportBackoff'] = async (rawHost, backoffMs) => {
    if (backoffMs <= 0) return;
    const host = normalizeHostKey(rawHost);
    const bucket = getBucket(host);
    const candidate = nowFn() + Math.ceil(backoffMs);
    if (candidate > bucket.nextAllowedMs) {
      bucket.nextAllowedMs = candidate;
    }
  };

  return { tryAcquire, acquire, reportBackoff };
}
