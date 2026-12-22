import type { MetadataRoute } from 'next';
import { t } from '@/lib/i18n';
import { faviconUrl, savedBrand, siteBrand } from '@/server/brand';

/** Web app manifest: makes the store installable as a PWA (D-107). */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const [{ name }, saved] = await Promise.all([siteBrand(), savedBrand().catch(() => null)]);
  // An uploaded PNG favicon (D-137) is offered first; the built-in sizes stay for installs.
  const uploaded =
    saved?.favicon?.type === 'image/png'
      ? [
          {
            src: faviconUrl(saved.favicon.version),
            sizes: 'any',
            type: 'image/png',
            purpose: 'any' as const,
          },
        ]
      : [];
  return {
    id: '/',
    name,
    short_name: t.pwa.shortName,
    description: t.pwa.description,
    start_url: '/?source=pwa',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#fbfaf8',
    theme_color: '#ea7a12',
    categories: ['shopping', 'education'],
    icons: [
      ...uploaded,
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      {
        name: t.catalog.schools,
        url: '/schools',
        icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }],
      },
      {
        name: t.nav.orders,
        url: '/account/orders',
        icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }],
      },
      { name: t.nav.cart, url: '/cart', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
    ],
  };
}
