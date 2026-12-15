import { ALLOWED_IMAGE_TYPES, sniffImageType } from '@gk/storage';
import { apiError } from '@/server/api';
import { storage } from '@/server/services';

export const dynamic = 'force-dynamic';

/**
 * Serves images for the local storage adapter (dev / single VPS). With Supabase Storage,
 * image URLs point at the bucket directly and this route returns 404.
 */
export async function GET(_req: Request, ctx: RouteContext<'/api/v1/media/[...key]'>) {
  const { key } = await ctx.params;
  const s = storage() as ReturnType<typeof storage> & {
    read?: (k: string) => Promise<Uint8Array | null>;
  };
  if (!s.read) return apiError(404, 'not_found');
  let bytes: Uint8Array | null;
  try {
    bytes = await s.read(key.join('/'));
  } catch {
    return apiError(400, 'invalid_key');
  }
  const type = bytes && sniffImageType(bytes);
  if (!bytes || !type || !ALLOWED_IMAGE_TYPES[type]) return apiError(404, 'not_found');
  return new Response(new Blob([bytes as BlobPart], { type }), {
    headers: {
      'Content-Type': type,
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Content-Security-Policy': "default-src 'none'",
    },
  });
}
