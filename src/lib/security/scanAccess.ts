import crypto from 'node:crypto';
import type { AuthenticatedUser } from '@/lib/auth';
import { SHARE_TOKEN_HEADER } from '@/lib/client/shareToken';
import type { ScanDocument } from '@/lib/models/Scan';
import { extractOwnerTokenFromRequest, verifyOwnerToken } from '@/lib/security/ownerToken';

export function generateShareToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function hashShareToken(token: string): string {
  return crypto.createHash('sha256').update(token.trim()).digest('hex');
}

export function verifyShareToken(
  providedToken: string | null | undefined,
  storedHash: string | null | undefined
): boolean {
  if (!providedToken || !storedHash) return false;
  const trimmed = providedToken.trim();
  if (trimmed.length < 32) return false;

  const computedHash = hashShareToken(trimmed);
  const a = Buffer.from(computedHash, 'hex');
  const b = Buffer.from(storedHash, 'hex');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

export function extractShareTokenFromRequest(request: Request): string | null {
  const fromHeader = request.headers.get(SHARE_TOKEN_HEADER)?.trim();
  if (fromHeader) return fromHeader;
  try {
    const fromQuery = new URL(request.url).searchParams.get('share')?.trim();
    return fromQuery && fromQuery.length > 0 ? fromQuery : null;
  } catch {
    return null;
  }
}

/**
 * Strips share tokens from URLs before writing anything to logs.
 */
export function redactShareTokenFromUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl, 'http://localhost');
    if (parsed.searchParams.has('share')) {
      parsed.searchParams.set('share', '[REDACTED]');
    }
    return rawUrl.startsWith('http')
      ? parsed.toString()
      : `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return rawUrl.replace(/([?&]share=)[^&#]*/gi, '$1[REDACTED]');
  }
}

type AccessScanShape = Pick<
  ScanDocument,
  'userId' | 'ownerTokenHash' | 'shareEnabled' | 'shareTokenHash'
>;

export function isScanOwnerBySession(
  scan: Pick<ScanDocument, 'userId'>,
  user: AuthenticatedUser | null
): boolean {
  if (!scan.userId || !user) return false;
  return scan.userId.toString() === user.id;
}

export function canViewScan(params: {
  scan: AccessScanShape;
  user: AuthenticatedUser | null;
  request: Request;
}): { allowed: boolean; isOwner: boolean; viaShareLink: boolean } {
  const { scan, user, request } = params;

  // Legacy/guest scans without a userId remain viewable so old links continue working.
  if (!scan.userId) {
    const viaToken = verifyOwnerToken(extractOwnerTokenFromRequest(request), scan.ownerTokenHash);
    return { allowed: true, isOwner: viaToken, viaShareLink: !viaToken };
  }

  if (isScanOwnerBySession(scan, user)) {
    return { allowed: true, isOwner: true, viaShareLink: false };
  }

  if (scan.shareEnabled === true && scan.shareTokenHash) {
    const provided = extractShareTokenFromRequest(request);
    if (verifyShareToken(provided, scan.shareTokenHash)) {
      return { allowed: true, isOwner: false, viaShareLink: true };
    }
  }

  return { allowed: false, isOwner: false, viaShareLink: false };
}

/**
 * Authorization for owner actions (cancel, rescan, share/revoke).
 * - User-owned scans: ONLY the signed-in owner (no owner token accepted).
 * - Legacy/guest scans (userId === null): valid X-Scan-Owner-Token.
 */
export function checkOwnerManageAccess(params: {
  scan: AccessScanShape;
  user: AuthenticatedUser | null;
  request: Request;
}): { allowed: boolean; status: 200 | 401 | 403; error: string | null } {
  const { scan, user, request } = params;

  if (scan.userId) {
    if (!user) {
      return {
        allowed: false,
        status: 401,
        error: 'Please sign in as the scan owner to perform this action.',
      };
    }
    if (!isScanOwnerBySession(scan, user)) {
      return {
        allowed: false,
        status: 403,
        error: 'Only the scan owner can perform this action. Shared report links are view-only.',
      };
    }
    return { allowed: true, status: 200, error: null };
  }

  // Legacy/guest scan: allow owner token holder
  if (!verifyOwnerToken(extractOwnerTokenFromRequest(request), scan.ownerTokenHash)) {
    return {
      allowed: false,
      status: 403,
      error: 'Owner token is missing or invalid. Shared report links are view-only.',
    };
  }
  return { allowed: true, status: 200, error: null };
}

/**
 * Authorization for AI suggestions and on-demand vitals (Requirement #1):
 * - Guests CANNOT use AI suggestions or vitals, including on legacy scans.
 * - Signed-in users must own the scan (or hold the owner token on a legacy scan).
 */
export function checkSignedInPremiumAccess(params: {
  scan: AccessScanShape;
  user: AuthenticatedUser | null;
  request: Request;
}): { allowed: boolean; status: 200 | 401 | 403; error: string | null } {
  const { scan, user, request } = params;

  if (!user) {
    return {
      allowed: false,
      status: 401,
      error: 'Please sign in with Google to use AI fix suggestions and Core Web Vitals.',
    };
  }

  if (scan.userId) {
    if (!isScanOwnerBySession(scan, user)) {
      return {
        allowed: false,
        status: 403,
        error: 'Only the scan owner can request AI suggestions or vitals.',
      };
    }
    return { allowed: true, status: 200, error: null };
  }

  // Legacy scan: signed-in user must also present the original owner token.
  if (!verifyOwnerToken(extractOwnerTokenFromRequest(request), scan.ownerTokenHash)) {
    return {
      allowed: false,
      status: 403,
      error: 'Owner token is required to use AI suggestions or vitals on a legacy scan.',
    };
  }
  return { allowed: true, status: 200, error: null };
}

/**
 * Rate-limit & daily AI quota key: userId for signed-in users, HMAC IP key for guests.
 */
export function buildQuotaClientKey(
  user: AuthenticatedUser | null,
  hashedIpKey: string
): string {
  return user ? `user:${user.id}` : hashedIpKey;
}
