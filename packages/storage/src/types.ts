export interface StorageProvider {
  readonly name: 'local' | 'supabase';
  put(key: string, body: Uint8Array, contentType: string): Promise<void>;
  delete(key: string): Promise<void>;
  /** URL a browser/app can load the object from. */
  publicUrl(key: string): string;
  /**
   * Private objects (delivery proof and open-box photos): never publicly addressable; the web
   * app serves them through an authorised route after checking who is asking.
   */
  putPrivate(key: string, body: Uint8Array, contentType: string): Promise<void>;
  readPrivate(key: string): Promise<Uint8Array | null>;
}

const KEY_RE = /^[a-z0-9][a-z0-9/_.-]{0,250}$/;

/** Object keys are lowercase paths without `..` or leading slashes (prevents traversal). */
export function assertValidKey(key: string): void {
  if (!KEY_RE.test(key) || key.includes('..') || key.includes('//'))
    throw new Error(`invalid storage key: ${key}`);
}

export const ALLOWED_IMAGE_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
};
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** Check magic bytes so a renamed file can't masquerade as an image. */
export function sniffImageType(bytes: Uint8Array): string | null {
  const b = bytes;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  if (ascii(4, 12) === 'ftypavif') return 'image/avif';
  return null;
}
