import { Auth } from '@auth/core';
import type { Adapter, AdapterSession, AdapterUser } from '@auth/core/adapters';
import { NextRequest } from 'next/server';
import { describe, expect, it, vi } from 'vitest';
import { buildCanonicalAuthRequest } from '@/lib/security/authOrigin';
import { isSameOriginRequest } from '@/lib/security/originCheck';

const mockHandlers = {
  GET: vi.fn(async () => new Response('ok', { status: 200 })),
  POST: vi.fn(async () => new Response('ok', { status: 200 })),
};

vi.mock('@/lib/auth', () => ({
  handlers: mockHandlers,
}));

function createInMemoryAdapter() {
  const sessions = new Map<string, AdapterSession>();
  const users = new Map<string, AdapterUser>();

  const adapter: Adapter = {
    async createUser(user) {
      const created: AdapterUser = { ...user, id: user.id ?? 'u-1', emailVerified: null };
      users.set(created.id, created);
      return created;
    },
    async getUser(id) {
      return users.get(id) ?? null;
    },
    async getUserByEmail(email) {
      return [...users.values()].find((u) => u.email === email) ?? null;
    },
    async getUserByAccount() {
      return null;
    },
    async updateUser(user) {
      const existing = users.get(user.id);
      if (!existing) throw new Error('User not found');
      const updated: AdapterUser = { ...existing, ...user };
      users.set(user.id, updated);
      return updated;
    },
    async linkAccount() {
      return undefined;
    },
    async createSession(session) {
      sessions.set(session.sessionToken, session);
      return session;
    },
    async getSessionAndUser(sessionToken) {
      const session = sessions.get(sessionToken);
      if (!session) return null;
      const user = users.get(session.userId);
      if (!user) return null;
      return { session, user };
    },
    async updateSession(session) {
      const existing = sessions.get(session.sessionToken);
      if (!existing) return null;
      const updated = { ...existing, ...session };
      sessions.set(session.sessionToken, updated);
      return updated;
    },
    async deleteSession(sessionToken) {
      const existing = sessions.get(sessionToken) ?? null;
      sessions.delete(sessionToken);
      return existing;
    },
  };

  return { adapter, sessions, users };
}

