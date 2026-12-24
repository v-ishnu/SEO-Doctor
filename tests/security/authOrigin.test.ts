import { describe, expect, it } from 'vitest';
import {
  applyCanonicalAuthHeaders,
  buildCanonicalAuthRequest,
  parseCanonicalAuthOrigin,
} from '@/lib/security/authOrigin';

describe('canonical Auth.js origin enforcement (AUTH_URL)', () => {
  it('parses AUTH_URL into canonical origin, host, protocol, and basePath', () => {
    expect(parseCanonicalAuthOrigin('http://localhost:3000')).toEqual({
      origin: 'http://localhost:3000',
      host: 'localhost:3000',
      protocol: 'http',
      basePath: '/api/auth',
    });

    expect(parseCanonicalAuthOrigin('https://app.example.com/api/auth')).toEqual({
      origin: 'https://app.example.com',
      host: 'app.example.com',
      protocol: 'https',
      basePath: '/api/auth',
    });

    expect(parseCanonicalAuthOrigin('ftp://invalid.example.com')).toBeNull();
    expect(parseCanonicalAuthOrigin('')).toBeNull();
  });

  it('strips spoofed forwarding headers on every request and pins AUTH_URL on /api/auth/*', () => {
    const authOrigin = parseCanonicalAuthOrigin('http://localhost:3000');

    // Auth route with 127.0.0.1 Host and spoofed X-Forwarded-Host / Proto
    const authReq = {
      url: '/api/auth/signin/google?callbackUrl=/scans',
      headers: {
        host: '127.0.0.1:3000',
        'x-forwarded-host': 'evil.example.com',
        'x-forwarded-proto': 'https',
        forwarded: 'host=evil.example.com;proto=https',
        cookie: 'test=1',
      } as Record<string, string>,
      rawHeaders: [
        'Host',
        '127.0.0.1:3000',
        'X-Forwarded-Host',
        'evil.example.com',
        'X-Forwarded-Proto',
        'https',
        'Forwarded',
        'host=evil.example.com',
        'Cookie',
        'test=1',
      ],
    };

    applyCanonicalAuthHeaders(authReq, authOrigin);
    expect(authReq.headers['host']).toBe('localhost:3000');
    expect(authReq.headers['x-forwarded-host']).toBe('localhost:3000');
    expect(authReq.headers['x-forwarded-proto']).toBe('http');
    expect(authReq.headers['forwarded']).toBeUndefined();
    expect(authReq.headers['cookie']).toBe('test=1');
    expect(authReq.rawHeaders).not.toContain('evil.example.com');
    expect(authReq.rawHeaders).not.toContain('127.0.0.1:3000');

    // Non-auth route still strips spoofed forwarding headers without changing Host
    const pageReq = {
      url: '/scans',
      headers: {
        host: '127.0.0.1:3000',
        'x-forwarded-host': 'evil.example.com',
        'x-forwarded-proto': 'https',
      } as Record<string, string>,
      rawHeaders: ['Host', '127.0.0.1:3000', 'X-Forwarded-Host', 'evil.example.com'],
    };
    applyCanonicalAuthHeaders(pageReq, authOrigin);
    expect(pageReq.headers['host']).toBe('127.0.0.1:3000');
    expect(pageReq.headers['x-forwarded-host']).toBeUndefined();
    expect(pageReq.headers['x-forwarded-proto']).toBeUndefined();
    expect(pageReq.rawHeaders).not.toContain('evil.example.com');
  });

  it('rewrites Next.js route handler Request URL strictly to AUTH_URL', () => {
    const incoming = new Request('http://127.0.0.1:3000/api/auth/callback/google?code=abc&state=xyz', {
      method: 'GET',
      headers: {
        host: '127.0.0.1:3000',
        'x-forwarded-host': 'evil.example.com',
        'x-forwarded-proto': 'https',
      },
    });

    const rewritten = buildCanonicalAuthRequest(incoming, 'http://localhost:3000');
    expect(rewritten.url).toBe('http://localhost:3000/api/auth/callback/google?code=abc&state=xyz');
    expect(rewritten.headers.get('host')).toBe('localhost:3000');
    expect(rewritten.headers.get('x-forwarded-host')).toBe('localhost:3000');
    expect(rewritten.headers.get('x-forwarded-proto')).toBe('http');
  });
});
