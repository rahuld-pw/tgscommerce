import type { MetadataRoute } from 'next';
import { t } from '@/lib/i18n';

/** Web app manifest: makes the store installable as a PWA (D-107). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: t.app.name,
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
