import type { MetadataRoute } from 'next';
import { absoluteUrl, siteSeo } from '@/server/seo';

export const dynamic = 'force-dynamic';

/** robots.txt (D-137): private areas are never crawled; indexing can be switched off in admin. */
export default async function robots(): Promise<MetadataRoute.Robots> {
  const seo = await siteSeo();
  if (!seo.allowIndexing) return { rules: { userAgent: '*', disallow: '/' } };
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: [
        '/admin',
        '/store',
        '/agent',
        '/partner',
        '/api/',
        '/cart',
        '/checkout',
        '/account',
        '/orders',
        '/login',
        '/signup',
        '/staff',
        '/auth',
        '/r/',
        '/brand/',
      ],
    },
    sitemap: absoluteUrl('/sitemap.xml'),
  };
}
