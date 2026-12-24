import { EventEmitter } from 'node:events';
import http from 'node:http';
import net from 'node:net';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { startEgressProxy, type EgressProxyHandle } from '@/lib/security/egressProxy';
import type { ResolvedAddress } from '@/lib/security/urlValidator';

function makeAuthHeader(proxy: EgressProxyHandle): string {
  return `Basic ${Buffer.from(`${proxy.username}:${proxy.password}`).toString('base64')}`;
}

function sendRawProxyRequest(
  port: number,
  rawRequest: string
): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: '127.0.0.1', port });
    const chunks: Buffer[] = [];
    socket.on('data', (chunk) => chunks.push(chunk));
    socket.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    socket.on('error', reject);
    socket.on('connect', () => {
      socket.write(rawRequest);
    });
  });
}

function createFakeHttpRequest(
  handler: (options: http.RequestOptions) => {
    statusCode: number;
    headers: Record<string, string>;
    body?: string;
  }
): typeof http.request {
  return ((options: http.RequestOptions, callback?: (res: http.IncomingMessage) => void) => {
    const req = new PassThrough() as unknown as http.ClientRequest;
    const emitter = new EventEmitter();
    (req as unknown as { setTimeout: () => http.ClientRequest }).setTimeout = () => req;
    const origEnd = req.end.bind(req);
    req.end = ((...args: unknown[]) => {
      // Trigger lookup callback if provided, simulating Node's DNS pin usage.
      const lookup = (options as { lookup?: (h: string, o: unknown, cb: (e: null, a: string, f: number) => void) => void }).lookup;
      if (lookup) {
        lookup(String(options.hostname ?? ''), { family: 4 }, () => {
          // verified via captured options
        });
      }
      const responseSpec = handler(options);
      const resStream = new PassThrough();
      const res = resStream as unknown as http.IncomingMessage;
      res.statusCode = responseSpec.statusCode;
      res.headers = responseSpec.headers;
      process.nextTick(() => {
        callback?.(res);
        if (responseSpec.body) {
          resStream.write(Buffer.from(responseSpec.body));
        }
        resStream.end();
      });
      return origEnd(...(args as []));
    }) as typeof req.end;
    req.on = req.on.bind(req);
    void emitter;
    return req;
  }) as unknown as typeof http.request;
}

class FakeSocket extends PassThrough {
  public setTimeout() {
    return this;
  }
}

