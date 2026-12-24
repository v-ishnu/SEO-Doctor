import { describe, expect, it, vi } from 'vitest';

const { captureGoogleOptions } = vi.hoisted(() => ({
  captureGoogleOptions: { current: null as Record<string, unknown> | null },
}));

vi.mock('next-auth', () => ({
  default: (config: {
    providers: Array<{ id?: string; options?: Record<string, unknown> }>;
    callbacks: {
      session: (args: {
        session: { expires: Date | string; sessionToken?: string; id?: string; userId?: string };
        user: {
          id: string;
          name?: string | null;
          email?: string | null;
          image?: string | null;
          plan?: string;
        };
      }) => Promise<Record<string, unknown>>;
    };
  }) => {
    const google = config.providers.find((p) => p.id === 'google');
    captureGoogleOptions.current = {
      googleProvider: google ?? null,
      sessionCallback: config.callbacks.session,
    };
    return {
      handlers: { GET: vi.fn(), POST: vi.fn() },
      auth: vi.fn(),
      signIn: vi.fn(),
      signOut: vi.fn(),
    };
  },
}));

vi.mock('@auth/mongodb-adapter', () => ({
  MongoDBAdapter: () => ({}),
}));

vi.mock('@/lib/db/mongoClient', () => ({
  getMongoClientPromise: () => Promise.resolve({}),
}));

describe('Auth.js Google sign-in prompt and session payload hygiene', () => {
  it('forces prompt=select_account on Google OAuth to prevent silent re-login after logout', async () => {
    await import('@/lib/auth');
    const captured = captureGoogleOptions.current;
    const provider = captured?.googleProvider as
      | { options?: { authorization?: { params?: Record<string, string> } } }
      | null;

    expect(provider?.options?.authorization?.params?.prompt).toBe('select_account');
  });

  it('does not leak database sessionToken, id, or userId in the session callback payload', async () => {
    await import('@/lib/auth');
    const captured = captureGoogleOptions.current;
    const sessionCallback = captured?.sessionCallback as (args: {
      session: { expires: Date; sessionToken: string; id: string; userId: string };
      user: {
        id: string;
        name: string;
        email: string;
        image: string;
        plan: 'free';
      };
    }) => Promise<Record<string, unknown>>;

    const expires = new Date('2027-01-01T00:00:00.000Z');
    const result = await sessionCallback({
      session: {
        expires,
        sessionToken: 'super-secret-db-session-token',
        id: 'mongo-session-id',
        userId: 'mongo-user-id',
      },
      user: {
        id: 'u-123',
        name: 'Test User',
        email: 'test@example.com',
        image: 'https://example.com/avatar.png',
        plan: 'free',
      },
    });

    expect(result).not.toHaveProperty('sessionToken');
    expect(result).not.toHaveProperty('id');
    expect(result).not.toHaveProperty('userId');
    expect(result).toEqual({
      expires: expires.toISOString(),
      user: {
        id: 'u-123',
        name: 'Test User',
        email: 'test@example.com',
        image: 'https://example.com/avatar.png',
        plan: 'free',
        planExpiresAt: null,
        planExpired: false,
      },
    });
  });
});
