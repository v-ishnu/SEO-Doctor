import crypto from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import type { AddressInfo, LookupFunction } from 'node:net';
import type { Duplex } from 'node:stream';
import {
  resolveAndValidateHost,
  UrlValidationError,
  type LookupFn,
  type ResolvedAddress,
} from '@/lib/security/urlValidator';

export interface EgressProxyOptions {
  timeoutMs?: number;
  maxBytes?: number;
  allowedPorts?: number[];
  lookupFn?: LookupFn;
  tcpConnectImpl?: (pinned: ResolvedAddress, port: number) => net.Socket;
  httpRequestImpl?: typeof http.request;
}

export interface EgressProxyStats {
  allowedConnections: number;
  blockedConnections: number;
  blockedReasons: string[];
  pinnedIps: string[];
}

export interface EgressProxyHandle {
  host: '127.0.0.1';
  port: number;
  url: string;
  username: string;
  password: string;
  getStats(): EgressProxyStats;
  close(): Promise<void>;
}

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

function createPinnedLookup(pinned: ResolvedAddress): LookupFunction {
  return (_hostname, options, callback) => {
    if (options && typeof options === 'object' && options.all) {
      callback(null, [{ address: pinned.address, family: pinned.family }]);
      return;
    }
    callback(null, pinned.address, pinned.family);
  };
}

function timingSafeMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function checkProxyAuth(header: string | undefined, expectedHeader: string): boolean {
  if (!header) return false;
  return timingSafeMatch(header, expectedHeader);
}

function sendHttpError(res: http.ServerResponse, status: number, message: string): void {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(message);
}

function sendSocketError(socket: Duplex, statusLine: string, message: string): void {
  if (!socket.destroyed && socket.writable) {
    socket.write(`${statusLine}\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\n${message}`);
  }
  socket.destroy();
}

function stripHopByHopHeaders(
  headers: http.IncomingHttpHeaders
): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const [key, value] of Object.entries(headers)) {
    const lower = key.toLowerCase();
    if (value === undefined || HOP_BY_HOP_HEADERS.has(lower)) continue;
    out[key] = value;
  }
  return out;
}

function parseConnectAuthority(authority: string): { host: string; port: number } | null {
  if (!authority) return null;
  if (authority.startsWith('[')) {
    const closeIdx = authority.indexOf(']');
    if (closeIdx === -1) return null;
    const host = authority.slice(1, closeIdx);
    const rest = authority.slice(closeIdx + 1);
    if (!rest.startsWith(':')) return null;
    const port = Number(rest.slice(1));
    if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
    return { host, port };
  }

  const lastColon = authority.lastIndexOf(':');
  if (lastColon === -1) return null;
  const host = authority.slice(0, lastColon);
  const port = Number(authority.slice(lastColon + 1));
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { host, port };
}

/**
 * Local validating egress proxy for Playwright.
 *
 * Every outbound HTTP request and HTTPS CONNECT tunnel made by Chromium passes
 * through this proxy on 127.0.0.1. For every connection (including redirects):
 *  - Validates protocol (http/https only) and allowed ports (default: 80, 443)
 *  - Blocks HTTP Upgrade / WebSocket handshakes
 *  - Resolves DNS and rejects any private, loopback, link-local, metadata,
 *    CGNAT, reserved, or IPv4-mapped IPv6 address (fails closed)
 *  - Pins the validated IP directly on the outbound socket / http.request
 *    lookup so DNS rebinding cannot occur between validation and connect()
 *  - Enforces per-request timeouts and HTTP response byte limits
 */
