import type IORedis from 'ioredis';
import { getSharedRedisConnection } from '@/lib/queue/connection';

export type QuotaRejectReason =
  | 'client_daily_requests'
  | 'client_daily_tokens'
  | 'global_daily_tokens';

export interface QuotaReserveParams {
  clientKey: string;
  reservedTokens: number;
  maxClientRequests: number;
  maxClientTokens: number;
  maxGlobalTokens: number;
  dayKey?: string;
}

export interface QuotaReservation {
  allowed: true;
  dayKey: string;
  clientKey: string;
  reservedTokens: number;
  adjust(actualTokens: number, refundRequest?: boolean): Promise<void>;
  refund(): Promise<void>;
}

export interface QuotaRejection {
  allowed: false;
  reason: QuotaRejectReason;
}

export interface LlmQuotaStore {
  reserve(params: QuotaReserveParams): Promise<QuotaReservation | QuotaRejection>;
}

const DAY_TTL_SECONDS = 48 * 3600;

export function getUtcDayKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Atomically checks client daily requests, client daily tokens, and global
 * daily tokens, reserving the upper-bound token estimate BEFORE calling Gemini
 * so concurrent requests can never exceed any cap.
 */
const RESERVE_LUA = `
local clientReqsKey = KEYS[1]
local clientTokensKey = KEYS[2]
local globalTokensKey = KEYS[3]

local reservedTokens = tonumber(ARGV[1])
local maxClientReqs = tonumber(ARGV[2])
local maxClientTokens = tonumber(ARGV[3])
local maxGlobalTokens = tonumber(ARGV[4])
local ttlSeconds = tonumber(ARGV[5])

local curClientReqs = tonumber(redis.call("GET", clientReqsKey) or "0")
local curClientTokens = tonumber(redis.call("GET", clientTokensKey) or "0")
local curGlobalTokens = tonumber(redis.call("GET", globalTokensKey) or "0")

if curClientReqs + 1 > maxClientReqs then
  return {0, "client_daily_requests"}
end
if curClientTokens + reservedTokens > maxClientTokens then
  return {0, "client_daily_tokens"}
end
if curGlobalTokens + reservedTokens > maxGlobalTokens then
  return {0, "global_daily_tokens"}
end

local newReqs = redis.call("INCR", clientReqsKey)
if newReqs == 1 then redis.call("EXPIRE", clientReqsKey, ttlSeconds) end

local newClientTokens = redis.call("INCRBY", clientTokensKey, reservedTokens)
if newClientTokens == reservedTokens then redis.call("EXPIRE", clientTokensKey, ttlSeconds) end

local newGlobalTokens = redis.call("INCRBY", globalTokensKey, reservedTokens)
if newGlobalTokens == reservedTokens then redis.call("EXPIRE", globalTokensKey, ttlSeconds) end

return {1, "ok"}
`;

/**
 * Adjusts a prior atomic reservation to actual billed token usage (including
 * Gemini thoughtsTokenCount). Clamps counters at >= 0.
 */
const ADJUST_LUA = `
local clientReqsKey = KEYS[1]
local clientTokensKey = KEYS[2]
local globalTokensKey = KEYS[3]

local tokenDelta = tonumber(ARGV[1])
local refundReq = tonumber(ARGV[2])

local function applyDelta(key, delta)
  local current = tonumber(redis.call("GET", key) or "0")
  local nextVal = current + delta
  if nextVal < 0 then nextVal = 0 end
  redis.call("SET", key, tostring(nextVal), "KEEPTTL")
end

if tokenDelta ~= 0 then
  applyDelta(clientTokensKey, tokenDelta)
  applyDelta(globalTokensKey, tokenDelta)
end

if refundReq == 1 then
  applyDelta(clientReqsKey, -1)
end

return 1
`;

