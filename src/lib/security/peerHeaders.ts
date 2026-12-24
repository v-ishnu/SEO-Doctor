import crypto from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import net from 'node:net';

export const INTERNAL_PEER_IP_HEADER = 'x-seo-doctor-peer-ip';
export const INTERNAL_PEER_SIG_HEADER = 'x-seo-doctor-peer-sig';

declare global {
  var __seoDoctorInternalPeerSecret: string | undefined;
}

/**
 * Returns the process-internal secret used to sign verified socket peer IPs
 * injected by the custom Node.js server (`server.ts`).
 * Never expose this value to clients or NEXT_PUBLIC_* variables.
 */
export function getOrCreateInternalPeerSecret(): string {
  const existingEnv = process.env.SEO_DOCTOR_INTERNAL_PEER_SECRET?.trim();
  if (existingEnv && existingEnv.length >= 32) {
    globalThis.__seoDoctorInternalPeerSecret = existingEnv;
    return existingEnv;
  }

  if (
    globalThis.__seoDoctorInternalPeerSecret &&
    globalThis.__seoDoctorInternalPeerSecret.length >= 32
  ) {
    process.env.SEO_DOCTOR_INTERNAL_PEER_SECRET = globalThis.__seoDoctorInternalPeerSecret;
    return globalThis.__seoDoctorInternalPeerSecret;
  }

  const generated = crypto.randomBytes(32).toString('hex');
  globalThis.__seoDoctorInternalPeerSecret = generated;
  process.env.SEO_DOCTOR_INTERNAL_PEER_SECRET = generated;
  return generated;
}

export function getInternalPeerSecret(): string | null {
  const fromGlobal = globalThis.__seoDoctorInternalPeerSecret?.trim();
  if (fromGlobal && fromGlobal.length >= 32) {
    return fromGlobal;
  }
  const fromEnv = process.env.SEO_DOCTOR_INTERNAL_PEER_SECRET?.trim();
  if (fromEnv && fromEnv.length >= 32) {
    return fromEnv;
  }
  return null;
}

/**
 * Normalizes Node.js socket addresses so dual-stack IPv4-mapped IPv6 addresses
 * (e.g. `::ffff:203.0.113.10`) map consistently to `203.0.113.10`.
 */
export function normalizeSocketIp(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const mappedMatch = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(trimmed);
  if (mappedMatch && mappedMatch[1] && net.isIP(mappedMatch[1]) === 4) {
    return mappedMatch[1];
  }

  if (net.isIP(trimmed) !== 0) {
    return trimmed;
  }

  return null;
}

export function signPeerAddress(ip: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(`peer-ip:${ip}`).digest('hex');
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Verifies the HMAC-signed peer IP header attached by `server.ts`.
 * Returns null if either header is missing, malformed, or forged.
 */
export function verifyAndExtractPeerAddress(
  headers: Headers,
  secret: string | null
): string | null {
  if (!secret || secret.length < 32) return null;

  const rawIp = headers.get(INTERNAL_PEER_IP_HEADER);
  const rawSig = headers.get(INTERNAL_PEER_SIG_HEADER);
  if (!rawIp || !rawSig) return null;

  const normalized = normalizeSocketIp(rawIp);
  if (!normalized) return null;

  const expectedSig = signPeerAddress(normalized, secret);
  if (!timingSafeHexEqual(rawSig.trim(), expectedSig)) {
    return null;
  }

  return normalized;
}

function stripRawHeaderPairs(rawHeaders: string[] | undefined, blockedNames: Set<string>): string[] {
  if (!rawHeaders) return [];
  const filtered: string[] = [];
  for (let i = 0; i < rawHeaders.length; i += 2) {
    const name = rawHeaders[i];
    const value = rawHeaders[i + 1];
    if (name === undefined || value === undefined) continue;
    if (blockedNames.has(name.toLowerCase())) continue;
    filtered.push(name, value);
  }
  return filtered;
}

/**
 * Strips any client-supplied internal peer headers from both `req.headers` and
 * `req.rawHeaders`, then injects the real TCP socket peer IP signed with the
 * process-internal HMAC secret.
 */
export function applyVerifiedPeerHeaders(req: IncomingMessage, secret: string): string | null {
  const blockedNames = new Set([INTERNAL_PEER_IP_HEADER, INTERNAL_PEER_SIG_HEADER]);

  delete req.headers[INTERNAL_PEER_IP_HEADER];
  delete req.headers[INTERNAL_PEER_SIG_HEADER];

  const cleanedRaw = stripRawHeaderPairs(req.rawHeaders, blockedNames);
  const peerIp = normalizeSocketIp(req.socket?.remoteAddress);

  if (peerIp) {
    const sig = signPeerAddress(peerIp, secret);
    req.headers[INTERNAL_PEER_IP_HEADER] = peerIp;
    req.headers[INTERNAL_PEER_SIG_HEADER] = sig;
    cleanedRaw.push(INTERNAL_PEER_IP_HEADER, peerIp, INTERNAL_PEER_SIG_HEADER, sig);
  }

  if (Array.isArray(req.rawHeaders)) {
    req.rawHeaders = cleanedRaw;
  }

  return peerIp;
}
