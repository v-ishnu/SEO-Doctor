import { describe, expect, it } from 'vitest';
import { detectImageMimeFromBytes, fetchSafeImageForLlm } from '@/lib/services/imageFetch';
import { SafeFetchError, type SafeFetchResult } from '@/lib/security/safeFetch';

const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const JPEG_HEADER = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

function makeRes(body: Buffer, contentType: string, status = 200): SafeFetchResult {
  return {
    url: 'https://example.com/img.png',
    status,
    headers: { 'content-type': contentType },
    body,
    text: body.toString('utf8'),
    redirectChain: [],
    responseTimeMs: 5,
    pinnedIp: '93.184.216.34',
  };
}

describe('fetchSafeImageForLlm', () => {
  it('accepts valid raster images matching magic bytes and header', async () => {
    expect(detectImageMimeFromBytes(PNG_HEADER)).toBe('image/png');
    expect(detectImageMimeFromBytes(JPEG_HEADER)).toBe('image/jpeg');

    const img = await fetchSafeImageForLlm('https://example.com/img.png', {
      fetchFn: async () => makeRes(PNG_HEADER, 'image/png'),
    });
    expect(img.mimeType).toBe('image/png');
    expect(img.base64Data).toBe(PNG_HEADER.toString('base64'));
  });

  it('rejects SVG, spoofed content-type, oversized images, and 4xx responses', async () => {
    await expect(
      fetchSafeImageForLlm('https://example.com/bad.svg', {
        fetchFn: async () => makeRes(Buffer.from('<svg></svg>'), 'image/svg+xml'),
      })
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_TYPE' });

    await expect(
      fetchSafeImageForLlm('https://example.com/spoof.png', {
        fetchFn: async () => makeRes(Buffer.from('<html>not image</html>'), 'image/png'),
      })
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_TYPE' });

    await expect(
      fetchSafeImageForLlm('https://example.com/huge.png', {
        fetchFn: async () => {
          throw new SafeFetchError('RESPONSE_TOO_LARGE', 'Too big');
        },
      })
    ).rejects.toMatchObject({ code: 'TOO_LARGE' });

    await expect(
      fetchSafeImageForLlm('https://example.com/missing.png', {
        fetchFn: async () => makeRes(Buffer.alloc(0), 'text/plain', 404),
      })
    ).rejects.toMatchObject({ code: 'HTTP_ERROR' });
  });
});
