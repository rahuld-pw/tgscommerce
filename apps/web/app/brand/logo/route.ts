import { savedBrand } from '@/server/brand';

export const dynamic = 'force-dynamic';

/**
 * The uploaded shop logo (D-122). It lives in the database, so it works on every host without
 * object storage. URLs carry the content hash (`?v=`), so a matching request is cached for good.
 */
export async function GET(req: Request) {
  const logo = (await savedBrand()).logo;
  if (!logo) return new Response(null, { status: 404 });
  const v = new URL(req.url).searchParams.get('v');
  return new Response(Buffer.from(logo.data, 'base64'), {
    headers: {
      'Content-Type': logo.type,
      'Cache-Control':
        v === logo.version ? 'public, max-age=31536000, immutable' : 'public, max-age=60',
      'Content-Security-Policy': "default-src 'none'",
    },
  });
}
