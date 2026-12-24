import http from 'node:http';
import https from 'node:https';
import type { LookupFunction } from 'node:net';
import { getEnv } from '@/lib/env';
import {
  resolveAndValidateHost,
  UrlValidationError,
  validateAndNormalizeUrl,
  type LookupFn,
  type ResolvedAddress,
} from '@/lib/security/urlValidator';

export interface RedirectHop {
  url: string;
  status: number;
}

export interface SafeFetchOptions {
  method?: 'GET' | 'HEAD';
  headers?: Record<string, string>;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  userAgent?: string;
  lookupFn?: LookupFn;
  /**
   * Optional low-level transport hook for deterministic unit testing of
   * pinned-IP enforcement, redirects, timeouts, and size caps.
   * Production code always uses the default Node http/https transport.
   */
  requestImpl?: SingleRequestFn;
}

export interface SingleRequestParams {
  url: URL;
  pinned: ResolvedAddress;
  method: 'GET' | 'HEAD';
  headers: Record<string, string>;
  timeoutMs: number;
  maxBytes: number;
}

export interface SingleRequestResult {
  status: number;
  headers: Record<string, string>;
  body: Buffer;
  pinnedIp: string;
}

export type SingleRequestFn = (params: SingleRequestParams) => Promise<SingleRequestResult>;

export interface SafeFetchResult {
  url: string;
  status: number;
  headers: Record<string, string>;
  body: Buffer;
  text: string;
  redirectChain: RedirectHop[];
  responseTimeMs: number;
  pinnedIp: string;
}

export type SafeFetchErrorCode =
  | 'INVALID_URL'
  | 'BLOCKED_PROTOCOL'
  | 'BLOCKED_HOST'
  | 'BLOCKED_IP'
  | 'DNS_ERROR'
  | 'TOO_MANY_REDIRECTS'
  | 'TIMEOUT'
  | 'RESPONSE_TOO_LARGE'
  | 'NETWORK_ERROR';

export class SafeFetchError extends Error {
  public readonly code: SafeFetchErrorCode;

  constructor(code: SafeFetchErrorCode, message: string) {
    super(message);
    this.name = 'SafeFetchError';
    this.code = code;
  }
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function flattenHeaders(rawHeaders: http.IncomingHttpHeaders): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(rawHeaders)) {
    if (typeof value === 'string') {
      result[key.toLowerCase()] = value;
    } else if (Array.isArray(value)) {
      result[key.toLowerCase()] = value.join(', ');
    }
  }
  return result;
}

function createPinnedLookup(pinned: ResolvedAddress): LookupFunction {
  return (_hostname, options, callback) => {
    if (options && typeof options === 'object' && options.all) {
      callback(null, [{ address: pinned.address, family: pinned.family }]);
      return;
    }
    callback(null, pinned.address, pinned.family);
  };
}

export function defaultSingleRequest(params: SingleRequestParams): Promise<SingleRequestResult> {
  const { url, pinned, method, headers, timeoutMs, maxBytes } = params;
  const isHttps = url.protocol === 'https:';
  const requester = isHttps ? https.request : http.request;

  return new Promise((resolve, reject) => {
    let settled = false;
    const finishError = (err: Error) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    const req = requester(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port ? Number(url.port) : isHttps ? 443 : 80,
        path: `${url.pathname}${url.search}`,
        method,
        headers: {
          Host: url.host,
          ...headers,
        },
        lookup: createPinnedLookup(pinned),
        // Disable keep-alive so every request establishes a fresh connection
        // bound strictly to the validated pinned IP.
        agent: false,
        servername: isHttps ? url.hostname : undefined,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let totalBytes = 0;

        const contentLengthHeader = res.headers['content-length'];
        if (typeof contentLengthHeader === 'string') {
          const declared = Number(contentLengthHeader);
          if (Number.isFinite(declared) && declared > maxBytes) {
            res.destroy();
            req.destroy();
            finishError(
              new SafeFetchError(
                'RESPONSE_TOO_LARGE',
                `Response exceeded maximum allowed size of ${maxBytes} bytes.`
              )
            );
            return;
          }
        }

        res.on('data', (chunk: Buffer) => {
          totalBytes += chunk.length;
          if (totalBytes > maxBytes) {
            res.destroy();
            req.destroy();
            finishError(
              new SafeFetchError(
                'RESPONSE_TOO_LARGE',
                `Response exceeded maximum allowed size of ${maxBytes} bytes.`
              )
            );
            return;
          }
          chunks.push(chunk);
        });

        res.on('end', () => {
          if (settled) return;
          settled = true;
          resolve({
            status: res.statusCode ?? 0,
            headers: flattenHeaders(res.headers),
            body: Buffer.concat(chunks),
            pinnedIp: pinned.address,
          });
        });

        res.on('error', (err) => {
          finishError(new SafeFetchError('NETWORK_ERROR', err.message));
        });
      }
    );

    const timer = setTimeout(() => {
      req.destroy();
      finishError(
        new SafeFetchError('TIMEOUT', `Request timed out after ${timeoutMs}ms.`)
      );
    }, timeoutMs);

    req.on('close', () => {
      clearTimeout(timer);
    });

    req.on('error', (err) => {
      clearTimeout(timer);
      if (err instanceof SafeFetchError) {
        finishError(err);
      } else {
        finishError(new SafeFetchError('NETWORK_ERROR', err.message));
      }
    });

    req.end();
  });
}