export async function startEgressProxy(
  options: EgressProxyOptions = {}
): Promise<EgressProxyHandle> {
  const timeoutMs = options.timeoutMs ?? 15000;
  const maxBytes = options.maxBytes ?? 10 * 1024 * 1024;
  const allowedPorts = new Set(options.allowedPorts ?? [80, 443]);
  const lookupFn = options.lookupFn;
  const httpRequestImpl = options.httpRequestImpl ?? http.request;
  const tcpConnectImpl =
    options.tcpConnectImpl ??
    ((pinned: ResolvedAddress, port: number) =>
      net.connect({
        host: pinned.address,
        port,
        family: pinned.family,
      }));

  const username = 'seodoctor';
  const password = crypto.randomBytes(24).toString('hex');
  const expectedAuthHeader = `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;

  const stats: EgressProxyStats = {
    allowedConnections: 0,
    blockedConnections: 0,
    blockedReasons: [],
    pinnedIps: [],
  };

  const recordBlock = (reason: string) => {
    stats.blockedConnections += 1;
    if (stats.blockedReasons.length < 100) {
      stats.blockedReasons.push(reason);
    }
  };

  const server = http.createServer(async (req, res) => {
    if (!checkProxyAuth(req.headers['proxy-authorization'], expectedAuthHeader)) {
      res.writeHead(407, { 'Proxy-Authenticate': 'Basic realm="SEO Doctor Egress"' });
      res.end('Proxy authentication required');
      return;
    }

    // Block WebSockets and HTTP protocol upgrades
    if (req.headers['upgrade']) {
      recordBlock(`upgrade_blocked:${String(req.headers['upgrade'])}`);
      sendHttpError(res, 403, 'Protocol upgrades (including WebSockets) are blocked.');
      return;
    }

    if (!req.url) {
      recordBlock('missing_url');
      sendHttpError(res, 400, 'Missing request URL.');
      return;
    }

    let targetUrl: URL;
    try {
      targetUrl = new URL(req.url);
    } catch {
      recordBlock('invalid_url');
      sendHttpError(res, 400, 'Invalid proxy request URL.');
      return;
    }

    if (targetUrl.protocol !== 'http:') {
      recordBlock(`blocked_protocol:${targetUrl.protocol}`);
      sendHttpError(res, 403, 'Only http:// is allowed over plain HTTP proxy requests.');
      return;
    }

    if (targetUrl.username || targetUrl.password) {
      recordBlock('embedded_credentials');
      sendHttpError(res, 403, 'URLs with embedded credentials are blocked.');
      return;
    }

    const port = targetUrl.port ? Number(targetUrl.port) : 80;
    if (!allowedPorts.has(port)) {
      recordBlock(`blocked_port:${port}`);
      sendHttpError(res, 403, `Port ${port} is not allowed.`);
      return;
    }

    let pinned: ResolvedAddress;
    try {
      const resolved = await resolveAndValidateHost(targetUrl.hostname, lookupFn);
      pinned = resolved.pinned;
    } catch (error) {
      const message = error instanceof UrlValidationError ? error.message : 'Host blocked';
      recordBlock(`blocked_host:${targetUrl.hostname}:${message}`);
      sendHttpError(res, 403, message);
      return;
    }

    stats.allowedConnections += 1;
    stats.pinnedIps.push(pinned.address);

    const upstreamReq = httpRequestImpl(
      {
        protocol: 'http:',
        hostname: targetUrl.hostname,
        port,
        path: `${targetUrl.pathname}${targetUrl.search}`,
        method: req.method ?? 'GET',
        headers: {
          ...stripHopByHopHeaders(req.headers),
          Host: targetUrl.host,
          Connection: 'close',
        },
        lookup: createPinnedLookup(pinned),
        agent: false,
      },
      (upstreamRes) => {
        const contentLength = upstreamRes.headers['content-length'];
        if (typeof contentLength === 'string' && Number(contentLength) > maxBytes) {
          upstreamRes.destroy();
          recordBlock(`response_too_large:${contentLength}`);
          sendHttpError(res, 502, 'Upstream response exceeded size limit.');
          return;
        }

        const outHeaders = stripHopByHopHeaders(upstreamRes.headers);
        res.writeHead(upstreamRes.statusCode ?? 502, outHeaders);

        let transferred = 0;
        upstreamRes.on('data', (chunk: Buffer) => {
          transferred += chunk.length;
          if (transferred > maxBytes) {
            recordBlock(`response_too_large:${transferred}`);
            upstreamRes.destroy();
            res.destroy();
            return;
          }
          res.write(chunk);
        });

        upstreamRes.on('end', () => {
          res.end();
        });

        upstreamRes.on('error', () => {
          res.destroy();
        });
      }
    );

    upstreamReq.setTimeout(timeoutMs, () => {
      upstreamReq.destroy();
      sendHttpError(res, 504, 'Upstream request timed out.');
    });

    upstreamReq.on('error', () => {
      sendHttpError(res, 502, 'Upstream connection failed.');
    });

    req.pipe(upstreamReq);
  });

  // Handle HTTPS CONNECT tunnels and block any non-HTTP/WebSocket upgrades.
  server.on('upgrade', (_req, socket) => {
    recordBlock('websocket_upgrade_blocked');
    sendSocketError(socket, 'HTTP/1.1 403 Forbidden', 'WebSockets are blocked.');
  });

  server.on('connect', async (req, clientSocket, head) => {
    if (!checkProxyAuth(req.headers['proxy-authorization'], expectedAuthHeader)) {
      if (!clientSocket.destroyed && clientSocket.writable) {
        clientSocket.write(
          'HTTP/1.1 407 Proxy Authentication Required\r\n' +
            'Proxy-Authenticate: Basic realm="SEO Doctor Egress"\r\n' +
            'Content-Type: text/plain\r\n' +
            'Connection: close\r\n\r\n' +
            'Proxy authentication required.'
        );
      }
      clientSocket.destroy();
      return;
    }

    const authority = req.url ?? '';
    const parsed = parseConnectAuthority(authority);
    if (!parsed) {
      recordBlock(`invalid_connect_authority:${authority}`);
      sendSocketError(clientSocket, 'HTTP/1.1 400 Bad Request', 'Invalid CONNECT target.');
      return;
    }

    if (!allowedPorts.has(parsed.port)) {
      recordBlock(`blocked_connect_port:${parsed.port}`);
      sendSocketError(clientSocket, 'HTTP/1.1 403 Forbidden', `Port ${parsed.port} is blocked.`);
      return;
    }

    let pinned: ResolvedAddress;
    try {
      const resolved = await resolveAndValidateHost(parsed.host, lookupFn);
      pinned = resolved.pinned;
    } catch (error) {
      const message = error instanceof UrlValidationError ? error.message : 'Host blocked';
      recordBlock(`blocked_connect_host:${parsed.host}:${message}`);
      sendSocketError(clientSocket, 'HTTP/1.1 403 Forbidden', message);
      return;
    }

    stats.allowedConnections += 1;
    stats.pinnedIps.push(pinned.address);

    // Connect strictly to the pre-validated pinned IP (immune to DNS rebinding).
    const upstreamSocket = tcpConnectImpl(pinned, parsed.port);
    upstreamSocket.setTimeout(timeoutMs, () => {
      upstreamSocket.destroy();
      clientSocket.destroy();
    });

    const cleanup = () => {
      if (!upstreamSocket.destroyed) upstreamSocket.destroy();
      if (!clientSocket.destroyed) clientSocket.destroy();
    };

    upstreamSocket.on('error', () => {
      sendSocketError(clientSocket, 'HTTP/1.1 502 Bad Gateway', 'Upstream connection failed.');
    });

    clientSocket.on('error', cleanup);
    clientSocket.on('close', () => {
      if (!upstreamSocket.destroyed) upstreamSocket.destroy();
    });
    upstreamSocket.on('close', () => {
      if (!clientSocket.destroyed) clientSocket.destroy();
    });

    upstreamSocket.once('connect', () => {
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head && head.length > 0) {
        upstreamSocket.write(head);
      }
      upstreamSocket.pipe(clientSocket);
      clientSocket.pipe(upstreamSocket);
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve();
    });
  });

  const address = server.address() as AddressInfo;
  const port = address.port;

  return {
    host: '127.0.0.1',
    port,
    url: `http://127.0.0.1:${port}`,
    username,
    password,
    getStats: () => ({
      allowedConnections: stats.allowedConnections,
      blockedConnections: stats.blockedConnections,
      blockedReasons: [...stats.blockedReasons],
      pinnedIps: [...stats.pinnedIps],
    }),
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections?.();
      }),
  };
}
