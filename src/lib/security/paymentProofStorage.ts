import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export const MAX_PROOF_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export type AllowedProofMime = 'image/jpeg' | 'image/png' | 'image/webp';

const MIME_TO_EXT: Record<AllowedProofMime, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

export function getPaymentUploadDir(): string {
  const configured = process.env.PAYMENT_UPLOAD_DIR?.trim();
  if (configured) return path.resolve(configured);
  // Stored outside `public/` so screenshots are never publicly reachable by static URL.
  return path.resolve(process.cwd(), '.data', 'payment-proofs');
}

/**
 * Validates image format strictly by binary magic bytes (never trusts Content-Type or filename alone).
 */
export function detectImageMime(buffer: Buffer): AllowedProofMime | null {
  if (buffer.length < 12) return null;
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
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
  // WebP: "RIFF" .... "WEBP"
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

export function validateSafeFilename(filename: string): boolean {
  return /^[a-f0-9-]{36}\.(jpg|png|webp)$/.test(filename);
}

export async function savePaymentScreenshot(buffer: Buffer): Promise<{
  filename: string;
  mimeType: AllowedProofMime;
  sizeBytes: number;
}> {
  if (buffer.length === 0) {
    throw new Error('Screenshot file is empty.');
  }
  if (buffer.length > MAX_PROOF_SIZE_BYTES) {
    throw new Error('Screenshot exceeds maximum allowed size of 5 MB.');
  }
  const mimeType = detectImageMime(buffer);
  if (!mimeType) {
    throw new Error('Only JPG, PNG, and WebP payment screenshots are allowed.');
  }

  const uploadDir = getPaymentUploadDir();
  await fs.mkdir(uploadDir, { recursive: true, mode: 0o700 });

  const filename = `${crypto.randomUUID()}${MIME_TO_EXT[mimeType]}`;
  const targetPath = path.join(uploadDir, filename);
  await fs.writeFile(targetPath, buffer, { mode: 0o600 });

  return {
    filename,
    mimeType,
    sizeBytes: buffer.length,
  };
}

export async function readPaymentScreenshot(filename: string): Promise<Buffer | null> {
  if (!validateSafeFilename(filename)) return null;
  const uploadDir = getPaymentUploadDir();
  const targetPath = path.resolve(uploadDir, filename);
  if (!targetPath.startsWith(`${uploadDir}${path.sep}`)) return null;
  try {
    return await fs.readFile(targetPath);
  } catch {
    return null;
  }
}

export async function deletePaymentScreenshot(filename: string): Promise<void> {
  if (!validateSafeFilename(filename)) return;
  const uploadDir = getPaymentUploadDir();
  const targetPath = path.resolve(uploadDir, filename);
  if (!targetPath.startsWith(`${uploadDir}${path.sep}`)) return;
  try {
    await fs.unlink(targetPath);
  } catch {
    // Ignore missing files during cleanup
  }
}
