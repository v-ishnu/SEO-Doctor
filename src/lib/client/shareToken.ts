export const SHARE_TOKEN_HEADER = 'x-scan-share-token';

export function getShareTokenFromWindow(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('share')?.trim();
    return token && token.length > 0 ? token : null;
  } catch {
    return null;
  }
}
