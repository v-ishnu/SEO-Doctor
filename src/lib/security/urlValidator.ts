import dns from 'node:dns';
import net from 'node:net';

export interface ResolvedAddress {
  address: string;
  family: 4 | 6;
}

export type LookupFn = (hostname: string) => Promise<ResolvedAddress[]>;

export class UrlValidationError extends Error {
  public readonly code: 'INVALID_URL' | 'BLOCKED_PROTOCOL' | 'BLOCKED_HOST' | 'BLOCKED_IP' | 'DNS_ERROR';

  constructor(
    code: 'INVALID_URL' | 'BLOCKED_PROTOCOL' | 'BLOCKED_HOST' | 'BLOCKED_IP' | 'DNS_ERROR',
    message: string
  ) {
    super(message);
    this.name = 'UrlValidationError';
    this.code = code;
  }
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata',
  'metadata.google.internal',
  'metadata.goog',
  'instance-data',
]);

const BLOCKED_HOST_SUFFIXES = [
  '.localhost',
  '.local',
  '.localdomain',
  '.internal',
  '.home.arpa',
];

function stripIpv6Brackets(host: string): string {
  if (host.startsWith('[') && host.endsWith(']')) {
    return host.slice(1, -1);
  }
  return host;
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let result = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const num = Number(part);
    if (num < 0 || num > 255) return null;
    result = ((result << 8) | num) >>> 0;
  }
  return result;
}

function expandIpv6(rawIp: string): number[] | null {
  const ipWithoutZone = rawIp.split('%')[0] ?? '';
  if (!ipWithoutZone) return null;

  let working = ipWithoutZone.toLowerCase();

  // Handle dotted-quad suffix (e.g. ::ffff:127.0.0.1)
  if (working.includes('.')) {
    const lastColon = working.lastIndexOf(':');
    if (lastColon === -1) return null;
    const v4Part = working.slice(lastColon + 1);
    const v4Int = ipv4ToInt(v4Part);
    if (v4Int === null) return null;
    const high = ((v4Int >>> 16) & 0xffff).toString(16);
    const low = (v4Int & 0xffff).toString(16);
    working = `${working.slice(0, lastColon + 1)}${high}:${low}`;
  }

  const halves = working.split('::');
  if (halves.length > 2) return null;

  const left = halves[0] ? halves[0].split(':').filter((s) => s.length > 0) : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':').filter((s) => s.length > 0) : [];

  const missing = 8 - (left.length + right.length);
  if (halves.length === 1 && missing !== 0) return null;
  if (halves.length === 2 && missing < 1) return null;

  const groups = [
    ...left,
    ...Array.from({ length: Math.max(0, missing) }, () => '0'),
    ...right,
  ];

  if (groups.length !== 8) return null;

  const parsed: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    parsed.push(parseInt(g, 16));
  }
  return parsed;
}

function ipv6ToBigInt(groups: number[]): bigint {
  let result = 0n;
  for (const g of groups) {
    result = (result << 16n) | BigInt(g);
  }
  return result;
}

