import { describe, expect, it } from 'vitest';
import {
  safeFetch,
  SafeFetchError,
  type SingleRequestParams,
  type SingleRequestResult,
} from '@/lib/security/safeFetch';

describe('safeFetch', () => {
  it('blocks redirects to private and cloud metadata IPs', async () => {
    const requestedUrls: string[] = [];

    await expect(
      safeFetch('https://public.example.com/start', {
        lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
        requestImpl: async (params: SingleRequestParams) => {
          requestedUrls.push(params.url.toString());
          return {
            status: 302,
            headers: { location: 'http://169.254.169.254/latest/meta-data/' },
            body: Buffer.alloc(0),
            pinnedIp: params.pinned.address,
          };
        },
      })
    ).rejects.toMatchObject({ code: 'BLOCKED_IP' });

    expect(requestedUrls).toEqual(['https://public.example.com/start']);
  });

  it('prevents DNS rebinding by pinning the validated IP and blocking private re-resolution on redirect', async () => {
    let lookupCalls = 0;
    const pinnedIps: string[] = [];

    const lookupFn = async (hostname: string) => {
      lookupCalls += 1;
      if (hostname === 'rebind.example.com' && lookupCalls === 1) {
        return [{ address: '93.184.216.34', family: 4 as const }];
      }
      // Second lookup flips to loopback (classic DNS rebinding attack)
      return [{ address: '127.0.0.1', family: 4 as const }];
    };

    // First request succeeds using pinned IP 93.184.216.34, redirects to same host,
    // which now resolves to 127.0.0.1 and must be blocked.
    await expect(
      safeFetch('https://rebind.example.com/step1', {
        lookupFn,
        requestImpl: async (params): Promise<SingleRequestResult> => {
          pinnedIps.push(params.pinned.address);
          // Even if DNS changes right now, the socket only receives params.pinned.address
          return {
            status: 302,
            headers: { location: 'https://rebind.example.com/step2' },
            body: Buffer.alloc(0),
            pinnedIp: params.pinned.address,
          };
        },
      })
    ).rejects.toMatchObject({ code: 'BLOCKED_IP' });

    expect(lookupCalls).toBe(2);
    expect(pinnedIps).toEqual(['93.184.216.34']);
  });

  it('follows valid redirects and records the redirect chain', async () => {
    const result = await safeFetch('http://example.com/', {
      lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
      requestImpl: async (params): Promise<SingleRequestResult> => {
        if (params.url.protocol === 'http:') {
          return {
            status: 301,
            headers: { location: 'https://example.com/' },
            body: Buffer.alloc(0),
            pinnedIp: params.pinned.address,
          };
        }
        return {
          status: 200,
          headers: { 'content-type': 'text/html' },
          body: Buffer.from('<html><title>OK</title></html>'),
          pinnedIp: params.pinned.address,
        };
      },
    });

    expect(result.url).toBe('https://example.com/');
    expect(result.status).toBe(200);
    expect(result.redirectChain).toEqual([{ url: 'http://example.com/', status: 301 }]);
  });

  it('enforces max redirect limit', async () => {
    await expect(
      safeFetch('https://loop.example.com/1', {
        maxRedirects: 2,
        lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
        requestImpl: async (params) => ({
          status: 302,
          headers: { location: `${params.url.origin}/next` },
          body: Buffer.alloc(0),
          pinnedIp: params.pinned.address,
        }),
      })
    ).rejects.toMatchObject({ code: 'TOO_MANY_REDIRECTS' });
  });

  it('propagates timeout and response-too-large errors', async () => {
    await expect(
      safeFetch('https://slow.example.com/', {
        timeoutMs: 10,
        lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
        requestImpl: async () => {
          throw new SafeFetchError('TIMEOUT', 'Request timed out');
        },
      })
    ).rejects.toMatchObject({ code: 'TIMEOUT' });

    await expect(
      safeFetch('https://huge.example.com/', {
        maxBytes: 100,
        lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
        requestImpl: async () => {
          throw new SafeFetchError('RESPONSE_TOO_LARGE', 'Too large');
        },
      })
    ).rejects.toMatchObject({ code: 'RESPONSE_TOO_LARGE' });
  });
});
