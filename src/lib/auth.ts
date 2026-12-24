import { MongoDBAdapter } from '@auth/mongodb-adapter';
import NextAuth, { type DefaultSession } from 'next-auth';
import Google from 'next-auth/providers/google';
import { getMongoClientPromise } from '@/lib/db/mongoClient';
import { getEffectiveUserPlan, type UserPlan } from '@/lib/plans';

declare module 'next-auth' {
  interface Session {
    user: {
      id: string;
      plan: UserPlan;
      planExpiresAt: string | null;
      planExpired: boolean;
    } & DefaultSession['user'];
  }

  interface User {
    plan?: UserPlan;
    planExpiresAt?: Date | string | null;
  }
}

export const isGoogleAuthConfigured = (): boolean =>
  Boolean(process.env.AUTH_GOOGLE_ID?.trim() && process.env.AUTH_GOOGLE_SECRET?.trim());

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: MongoDBAdapter(getMongoClientPromise()),
  session: {
    strategy: 'database',
  },
  // Auth.js requires trustHost=true internally, so host spoofing is blocked at
  // server.ts and /api/auth/[...nextauth]/route.ts by stripping client-supplied
  // forwarding headers and rewriting URLs strictly from AUTH_URL.
  trustHost: true,
  providers: [
    Google({
      clientId: process.env.AUTH_GOOGLE_ID ?? '',
      clientSecret: process.env.AUTH_GOOGLE_SECRET ?? '',
      authorization: {
        params: {
          // Force Google's account chooser on every sign-in so after logout
          // clicking "Sign in with Google" never silently re-authenticates
          // the previous Google SSO session.
          prompt: 'select_account',
        },
      },
      profile(profile) {
        return {
          id: profile.sub,
          name: profile.name,
          email: profile.email,
          image: profile.picture,
          plan: 'free' as UserPlan,
        };
      },
    }),
  ],
  callbacks: {
    async session({ session, user }) {
      const effective = getEffectiveUserPlan(user);
      const rawExpires: unknown = session.expires;
      const expires =
        rawExpires instanceof Date ? rawExpires.toISOString() : String(rawExpires);
      // Explicitly whitelist fields so raw database sessionToken/userId are
      // never leaked to the browser via GET /api/auth/session.
      return {
        expires,
        user: {
          id: user.id,
          name: user.name ?? null,
          email: user.email ?? null,
          image: user.image ?? null,
          plan: effective.plan,
          planExpiresAt: effective.planExpiresAt
            ? effective.planExpiresAt.toISOString()
            : null,
          planExpired: effective.expired,
        },
      };
    },
  },
  pages: {
    signIn: '/scans',
  },
});

export interface AuthenticatedUser {
  id: string;
  email: string | null;
  name: string | null;
  image: string | null;
  plan: UserPlan;
  planExpiresAt?: string | null;
  planExpired?: boolean;
}

/**
 * Resolves the current database-backed session user (or null for guests).
 * Expired paid plans automatically revert to `'free'`.
 */
export async function getSessionUser(): Promise<AuthenticatedUser | null> {
  try {
    const session = await auth();
    if (!session?.user?.id) return null;
    const effective = getEffectiveUserPlan(session.user);
    return {
      id: session.user.id,
      email: session.user.email ?? null,
      name: session.user.name ?? null,
      image: session.user.image ?? null,
      plan: effective.plan,
      planExpiresAt: effective.planExpiresAt ? effective.planExpiresAt.toISOString() : null,
      planExpired: effective.expired,
    };
  } catch {
    return null;
  }
}