describe('sign-out CSRF, AUTH_URL rewriting, Origin check, and session cleanup', () => {
  it('preserves POST body, cookies, content-type, and origin during AUTH_URL rewriting', async () => {
    const body = new URLSearchParams({
      csrfToken: 'csrf-token-value',
      callbackUrl: '/',
    }).toString();

    const incoming = new NextRequest('http://127.0.0.1:3000/api/auth/signout', {
      method: 'POST',
      headers: {
        host: '127.0.0.1:3000',
        origin: 'http://localhost:3000',
        'x-forwarded-host': 'evil.example.com',
        'x-forwarded-proto': 'https',
        'content-type': 'application/x-www-form-urlencoded',
        cookie: 'authjs.csrf-token=csrf-cookie; authjs.session-token=sess-cookie',
      },
      body,
    });

    const rewritten = buildCanonicalAuthRequest(incoming, 'http://localhost:3000');
    const finalReq = new NextRequest(rewritten.url, rewritten);

    expect(finalReq.url).toBe('http://localhost:3000/api/auth/signout');
    expect(finalReq.headers.get('host')).toBe('localhost:3000');
    expect(finalReq.headers.get('x-forwarded-host')).toBe('localhost:3000');
    expect(finalReq.headers.get('x-forwarded-proto')).toBe('http');
    expect(finalReq.headers.get('origin')).toBe('http://localhost:3000');
    expect(finalReq.headers.get('cookie')).toBe(
      'authjs.csrf-token=csrf-cookie; authjs.session-token=sess-cookie'
    );
    expect(finalReq.headers.get('content-type')).toBe('application/x-www-form-urlencoded');
    expect(await finalReq.text()).toBe(body);
  });

  it('rejects cross-origin and missing-Origin POST /api/auth/signout in the route handler', async () => {
    const prevAuthUrl = process.env.AUTH_URL;
    process.env.AUTH_URL = 'http://localhost:3000';
    mockHandlers.POST.mockClear();

    try {
      const { POST } = await import('@/app/api/auth/[...nextauth]/route');

      const crossOriginReq = new NextRequest('http://127.0.0.1:3000/api/auth/signout', {
        method: 'POST',
        headers: {
          host: '127.0.0.1:3000',
          origin: 'https://evil.example.com',
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: 'csrfToken=x&callbackUrl=/',
      });
      const crossRes = await POST(crossOriginReq);
      expect(crossRes.status).toBe(403);
      expect(mockHandlers.POST).not.toHaveBeenCalled();

      const missingOriginReq = new NextRequest('http://127.0.0.1:3000/api/auth/signout', {
        method: 'POST',
        headers: {
          host: '127.0.0.1:3000',
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: 'csrfToken=x&callbackUrl=/',
      });
      const missingRes = await POST(missingOriginReq);
      expect(missingRes.status).toBe(403);
      expect(mockHandlers.POST).not.toHaveBeenCalled();

      // Same-origin matching AUTH_URL is allowed even when TCP Host is 127.0.0.1:3000.
      const allowedCheck = isSameOriginRequest(
        new NextRequest('http://127.0.0.1:3000/api/auth/signout', {
          method: 'POST',
          headers: {
            host: '127.0.0.1:3000',
            origin: 'http://localhost:3000',
          },
        }),
        { authUrl: 'http://localhost:3000' }
      );
      expect(allowedCheck.allowed).toBe(true);

      const okReq = new NextRequest('http://127.0.0.1:3000/api/auth/signout', {
        method: 'POST',
        headers: {
          host: '127.0.0.1:3000',
          origin: 'http://localhost:3000',
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: 'csrfToken=x&callbackUrl=/',
      });
      const okRes = await POST(okReq);
      expect(okRes.status).toBe(200);
      expect(mockHandlers.POST).toHaveBeenCalledTimes(1);
    } finally {
      if (prevAuthUrl === undefined) {
        delete process.env.AUTH_URL;
      } else {
        process.env.AUTH_URL = prevAuthUrl;
      }
    }
  });

  it('requires valid CSRF token, deletes the DB session, clears the cookie, and rejects the old session', async () => {
    const { adapter, sessions, users } = createInMemoryAdapter();
    const user: AdapterUser = { id: 'u-signout', email: 'u@example.test', emailVerified: null };
    users.set(user.id, user);
    const sessionToken = 'session-token-for-test';
    sessions.set(sessionToken, {
      sessionToken,
      userId: user.id,
      expires: new Date(Date.now() + 86_400_000),
    });

    const authConfig = {
      adapter,
      session: { strategy: 'database' as const },
      secret: 'test-auth-secret-value-at-least-32-chars',
      trustHost: true,
      basePath: '/api/auth',
      providers: [],
    };

    // 1. Obtain CSRF token & cookie
    const csrfRes = await Auth(
      buildCanonicalAuthRequest(
        new Request('http://127.0.0.1:3000/api/auth/csrf', { method: 'GET' }),
        'http://localhost:3000'
      ),
      authConfig
    );
    expect(csrfRes.status).toBe(200);
    const { csrfToken } = (await csrfRes.json()) as { csrfToken: string };
    const csrfCookiePair = csrfRes.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ');
    const cookieHeader = `${csrfCookiePair}; authjs.session-token=${sessionToken}`;

    // 2. Reject sign-out without CSRF token (session must remain intact)
    const missingCsrfRes = await Auth(
      buildCanonicalAuthRequest(
        new Request('http://127.0.0.1:3000/api/auth/signout', {
          method: 'POST',
          headers: {
            origin: 'http://localhost:3000',
            'content-type': 'application/x-www-form-urlencoded',
            cookie: cookieHeader,
          },
          body: new URLSearchParams({ callbackUrl: '/' }).toString(),
        }),
        'http://localhost:3000'
      ),
      authConfig
    );
    expect([302, 400]).toContain(missingCsrfRes.status);
    if (missingCsrfRes.status === 302) {
      expect(missingCsrfRes.headers.get('location') ?? '').toContain('MissingCSRF');
    }
    expect(
      missingCsrfRes.headers
        .getSetCookie()
        .some((c) => c.startsWith('authjs.session-token=;') && /Max-Age=0/i.test(c))
    ).toBe(false);
    expect(sessions.has(sessionToken)).toBe(true);

    // 3. Sign out with valid CSRF token and X-Auth-Return-Redirect: 1
    const signOutRes = await Auth(
      buildCanonicalAuthRequest(
        new Request('http://127.0.0.1:3000/api/auth/signout', {
          method: 'POST',
          headers: {
            origin: 'http://localhost:3000',
            'content-type': 'application/x-www-form-urlencoded',
            'x-auth-return-redirect': '1',
            cookie: cookieHeader,
          },
          body: new URLSearchParams({ csrfToken, callbackUrl: '/' }).toString(),
        }),
        'http://localhost:3000'
      ),
      authConfig
    );
    expect(signOutRes.status).toBe(200);
    expect((await signOutRes.json()) as { url: string }).toEqual({
      url: 'http://localhost:3000/',
    });
    const setCookies = signOutRes.headers.getSetCookie();
    expect(
      setCookies.some(
        (c) => c.startsWith('authjs.session-token=;') && /Max-Age=0/i.test(c)
      )
    ).toBe(true);
    expect(sessions.has(sessionToken)).toBe(false);

    // 4. Old session cookie must no longer authenticate
    const afterRes = await Auth(
      buildCanonicalAuthRequest(
        new Request('http://127.0.0.1:3000/api/auth/session', {
          method: 'GET',
          headers: { cookie: `authjs.session-token=${sessionToken}` },
        }),
        'http://localhost:3000'
      ),
      authConfig
    );
    expect(afterRes.status).toBe(200);
    expect(await afterRes.json()).toBeNull();
  });
});