export async function safeFetch(
  rawUrl: string,
  options: SafeFetchOptions = {}
): Promise<SafeFetchResult> {
  const env = getEnv();
  const method = options.method ?? 'GET';
  const timeoutMs = options.timeoutMs ?? env.FETCH_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? env.FETCH_MAX_BYTES;
  const maxRedirects = options.maxRedirects ?? env.MAX_REDIRECTS;
  const userAgent = options.userAgent ?? env.SCAN_USER_AGENT;
  const lookupFn = options.lookupFn;
  const requestImpl = options.requestImpl ?? defaultSingleRequest;

  const baseHeaders: Record<string, string> = {
    'User-Agent': userAgent,
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',
    ...options.headers,
  };

  let currentUrl: URL;
  try {
    currentUrl = validateAndNormalizeUrl(rawUrl);
  } catch (error) {
    if (error instanceof UrlValidationError) {
      throw new SafeFetchError(error.code, error.message);
    }
    throw error;
  }

  const redirectChain: RedirectHop[] = [];
  const startedAt = Date.now();
  const deadline = startedAt + timeoutMs;

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      throw new SafeFetchError('TIMEOUT', `Request timed out after ${timeoutMs}ms.`);
    }

    let pinned: ResolvedAddress;
    try {
      const resolved = await resolveAndValidateHost(currentUrl.hostname, lookupFn);
      pinned = resolved.pinned;
    } catch (error) {
      if (error instanceof UrlValidationError) {
        throw new SafeFetchError(error.code, error.message);
      }
      throw error;
    }

    const res = await requestImpl({
      url: currentUrl,
      pinned,
      method,
      headers: baseHeaders,
      timeoutMs: remainingMs,
      maxBytes,
    });

    const location = res.headers['location'];
    if (REDIRECT_STATUSES.has(res.status) && location) {
      if (hop >= maxRedirects) {
        throw new SafeFetchError(
          'TOO_MANY_REDIRECTS',
          `Exceeded maximum redirect limit (${maxRedirects}).`
        );
      }

      redirectChain.push({
        url: currentUrl.toString(),
        status: res.status,
      });

      let nextUrl: URL;
      try {
        nextUrl = validateAndNormalizeUrl(new URL(location, currentUrl).toString());
      } catch (error) {
        if (error instanceof UrlValidationError) {
          throw new SafeFetchError(
            error.code,
            `Redirect target blocked or invalid: ${error.message}`
          );
        }
        throw new SafeFetchError('INVALID_URL', 'Redirect location header is invalid.');
      }

      currentUrl = nextUrl;
      continue;
    }

    return {
      url: currentUrl.toString(),
      status: res.status,
      headers: res.headers,
      body: res.body,
      text: res.body.toString('utf8'),
      redirectChain,
      responseTimeMs: Date.now() - startedAt,
      pinnedIp: res.pinnedIp,
    };
  }

  throw new SafeFetchError(
    'TOO_MANY_REDIRECTS',
    `Exceeded maximum redirect limit (${maxRedirects}).`
  );
}