export function createRedisLlmQuotaStore(redis?: IORedis): LlmQuotaStore {
  const client = () => redis ?? getSharedRedisConnection();

  return {
    async reserve(params) {
      const dayKey = params.dayKey ?? getUtcDayKey();
      const reservedTokens = Math.max(0, Math.ceil(params.reservedTokens));
      const clientReqsKey = `seodoctor:llm:day:${dayKey}:client:${params.clientKey}:reqs`;
      const clientTokensKey = `seodoctor:llm:day:${dayKey}:client:${params.clientKey}:tokens`;
      const globalTokensKey = `seodoctor:llm:day:${dayKey}:global:tokens`;

      const raw = (await client().eval(
        RESERVE_LUA,
        3,
        clientReqsKey,
        clientTokensKey,
        globalTokensKey,
        reservedTokens,
        params.maxClientRequests,
        params.maxClientTokens,
        params.maxGlobalTokens,
        DAY_TTL_SECONDS
      )) as [number | string, string];

      if (Number(raw[0]) !== 1) {
        return {
          allowed: false,
          reason: (raw[1] as QuotaRejectReason) || 'client_daily_requests',
        };
      }

      let finalized = false;
      const adjust = async (actualTokens: number, refundRequest = false) => {
        if (finalized) return;
        finalized = true;
        const safeActual = Math.max(0, Math.ceil(actualTokens));
        const tokenDelta = safeActual - reservedTokens;
        await client().eval(
          ADJUST_LUA,
          3,
          clientReqsKey,
          clientTokensKey,
          globalTokensKey,
          tokenDelta,
          refundRequest ? 1 : 0
        );
      };

      return {
        allowed: true,
        dayKey,
        clientKey: params.clientKey,
        reservedTokens,
        adjust,
        refund: () => adjust(0, true),
      };
    },
  };
}

export function createInMemoryLlmQuotaStore(): LlmQuotaStore & {
  getUsage(clientKey: string, dayKey?: string): {
    clientReqs: number;
    clientTokens: number;
    globalTokens: number;
  };
} {
  const clientReqs = new Map<string, number>();
  const clientTokens = new Map<string, number>();
  const globalTokens = new Map<string, number>();

  return {
    async reserve(params) {
      const dayKey = params.dayKey ?? getUtcDayKey();
      const reservedTokens = Math.max(0, Math.ceil(params.reservedTokens));
      const cKey = `${dayKey}:${params.clientKey}`;

      const curReqs = clientReqs.get(cKey) ?? 0;
      const curClientTok = clientTokens.get(cKey) ?? 0;
      const curGlobalTok = globalTokens.get(dayKey) ?? 0;

      if (curReqs + 1 > params.maxClientRequests) {
        return { allowed: false, reason: 'client_daily_requests' };
      }
      if (curClientTok + reservedTokens > params.maxClientTokens) {
        return { allowed: false, reason: 'client_daily_tokens' };
      }
      if (curGlobalTok + reservedTokens > params.maxGlobalTokens) {
        return { allowed: false, reason: 'global_daily_tokens' };
      }

      clientReqs.set(cKey, curReqs + 1);
      clientTokens.set(cKey, curClientTok + reservedTokens);
      globalTokens.set(dayKey, curGlobalTok + reservedTokens);

      let finalized = false;
      const adjust = async (actualTokens: number, refundRequest = false) => {
        if (finalized) return;
        finalized = true;
        const delta = Math.max(0, Math.ceil(actualTokens)) - reservedTokens;
        clientTokens.set(cKey, Math.max(0, (clientTokens.get(cKey) ?? 0) + delta));
        globalTokens.set(dayKey, Math.max(0, (globalTokens.get(dayKey) ?? 0) + delta));
        if (refundRequest) {
          clientReqs.set(cKey, Math.max(0, (clientReqs.get(cKey) ?? 0) - 1));
        }
      };

      return {
        allowed: true,
        dayKey,
        clientKey: params.clientKey,
        reservedTokens,
        adjust,
        refund: () => adjust(0, true),
      };
    },
    getUsage(clientKey, dayKey = getUtcDayKey()) {
      const cKey = `${dayKey}:${clientKey}`;
      return {
        clientReqs: clientReqs.get(cKey) ?? 0,
        clientTokens: clientTokens.get(cKey) ?? 0,
        globalTokens: globalTokens.get(dayKey) ?? 0,
      };
    },
  };
}
