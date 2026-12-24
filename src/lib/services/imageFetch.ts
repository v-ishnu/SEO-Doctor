import { safeFetch, SafeFetchError, type SafeFetchOptions, type SafeFetchResult } from '@/lib/security/safeFetch';

export type AllowedImageMimeType = 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';

const ALLOWED_MIME_TYPES = new Set<AllowedImageMimeType>([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

export interface FetchedImageInlineData {
  url: string;
  mimeType: AllowedImageMimeType;
  base64Data: string;
  byteLength: number;
}

export class ImageFetchError extends Error {
  public readonly code: 'UNSUPPORTED_TYPE' | 'INVALID_IMAGE_BYTES' | 'TOO_LARGE' | 'HTTP_ERROR' | 'FETCH_FAILED';

  constructor(
    code: 'UNSUPPORTED_TYPE' | 'INVALID_IMAGE_BYTES' | 'TOO_LARGE' | 'HTTP_ERROR' | 'FETCH_FAILED',
    message: string
  ) {
    super(message);
    this.name = 'ImageFetchError';
    this.code = code;
  }
}

export function detectImageMimeFromBytes(buffer: Buffer): AllowedImageMimeType | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    buffer.length >= 6 &&
    buffer.subarray(0, 6).toString('ascii').match(/^GIF8[79]a$/)
  ) {
    return 'image/gif';
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

/**
 * Fetches an image strictly through `safeFetch` (SSRF-safe, IP-pinned), verifies
 * allowed raster MIME types (JPEG, PNG, WebP, GIF) by BOTH header and magic
 * bytes, and enforces a strict byte cap.
 */
export async function fetchSafeImageForLlm(
  imageUrl: string,
  options: {
    maxBytes?: number;
    timeoutMs?: number;
    userAgent?: string;
    fetchFn?: (url: string, opts?: SafeFetchOptions) => Promise<SafeFetchResult>;
  } = {}
): Promise<FetchedImageInlineData> {
  const maxBytes = options.maxBytes ?? 2 * 1024 * 1024;
  const fetchFn = options.fetchFn ?? safeFetch;

  let res: SafeFetchResult;
  try {
    res = await fetchFn(imageUrl, {
      method: 'GET',
      maxBytes,
      timeoutMs: options.timeoutMs ?? 8000,
      userAgent: options.userAgent,
      headers: {
        Accept: 'image/jpeg,image/png,image/webp,image/gif',
      },
    });
  } catch (error) {
    if (error instanceof SafeFetchError && error.code === 'RESPONSE_TOO_LARGE') {
      throw new ImageFetchError('TOO_LARGE', `Image exceeded maximum allowed size (${maxBytes} bytes).`);
    }
    throw new ImageFetchError(
      'FETCH_FAILED',
      error instanceof Error ? `Could not fetch image: ${error.message}` : 'Could not fetch image.'
    );
  }

  if (res.status < 200 || res.status >= 300) {
    throw new ImageFetchError('HTTP_ERROR', `Image returned HTTP ${res.status}.`);
  }

  if (res.body.length === 0) {
    throw new ImageFetchError('INVALID_IMAGE_BYTES', 'Image response body was empty.');
  }

  if (res.body.length > maxBytes) {
    throw new ImageFetchError('TOO_LARGE', `Image exceeded maximum allowed size (${maxBytes} bytes).`);
  }

  const headerMime = (res.headers['content-type'] ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  const detectedMime = detectImageMimeFromBytes(res.body);

  if (!detectedMime) {
    throw new ImageFetchError(
      'UNSUPPORTED_TYPE',
      `Image format is unsupported or invalid (content-type: "${headerMime || 'unknown'}"). Only JPEG, PNG, WebP, and GIF images are supported.`
    );
  }

  if (headerMime && ALLOWED_MIME_TYPES.has(headerMime as AllowedImageMimeType) && headerMime !== detectedMime) {
    throw new ImageFetchError(
      'INVALID_IMAGE_BYTES',
      `Image content-type (${headerMime}) does not match file signature (${detectedMime}).`
    );
  }

  if (headerMime && !ALLOWED_MIME_TYPES.has(headerMime as AllowedImageMimeType) && headerMime !== 'application/octet-stream') {
    throw new ImageFetchError(
      'UNSUPPORTED_TYPE',
      `Image content-type "${headerMime}" is not allowed. Only JPEG, PNG, WebP, and GIF are supported.`
    );
  }

  return {
    url: res.url,
    mimeType: detectedMime,
    base64Data: res.body.toString('base64'),
    byteLength: res.body.length,
  };
}
