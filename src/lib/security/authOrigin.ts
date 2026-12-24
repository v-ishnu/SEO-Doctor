import type { IncomingMessage } from 'node:http';

export interface CanonicalAuthOrigin {
  /** e.g. "http://localhost:3000" */
  origin: string;
  /** e.g. "localhost:3000" */
  host: string;
  /** "http" or "https" (no trailing colon) */
  protocol: 'http' | 'https';
  /** Normalized auth base path, e.g. "/api/auth" */
  basePath: string;
}

const FORWARDED_HOST_HEADERS = new Set([
  'x-forwarded-host',
  'x-forwarded-proto',
  'x-forwarded-port',
  'forwarded',
]);

/**
 * Parses `AUTH_URL` (or `NEXTAUTH_URL`) into a validated canonical origin object.
 * Returns null if unset or invalid.
 */
export function parseCanonicalAuthOrigin(
  rawUrl: string | undefined,
  defaultBasePath = '/api/auth'
): CanonicalAuthOrigin | null {
  const trimmed = rawUrl?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    const basePath =
      cleanPath && cleanPath !== '/' ? cleanPath : defaultBasePath;
    return {
      origin: parsed.origin,
      host: parsed.host,
      protocol: parsed.protocol === 'https:' ? 'https' : 'http',
      basePath,
    };
  } catch {
    return null;
  }
}

function stripRawHeaders(rawHeaders: string[], namesToStrip: Set<string>): string[] {
  const cleaned: string[] = [];
  for (let i = 0; i < rawHeaders.length; i += 2) {
    const name = rawHeaders[i];
    const value = rawHeaders[i + 1];
    if (name === undefined || value === undefined) continue;
    if (namesToStrip.has(name.toLowerCase())) continue;
    cleaned.push(name, value);
  }
  return cleaned;
}

export function isAuthPath(rawUrl: string | undefined, basePath = '/api/auth'): boolean {
  if (!rawUrl) return false;
  const pathname = rawUrl.split('?')[0] ?? '';
  return pathname === basePath || pathname.startsWith(`${basePath}/`);
}

/**
 * Sanitizes forwarding headers on every incoming request so client-supplied
 * `Host` / `X-Forwarded-Host` / `X-Forwarded-Proto` / `Forwarded` headers can
 * never poison Auth.js URL generation.
 *
 * When `authOrigin` is configured and the request targets an Auth.js route
 * (`/api/auth/*`), pins `host`, `x-forwarded-host`, and `x-forwarded-proto`
 * strictly from `AUTH_URL` while keeping the server bound to `127.0.0.1`.
 */
export function applyCanonicalAuthHeaders(
  req: Pick<IncomingMessage, 'url' | 'headers' | 'rawHeaders'>,
  authOrigin: CanonicalAuthOrigin | null
): void {
  const toStrip = new Set<string>(FORWARDED_HOST_HEADERS);
  const targetsAuth = Boolean(authOrigin && isAuthPath(req.url, authOrigin.basePath));

  if (targetsAuth) {
    toStrip.add('host');
  }

  for (const name of toStrip) {
    delete req.headers[name];
  }

  if (Array.isArray(req.rawHeaders)) {
    const cleaned = stripRawHeaders(req.rawHeaders, toStrip);
    if (targetsAuth && authOrigin) {
      cleaned.push(
        'Host',
        authOrigin.host,
        'X-Forwarded-Host',
        authOrigin.host,
        'X-Forwarded-Proto',
        authOrigin.protocol
      );
    }
    req.rawHeaders = cleaned;
  }

  if (targetsAuth && authOrigin) {
    req.headers['host'] = authOrigin.host;
    req.headers['x-forwarded-host'] = authOrigin.host;
    req.headers['x-forwarded-proto'] = authOrigin.protocol;
  }
}

/**
 * Rewrites a Web `Request` / `NextRequest` URL origin strictly to `AUTH_URL`
 * and removes untrusted forwarding headers before handing it to Auth.js.
 */
export function buildCanonicalAuthRequest(
  request: Request,
  rawAuthUrl: string | undefined = process.env.AUTH_URL
): Request {
  const authOrigin = parseCanonicalAuthOrigin(rawAuthUrl);
  const headers = new Headers(request.headers);
  for (const name of FORWARDED_HOST_HEADERS) {
    headers.delete(name);
  }

  let targetUrl = request.url;
  if (authOrigin) {
    const parsed = new URL(request.url);
    const canonical = new URL(`${parsed.pathname}${parsed.search}`, authOrigin.origin);
    targetUrl = canonical.toString();
    headers.set('host', authOrigin.host);
    headers.set('x-forwarded-host', authOrigin.host);
    headers.set('x-forwarded-proto', authOrigin.protocol);
  }

  const init: RequestInit & { duplex?: 'half' } = {
    method: request.method,
    headers,
    redirect: request.redirect,
  };
  if (request.method !== 'GET' && request.method !== 'HEAD' && request.body) {
    init.body = request.body;
    init.duplex = 'half';
  }
  return new Request(targetUrl, init);
}