function isBlockedIpv4Int(addr: number): boolean {
  const b0 = (addr >>> 24) & 0xff;
  const b1 = (addr >>> 16) & 0xff;
  const b2 = (addr >>> 8) & 0xff;

  if (b0 === 0) return true; // 0.0.0.0/8 unspecified / "this network"
  if (b0 === 10) return true; // 10.0.0.0/8 private
  if (b0 === 100 && b1 >= 64 && b1 <= 127) return true; // 100.64.0.0/10 CGNAT
  if (b0 === 127) return true; // 127.0.0.0/8 loopback
  if (b0 === 169 && b1 === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (b0 === 172 && b1 >= 16 && b1 <= 31) return true; // 172.16.0.0/12 private
  if (b0 === 192 && b1 === 0 && b2 === 0) return true; // 192.0.0.0/24 IETF protocol assignments
  if (b0 === 192 && b1 === 0 && b2 === 2) return true; // 192.0.2.0/24 TEST-NET-1
  if (b0 === 192 && b1 === 168) return true; // 192.168.0.0/16 private
  if (b0 === 198 && (b1 === 18 || b1 === 19)) return true; // 198.18.0.0/15 benchmarking
  if (b0 === 198 && b1 === 51 && b2 === 100) return true; // 198.51.100.0/24 TEST-NET-2
  if (b0 === 203 && b1 === 0 && b2 === 113) return true; // 203.0.113.0/24 TEST-NET-3
  if (b0 >= 224) return true; // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved + broadcast
  return false;
}

export function isBlockedIp(rawIp: string): boolean {
  const cleaned = stripIpv6Brackets(rawIp.trim());
  const family = net.isIP(cleaned);

  if (family === 4) {
    const int = ipv4ToInt(cleaned);
    return int === null || isBlockedIpv4Int(int);
  }

  if (family === 6) {
    const groups = expandIpv6(cleaned);
    if (!groups) return true;

    const g0 = groups[0] ?? 0;
    const g1 = groups[1] ?? 0;
    const g2 = groups[2] ?? 0;
    const g3 = groups[3] ?? 0;
    const g4 = groups[4] ?? 0;
    const g5 = groups[5] ?? 0;
    const g6 = groups[6] ?? 0;
    const g7 = groups[7] ?? 0;

    // :: (unspecified) and ::1 (loopback)
    if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0 && g6 === 0) {
      if (g7 === 0 || g7 === 1) return true;
    }

    // IPv4-mapped IPv6 ::ffff:a.b.c.d
    if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff) {
      const embeddedV4 = ((g6 << 16) | g7) >>> 0;
      return isBlockedIpv4Int(embeddedV4);
    }

    // NAT64 well-known prefix 64:ff9b::/96
    if (g0 === 0x0064 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
      const embeddedV4 = ((g6 << 16) | g7) >>> 0;
      return isBlockedIpv4Int(embeddedV4);
    }

    // Discard-only 100::/64
    if (g0 === 0x0100 && g1 === 0 && g2 === 0 && g3 === 0) return true;

    // Documentation 2001:db8::/32
    if (g0 === 0x2001 && g1 === 0x0db8) return true;

    // Teredo 2001::/32 (can tunnel to arbitrary IPv4)
    if (g0 === 0x2001 && g1 === 0x0000) return true;

    // 6to4 2002::/16 — check embedded IPv4 in bits 16..47
    if (g0 === 0x2002) {
      const embeddedV4 = ((g1 << 16) | g2) >>> 0;
      return isBlockedIpv4Int(embeddedV4);
    }

    // Unique local fc00::/7
    if ((g0 & 0xfe00) === 0xfc00) return true;

    // Link-local fe80::/10
    if ((g0 & 0xffc0) === 0xfe80) return true;

    // Site-local deprecated fec0::/10
    if ((g0 & 0xffc0) === 0xfec0) return true;

    // Multicast ff00::/8
    if ((g0 & 0xff00) === 0xff00) return true;

    return false;
  }

  // Unparseable IP string — fail closed.
  return true;
}

export function isBlockedHostname(rawHostname: string): boolean {
  const host = stripIpv6Brackets(rawHostname.trim().toLowerCase()).replace(/\.+$/, '');
  if (!host) return true;
  if (BLOCKED_HOSTNAMES.has(host)) return true;
  for (const suffix of BLOCKED_HOST_SUFFIXES) {
    if (host.endsWith(suffix)) return true;
  }
  return false;
}

export function validateAndNormalizeUrl(rawInput: string): URL {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new UrlValidationError('INVALID_URL', 'Please enter a website URL.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new UrlValidationError('INVALID_URL', 'URL is malformed. Include http:// or https://.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new UrlValidationError(
      'BLOCKED_PROTOCOL',
      'Only http:// and https:// URLs are allowed.'
    );
  }

  if (parsed.username || parsed.password) {
    throw new UrlValidationError(
      'INVALID_URL',
      'URLs containing embedded credentials are not allowed.'
    );
  }

  const host = stripIpv6Brackets(parsed.hostname.toLowerCase());
  if (!host) {
    throw new UrlValidationError('INVALID_URL', 'URL must include a valid hostname.');
  }

  if (isBlockedHostname(host)) {
    throw new UrlValidationError('BLOCKED_HOST', `Host "${host}" is not allowed.`);
  }

  if (net.isIP(host) !== 0 && isBlockedIp(host)) {
    throw new UrlValidationError('BLOCKED_IP', `IP address "${host}" is blocked.`);
  }

  // Remove URL fragment before crawling/fetching.
  parsed.hash = '';
  return parsed;
}

