import crypto from 'node:crypto';
import net from 'node:net';
import { getEnv, getIpHashSecret, getTrustedProxyList } from '@/lib/env';
import {
  getInternalPeerSecret,
  normalizeSocketIp,
  verifyAndExtractPeerAddress,
} from '@/lib/security/peerHeaders';
import { isIpInCidr } from '@/lib/security/urlValidator';

export class ClientIpResolutionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ClientIpResolutionError';
  }
}

function isTrustedProxy(remoteIp: string | null | undefined, trustedProxies: string[]): boolean {
  if (!remoteIp || trustedProxies.length === 0) {
    return false;
  }
  const normalized = normalizeSocketIp(remoteIp);
  if (!normalized || net.isIP(normalized) === 0) {
    return false;
  }
  return trustedProxies.some((entry) => isIpInCidr(normalized, entry));
}

function normalizeHeaderIp(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const direct = normalizeSocketIp(trimmed);
  if (direct) return direct;

  // Handle IPv4:port format sometimes emitted by reverse proxies
  const v4PortMatch = /^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/.exec(trimmed);
  if (v4PortMatch && v4PortMatch[1] && net.isIP(v4PortMatch[1]) === 4) {
    return v4PortMatch[1];
  }

  return null;
}

export interface ExtractClientIpInput {
  remoteAddress?: string | null;
  headers: Headers;
  trustedProxies: string[];
  /**
   * Optional dedicated single-IP header overwritten by a trusted reverse proxy
   * (for example `cf-connecting-ip` or `x-real-ip`). Ignored unless
   * `remoteAddress` matches `trustedProxies`.
   */
  trustedIpHeader?: string | null;
}

/**
 * Extracts the client IP safely:
 * - Forwarded headers (trustedIpHeader, X-Forwarded-For, X-Real-IP) are ONLY
 *   trusted when `remoteAddress` matches a configured entry in TRUSTED_PROXY_IPS.
 * - When `trustedIpHeader` is configured and `remoteAddress` is trusted, that
 *   single-value header is preferred (for proxies configured to overwrite it).
 * - Otherwise `X-Forwarded-For` is walked right-to-left skipping trusted
 *   proxies, returning the first untrusted IP.
 */
export function extractClientIp(input: ExtractClientIpInput): string {
  const directIp = normalizeHeaderIp(input.remoteAddress);
  const trusted = input.trustedProxies;

  if (!isTrustedProxy(directIp, trusted)) {
    return directIp ?? 'unknown';
  }

  const configuredHeader = input.trustedIpHeader?.trim().toLowerCase();
  if (configuredHeader) {
    const headerValue = normalizeHeaderIp(input.headers.get(configuredHeader));
    if (headerValue) {
      return headerValue;
    }
  }

  const forwardedFor = input.headers.get('x-forwarded-for');
  if (forwardedFor) {
    const hops = forwardedFor
      .split(',')
      .map((part) => normalizeHeaderIp(part))
      .filter((ip): ip is string => ip !== null);

    for (let i = hops.length - 1; i >= 0; i -= 1) {
      const hop = hops[i];
      if (!hop) continue;
      if (!isTrustedProxy(hop, trusted)) {
        return hop;
      }
    }
    if (hops[0]) {
      return hops[0];
    }
  }

  const realIp = normalizeHeaderIp(input.headers.get('x-real-ip'));
  if (realIp) {
    return realIp;
  }

  return directIp ?? 'unknown';
}

export function hashClientIp(ip: string, secret: string): string {
  if (!secret || secret.length < 16) {
    throw new Error('HMAC secret for client IP hashing must be at least 16 characters.');
  }
  return crypto.createHmac('sha256', secret).update(ip).digest('hex');
}

export interface GetHashedClientKeyOptions {
  remoteAddress?: string | null;
  peerSecret?: string | null;
  trustedProxies?: string[];
  trustedIpHeader?: string | null;
  ipHashSecret?: string;
}

/**
 * Resolves the verified client IP and hashes it with HMAC-SHA256.
 * Fails closed by throwing `ClientIpResolutionError` if no verified peer IP
 * is available (never silently collapses all clients into a shared "unknown" bucket).
 */
export function getHashedClientKey(
  request: Request,
  options: GetHashedClientKeyOptions = {}
): string {
  const env = getEnv();
  const peerSecret =
    options.peerSecret !== undefined ? options.peerSecret : getInternalPeerSecret();
  const verifiedPeerIp =
    normalizeHeaderIp(options.remoteAddress) ??
    verifyAndExtractPeerAddress(request.headers, peerSecret);

  if (!verifiedPeerIp) {
    throw new ClientIpResolutionError(
      'Unable to verify the connecting peer IP. Run SEO Doctor using the custom server (npm run dev / npm start).'
    );
  }

  const trustedProxies = options.trustedProxies ?? getTrustedProxyList(env.TRUSTED_PROXY_IPS);
  const trustedIpHeader =
    options.trustedIpHeader !== undefined ? options.trustedIpHeader : (env.CLIENT_IP_HEADER ?? null);
  const ipHashSecret = options.ipHashSecret ?? getIpHashSecret(env);

  const clientIp = extractClientIp({
    remoteAddress: verifiedPeerIp,
    headers: request.headers,
    trustedProxies,
    trustedIpHeader,
  });

  if (clientIp === 'unknown') {
    throw new ClientIpResolutionError('Unable to determine a valid client IP address.');
  }

  return hashClientIp(clientIp, ipHashSecret);
}
