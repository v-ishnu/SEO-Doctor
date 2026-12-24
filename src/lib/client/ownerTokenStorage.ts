export const OWNER_TOKEN_HEADER = 'x-scan-owner-token';

const STORAGE_PREFIX = 'seo-doctor:owner-token:';

export function saveOwnerToken(scanId: string, token: string): void {
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${scanId}`, token);
  } catch {
    // Ignore storage errors (private browsing/quota).
  }
}

export function getOwnerToken(scanId: string): string | null {
  try {
    return window.localStorage.getItem(`${STORAGE_PREFIX}${scanId}`);
  } catch {
    return null;
  }
}
