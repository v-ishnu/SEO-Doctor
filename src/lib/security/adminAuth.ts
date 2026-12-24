import { NextResponse } from 'next/server';
import { getSessionUser, type AuthenticatedUser } from '@/lib/auth';
import { connectToDatabase } from '@/lib/db/mongoose';
import { UserModel } from '@/lib/models/User';

function getConfiguredAdminEmails(): Set<string> {
  const raw = process.env.ADMIN_EMAILS ?? '';
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
}

/**
 * Checks whether a signed-in user is authorized as an administrator via either:
 * 1. `users.role === 'admin'` in MongoDB, or
 * 2. their normalized email appearing in server-side `ADMIN_EMAILS`.
 *
 * Customers can never set `role` or `ADMIN_EMAILS` through any API or UI.
 */
export async function isAdminUser(
  user: Pick<AuthenticatedUser, 'id' | 'email'> | null
): Promise<boolean> {
  if (!user) return false;
  const email = user.email?.trim().toLowerCase();
  if (email && getConfiguredAdminEmails().has(email)) {
    return true;
  }
  try {
    await connectToDatabase();
    const doc = await UserModel.findById(user.id).select({ role: 1 }).lean();
    return doc?.role === 'admin';
  } catch {
    return false;
  }
}

export type AdminAuthResult =
  | { ok: true; user: AuthenticatedUser }
  | { ok: false; response: NextResponse };

/**
 * Server-side authorization guard for all `/api/admin/**` routes.
 */
export async function requireAdminUser(): Promise<AdminAuthResult> {
  const user = await getSessionUser();
  if (!user) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Authentication required.' }, { status: 401 }),
    };
  }
  const admin = await isAdminUser(user);
  if (!admin) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Forbidden.' }, { status: 403 }),
    };
  }
  return { ok: true, user };
}