describe('egressProxy', () => {
  const handles: EgressProxyHandle[] = [];

  afterEach(async () => {
    while (handles.length > 0) {
      const handle = handles.pop();
      if (handle) await handle.close();
    }
  });

  it('rejects unauthenticated requests with 407', async () => {
    const proxy = await startEgressProxy();
    handles.push(proxy);

    const raw = await sendRawProxyRequest(
      proxy.port,
      'GET http://example.com/ HTTP/1.1\r\nHost: example.com\r\nConnection: close\r\n\r\n'
    );
    expect(raw).toContain('407 Proxy Authentication Required');
    expect(raw).toContain('Proxy-Authenticate: Basic');

    const connectRaw = await sendRawProxyRequest(
      proxy.port,
      'CONNECT example.com:443 HTTP/1.1\r\nHost: example.com:443\r\n\r\n'
    );
    expect(connectRaw).toContain('407 Proxy Authentication Required');
    expect(connectRaw).toContain('Proxy-Authenticate: Basic');
  });

  it('blocks redirect-to-private-IP across subsequent proxy requests', async () => {
    let upstreamCalls = 0;
    const proxy = await startEgressProxy({
      lookupFn: async (hostname) => {
        if (hostname === 'public.example.com') {
          return [{ address: '93.184.216.34', family: 4 }];
        }
        return [{ address: '169.254.169.254', family: 4 }];
      },
      httpRequestImpl: createFakeHttpRequest(() => {
        upstreamCalls += 1;
        return {
          statusCode: 302,
          headers: { location: 'http://169.254.169.254/latest/meta-data/' },
          body: '',
        };
      }),
    });
    handles.push(proxy);

    const auth = makeAuthHeader(proxy);
    const hop1 = await sendRawProxyRequest(
      proxy.port,
      `GET http://public.example.com/start HTTP/1.1\r\nHost: public.example.com\r\nProxy-Authorization: ${auth}\r\nConnection: close\r\n\r\n`
    );
    expect(hop1).toContain('302');
    expect(hop1.toLowerCase()).toContain('location: http://169.254.169.254/latest/meta-data/');

    // Browser follows redirect back through the egress proxy -> MUST be blocked with 403.
    const hop2 = await sendRawProxyRequest(
      proxy.port,
      `GET http://169.254.169.254/latest/meta-data/ HTTP/1.1\r\nHost: 169.254.169.254\r\nProxy-Authorization: ${auth}\r\nConnection: close\r\n\r\n`
    );
    expect(hop2).toContain('403 Forbidden');
    expect(upstreamCalls).toBe(1);
    expect(proxy.getStats().blockedConnections).toBe(1);
  });

  it('pins the resolved IP on HTTPS CONNECT and blocks DNS rebinding on the next connection', async () => {
    let lookups = 0;
    const connectedTargets: Array<{ address: string; port: number }> = [];

    const proxy = await startEgressProxy({
      lookupFn: async () => {
        lookups += 1;
        if (lookups === 1) {
          return [{ address: '93.184.216.34', family: 4 }];
        }
        // DNS flips to loopback on the second request (rebinding attack)
        return [{ address: '127.0.0.1', family: 4 }];
      },
      tcpConnectImpl: (pinned: ResolvedAddress, port: number) => {
        connectedTargets.push({ address: pinned.address, port });
        const socket = new FakeSocket();
        process.nextTick(() => {
          socket.emit('connect');
          socket.end();
        });
        return socket as unknown as net.Socket;
      },
    });
    handles.push(proxy);

    const auth = makeAuthHeader(proxy);
    const first = await sendRawProxyRequest(
      proxy.port,
      `CONNECT rebind.example.com:443 HTTP/1.1\r\nHost: rebind.example.com:443\r\nProxy-Authorization: ${auth}\r\n\r\n`
    );
    expect(first).toContain('200 Connection Established');
    expect(connectedTargets).toEqual([{ address: '93.184.216.34', port: 443 }]);

    const second = await sendRawProxyRequest(
      proxy.port,
      `CONNECT rebind.example.com:443 HTTP/1.1\r\nHost: rebind.example.com:443\r\nProxy-Authorization: ${auth}\r\n\r\n`
    );
    expect(second).toContain('403 Forbidden');
    // Crucial: tcpConnectImpl was NOT called for the rebound private IP!
    expect(connectedTargets).toEqual([{ address: '93.184.216.34', port: 443 }]);
  });

  it('blocks WebSocket upgrades and non-web CONNECT ports', async () => {
    const proxy = await startEgressProxy({
      lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
    });
    handles.push(proxy);

    const auth = makeAuthHeader(proxy);
    const wsRes = await sendRawProxyRequest(
      proxy.port,
      `GET http://example.com/ws HTTP/1.1\r\nHost: example.com\r\nProxy-Authorization: ${auth}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n`
    );
    expect(wsRes).toContain('403 Forbidden');

    const portRes = await sendRawProxyRequest(
      proxy.port,
      `CONNECT example.com:6379 HTTP/1.1\r\nHost: example.com:6379\r\nProxy-Authorization: ${auth}\r\n\r\n`
    );
    expect(portRes).toContain('403 Forbidden');
  });

  it('blocks HTTP DNS rebinding and enforces proxy response size limits', async () => {
    let lookups = 0;
    const pinnedLookups: string[] = [];

    const proxy = await startEgressProxy({
      maxBytes: 20,
      lookupFn: async () => {
        lookups += 1;
        if (lookups === 1) {
          return [{ address: '93.184.216.34', family: 4 }];
        }
        return [{ address: '10.0.0.5', family: 4 }];
      },
      httpRequestImpl: createFakeHttpRequest((options) => {
        const lookup = (options as { lookup?: (h: string, o: unknown, cb: (e: null, a: string, f: number) => void) => void }).lookup;
        lookup?.('rebind.example.com', {}, (_e, addr) => {
          pinnedLookups.push(addr);
        });
        return {
          statusCode: 200,
          headers: { 'content-length': '1024', 'content-type': 'text/plain' },
          body: 'x'.repeat(1024),
        };
      }),
    });
    handles.push(proxy);

    const auth = makeAuthHeader(proxy);
    const first = await sendRawProxyRequest(
      proxy.port,
      `GET http://rebind.example.com/big HTTP/1.1\r\nHost: rebind.example.com\r\nProxy-Authorization: ${auth}\r\nConnection: close\r\n\r\n`
    );
    expect(first).toContain('502 Bad Gateway');
    expect(pinnedLookups).toEqual(['93.184.216.34']);

    const second = await sendRawProxyRequest(
      proxy.port,
      `GET http://rebind.example.com/after-rebind HTTP/1.1\r\nHost: rebind.example.com\r\nProxy-Authorization: ${auth}\r\nConnection: close\r\n\r\n`
    );
    expect(second).toContain('403 Forbidden');
    expect(pinnedLookups).toEqual(['93.184.216.34']);
  });
});
