import type { IncomingMessage } from 'node:http';
import { describe, expect, it } from 'vitest';
import {
  ClientIpResolutionError,
  extractClientIp,
  getHashedClientKey,
  hashClientIp,
} from '@/lib/security/clientIp';
import {
  applyVerifiedPeerHeaders,
  INTERNAL_PEER_IP_HEADER,
  INTERNAL_PEER_SIG_HEADER,
  normalizeSocketIp,
  signPeerAddress,
  verifyAndExtractPeerAddress,
} from '@/lib/security/peerHeaders';

const PEER_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const IP_HASH_SECRET = 'test-ip-hash-secret-at-least-16-chars';

function fakeIncomingMessage(
  remoteAddress: string,
  headers: Record<string, string> = {}
): IncomingMessage {
  const lowerHeaders: Record<string, string> = {};
  const rawHeaders: string[] = [];
  for (const [k, v] of Object.entries(headers)) {
    lowerHeaders[k.toLowerCase()] = v;
    rawHeaders.push(k, v);
  }
  return {
    headers: lowerHeaders,
    rawHeaders,
    socket: { remoteAddress },
  } as unknown as IncomingMessage;
}

describe('clientIp & peerHeaders', () => {
  it('ignores forwarded headers (including CLIENT_IP_HEADER) when remoteAddress is not a trusted proxy', () => {
    const headers = new Headers({
      'x-forwarded-for': '203.0.113.99',
      'x-real-ip': '198.51.100.5',
      'cf-connecting-ip': '192.0.2.7',
    });

    expect(
      extractClientIp({
        remoteAddress: '198.51.100.10',
        headers,
        trustedProxies: ['10.0.0.0/8'],
        trustedIpHeader: 'cf-connecting-ip',
      })
    ).toBe('198.51.100.10');

    expect(
      extractClientIp({
        remoteAddress: null,
        headers,
        trustedProxies: ['10.0.0.0/8'],
        trustedIpHeader: 'cf-connecting-ip',
      })
    ).toBe('unknown');
  });

  it('prefers configured trustedIpHeader when remoteAddress is a trusted proxy', () => {
    const headers = new Headers({
      'x-forwarded-for': '1.2.3.4, 203.0.113.7',
      'cf-connecting-ip': '198.51.100.42',
    });

    expect(
      extractClientIp({
        remoteAddress: '10.0.0.1',
        headers,
        trustedProxies: ['10.0.0.0/8'],
        trustedIpHeader: 'CF-Connecting-IP',
      })
    ).toBe('198.51.100.42');
  });

  it('walks X-Forwarded-For right-to-left when remoteAddress is a trusted proxy', () => {
    const headers = new Headers({
      'x-forwarded-for': '1.2.3.4, 203.0.113.7, 10.0.0.2',
    });

    expect(
      extractClientIp({
        remoteAddress: '10.0.0.1',
        headers,
        trustedProxies: ['10.0.0.0/8'],
      })
    ).toBe('203.0.113.7');
  });

  it('normalizes IPv4-mapped IPv6 socket addresses', () => {
    expect(normalizeSocketIp('::ffff:203.0.113.10')).toBe('203.0.113.10');
    expect(normalizeSocketIp('2001:db8::1')).toBe('2001:db8::1');
  });

  it('strips forged internal peer headers from both headers and rawHeaders before signing the real socket IP', () => {
    const req = fakeIncomingMessage('::ffff:198.51.100.25', {
      'X-SEO-Doctor-Peer-IP': '1.2.3.4',
      'X-SEO-Doctor-Peer-Sig': 'forged-signature',
    });

    const applied = applyVerifiedPeerHeaders(req, PEER_SECRET);
    expect(applied).toBe('198.51.100.25');
    expect(req.headers[INTERNAL_PEER_IP_HEADER]).toBe('198.51.100.25');
    expect(req.headers[INTERNAL_PEER_SIG_HEADER]).toBe(
      signPeerAddress('198.51.100.25', PEER_SECRET)
    );
    expect(req.rawHeaders).not.toContain('1.2.3.4');
    expect(req.rawHeaders).not.toContain('forged-signature');
  });

  it('verifies HMAC-signed peer headers and rejects missing or tampered values', () => {
    const validHeaders = new Headers({
      [INTERNAL_PEER_IP_HEADER]: '203.0.113.55',
      [INTERNAL_PEER_SIG_HEADER]: signPeerAddress('203.0.113.55', PEER_SECRET),
    });
    expect(verifyAndExtractPeerAddress(validHeaders, PEER_SECRET)).toBe('203.0.113.55');

    const tamperedHeaders = new Headers({
      [INTERNAL_PEER_IP_HEADER]: '203.0.113.99',
      [INTERNAL_PEER_SIG_HEADER]: signPeerAddress('203.0.113.55', PEER_SECRET),
    });
    expect(verifyAndExtractPeerAddress(tamperedHeaders, PEER_SECRET)).toBeNull();
    expect(verifyAndExtractPeerAddress(new Headers(), PEER_SECRET)).toBeNull();
  });

  it('fails closed in getHashedClientKey when no verified peer IP is available', () => {
    const req = new Request('http://localhost:3000/api/scans', {
      headers: {
        'x-forwarded-for': '203.0.113.9',
        [INTERNAL_PEER_IP_HEADER]: '203.0.113.9',
        [INTERNAL_PEER_SIG_HEADER]: 'invalid',
      },
    });

    expect(() =>
      getHashedClientKey(req, {
        peerSecret: PEER_SECRET,
        ipHashSecret: IP_HASH_SECRET,
        trustedProxies: [],
      })
    ).toThrow(ClientIpResolutionError);
  });

  it('hashes IPs deterministically using HMAC-SHA256 with a secret key', () => {
    const h1 = hashClientIp('203.0.113.7', 'secret-key-at-least-16-chars-1');
    const h2 = hashClientIp('203.0.113.7', 'secret-key-at-least-16-chars-1');
    const h3 = hashClientIp('203.0.113.7', 'secret-key-at-least-16-chars-2');

    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
    expect(h1).toMatch(/^[0-9a-f]{64}$/);
    expect(() => hashClientIp('203.0.113.7', 'short')).toThrow();
  });
});
