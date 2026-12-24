import crypto from 'node:crypto';

export const OWNER_TOKEN_HEADER = 'x-scan-owner-token';

export function generateOwnerToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function hashOwnerToken(token: string): string {
  return crypto.createHash('sha256').update(token.trim()).digest('hex');
}

export function verifyOwnerToken(
  providedToken: string | null | undefined,
  storedHash: string | null | undefined
): boolean {
  if (!providedToken || !storedHash) return false;
  const trimmed = providedToken.trim();
  if (trimmed.length < 32) return false;

  const computedHash = hashOwnerToken(trimmed);
  const a = Buffer.from(computedHash, 'hex');
  const b = Buffer.from(storedHash, 'hex');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

export function extractOwnerTokenFromRequest(request: Request): string | null {
  const raw = request.headers.get(OWNER_TOKEN_HEADER);
  if (!raw) return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}
