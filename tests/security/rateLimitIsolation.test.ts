import type { IncomingMessage } from 'node:http';
import { describe, expect, it } from 'vitest';
import { getHashedClientKey } from '@/lib/security/clientIp';
import {
  applyVerifiedPeerHeaders,
  INTERNAL_PEER_IP_HEADER,
  INTERNAL_PEER_SIG_HEADER,
} from '@/lib/security/peerHeaders';
import { checkRateLimit, type RateLimitStore } from '@/lib/security/rateLimiter';

const PEER_SECRET = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';
const IP_HASH_SECRET = 'isolation-test-hmac-secret-123456';

function createMemoryStore(): RateLimitStore {
  const counts = new Map<string, number>();
  return {
    async increment(key) {
      const next = (counts.get(key) ?? 0) + 1;
      counts.set(key, next);
      return { count: next, ttlSeconds: 60 };
    },
  };
}

/**
 * Simulates a request passing through `server.ts`, which strips any forged
 * internal peer headers and signs the real socket remoteAddress.
 */
function simulateServerRequest(
  socketRemoteAddress: string,
  clientHeaders: Record<string, string> = {}
): Request {
  const lowerHeaders: Record<string, string> = {};
  const rawHeaders: string[] = [];
  for (const [k, v] of Object.entries(clientHeaders)) {
    lowerHeaders[k.toLowerCase()] = v;
    rawHeaders.push(k, v);
  }

  const incoming = {
    headers: lowerHeaders,
    rawHeaders,
    socket: { remoteAddress: socketRemoteAddress },
  } as unknown as IncomingMessage;

  applyVerifiedPeerHeaders(incoming, PEER_SECRET);

  const webHeaders = new Headers();
  for (const [k, v] of Object.entries(incoming.headers)) {
    if (typeof v === 'string') webHeaders.set(k, v);
  }

  return new Request('http://127.0.0.1:3000/api/scans', {
    method: 'POST',
    headers: webHeaders,
  });
}

describe('rate limit client isolation & spoof resistance', () => {
  it('gives two direct clients separate rate limits and prevents forged headers from bypassing them', async () => {
    const store = createMemoryStore();
    const limit = 2;

    const hit = async (req: Request) => {
      const clientKey = getHashedClientKey(req, {
        peerSecret: PEER_SECRET,
        ipHashSecret: IP_HASH_SECRET,
        trustedProxies: [],
        trustedIpHeader: null,
      });
      return checkRateLimit({
        bucket: 'create-scan',
        clientKey,
        limit,
        windowSeconds: 60,
        store,
      });
    };

    // Client A uses up its quota (2 requests allowed, 3rd blocked).
    expect((await hit(simulateServerRequest('198.51.100.10'))).allowed).toBe(true);
    expect((await hit(simulateServerRequest('198.51.100.10'))).allowed).toBe(true);
    expect((await hit(simulateServerRequest('198.51.100.10'))).allowed).toBe(false);

    // Client A tries to spoof X-Forwarded-For, X-Real-IP, CF-Connecting-IP,
    // AND even our internal peer headers -> MUST STILL BE BLOCKED.
    const spoofedAttempt = simulateServerRequest('198.51.100.10', {
      'X-Forwarded-For': '203.0.113.200',
      'X-Real-IP': '203.0.113.201',
      'CF-Connecting-IP': '203.0.113.202',
      [INTERNAL_PEER_IP_HEADER]: '203.0.113.203',
      [INTERNAL_PEER_SIG_HEADER]: 'deadbeef',
    });
    expect((await hit(spoofedAttempt)).allowed).toBe(false);

    // Client B (different socket IP) has its own independent bucket with full quota.
    const b1 = await hit(simulateServerRequest('203.0.113.20'));
    const b2 = await hit(simulateServerRequest('203.0.113.20'));
    const b3 = await hit(simulateServerRequest('203.0.113.20'));
    expect(b1.allowed).toBe(true);
    expect(b1.remaining).toBe(1);
    expect(b2.allowed).toBe(true);
    expect(b2.remaining).toBe(0);
    expect(b3.allowed).toBe(false);
  });

  it('isolates proxied clients behind a trusted proxy and ignores forged left-hand X-Forwarded-For values', async () => {
    const store = createMemoryStore();
    const limit = 1;

    const hitBehindProxy = async (req: Request) => {
      const clientKey = getHashedClientKey(req, {
        peerSecret: PEER_SECRET,
        ipHashSecret: IP_HASH_SECRET,
        trustedProxies: ['10.0.0.1'],
        trustedIpHeader: null,
      });
      return checkRateLimit({
        bucket: 'create-scan',
        clientKey,
        limit,
        windowSeconds: 60,
        store,
      });
    };

    // Client A sends a clean request through trusted proxy 10.0.0.1.
    expect(
      (
        await hitBehindProxy(
          simulateServerRequest('10.0.0.1', { 'X-Forwarded-For': '198.51.100.10' })
        )
      ).allowed
    ).toBe(true);

    // Client A forges a fake left-hand X-Forwarded-For IP; proxy appends the real client IP on the right.
    expect(
      (
        await hitBehindProxy(
          simulateServerRequest('10.0.0.1', { 'X-Forwarded-For': '203.0.113.250, 198.51.100.10' })
        )
      ).allowed
    ).toBe(false);

    // Client B behind the exact same proxy gets its own separate limit.
    expect(
      (
        await hitBehindProxy(
          simulateServerRequest('10.0.0.1', { 'X-Forwarded-For': '203.0.113.20' })
        )
      ).allowed
    ).toBe(true);
  });
});
