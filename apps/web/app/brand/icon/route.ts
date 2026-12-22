import { savedBrand } from '@/server/brand';

export const dynamic = 'force-dynamic';

/**
 * The uploaded favicon (D-137), from the database like the logo. Without one it redirects to the
 * built-in icon, so `/brand/icon` always answers. Hashed URLs (`?v=`) are cached for good.
 */
export async function GET(req: Request) {
  const icon = (await savedBrand().catch(() => null))?.favicon;
  if (!icon) {
    return Response.redirect(new URL('/icons/favicon.png', req.url), 302);
  }
  const v = new URL(req.url).searchParams.get('v');
  return new Response(Buffer.from(icon.data, 'base64'), {
    headers: {
      'Content-Type': icon.type,
      'Cache-Control':
        v === icon.version ? 'public, max-age=31536000, immutable' : 'public, max-age=300',
      'Content-Security-Policy': "default-src 'none'",
    },
  });
}