export async function defaultDnsLookup(hostname: string): Promise<ResolvedAddress[]> {
  const records = await dns.promises.lookup(hostname, { all: true, verbatim: true });
  return records.map((record) => ({
    address: record.address,
    family: record.family === 6 ? 6 : 4,
  }));
}

export async function resolveAndValidateHost(
  rawHostname: string,
  lookupFn: LookupFn = defaultDnsLookup
): Promise<{ pinned: ResolvedAddress; allAddresses: ResolvedAddress[] }> {
  const host = stripIpv6Brackets(rawHostname.trim().toLowerCase());

  if (isBlockedHostname(host)) {
    throw new UrlValidationError('BLOCKED_HOST', `Host "${host}" is not allowed.`);
  }

  const literalFamily = net.isIP(host);
  if (literalFamily !== 0) {
    if (isBlockedIp(host)) {
      throw new UrlValidationError('BLOCKED_IP', `IP address "${host}" is blocked.`);
    }
    const pinned: ResolvedAddress = {
      address: host,
      family: literalFamily === 6 ? 6 : 4,
    };
    return { pinned, allAddresses: [pinned] };
  }

  let addresses: ResolvedAddress[];
  try {
    addresses = await lookupFn(host);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'DNS resolution failed';
    throw new UrlValidationError('DNS_ERROR', `Could not resolve "${host}": ${message}`);
  }

  if (addresses.length === 0) {
    throw new UrlValidationError('DNS_ERROR', `Host "${host}" did not resolve to any IP address.`);
  }

  // Fail closed if ANY resolved record points to a blocked range.
  for (const record of addresses) {
    if (isBlockedIp(record.address)) {
      throw new UrlValidationError(
        'BLOCKED_IP',
        `Host "${host}" resolved to blocked IP address "${record.address}".`
      );
    }
  }

  const pinned = addresses[0];
  if (!pinned) {
    throw new UrlValidationError('DNS_ERROR', `Host "${host}" did not resolve to any IP address.`);
  }

  return { pinned, allAddresses: addresses };
}

export function isIpInCidr(rawIp: string, cidrOrIp: string): boolean {
  const ip = stripIpv6Brackets(rawIp.trim());
  const target = cidrOrIp.trim();
  if (!target) return false;

  const [rawNetwork, rawPrefix] = target.split('/');
  if (!rawNetwork) return false;
  const network = stripIpv6Brackets(rawNetwork.trim());

  const ipFamily = net.isIP(ip);
  const netFamily = net.isIP(network);
  if (ipFamily === 0 || netFamily === 0) return false;

  // Handle IPv4-mapped IPv6 matching against IPv4 CIDR/IP
  if (ipFamily === 6 && netFamily === 4) {
    const groups = expandIpv6(ip);
    if (
      groups &&
      groups[0] === 0 &&
      groups[1] === 0 &&
      groups[2] === 0 &&
      groups[3] === 0 &&
      groups[4] === 0 &&
      groups[5] === 0xffff
    ) {
      const g6 = groups[6] ?? 0;
      const g7 = groups[7] ?? 0;
      const v4 = `${(g6 >>> 8) & 0xff}.${g6 & 0xff}.${(g7 >>> 8) & 0xff}.${g7 & 0xff}`;
      return isIpInCidr(v4, cidrOrIp);
    }
    return false;
  }

  if (ipFamily !== netFamily) return false;

  if (ipFamily === 4) {
    const ipInt = ipv4ToInt(ip);
    const netInt = ipv4ToInt(network);
    if (ipInt === null || netInt === null) return false;
    const prefix = rawPrefix === undefined ? 32 : Number(rawPrefix);
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return false;
    if (prefix === 0) return true;
    const mask = (0xffffffff << (32 - prefix)) >>> 0;
    return (ipInt & mask) === (netInt & mask);
  }

  const ipGroups = expandIpv6(ip);
  const netGroups = expandIpv6(network);
  if (!ipGroups || !netGroups) return false;
  const prefix = rawPrefix === undefined ? 128 : Number(rawPrefix);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 128) return false;
  if (prefix === 0) return true;

  const shift = BigInt(128 - prefix);
  return (ipv6ToBigInt(ipGroups) >> shift) === (ipv6ToBigInt(netGroups) >> shift);
}
