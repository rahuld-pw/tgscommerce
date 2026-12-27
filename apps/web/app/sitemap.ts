import type { MetadataRoute } from 'next';
import { publicStores, sitemapEntries } from '@gk/core';
import { db } from '@/server/db';
import { absoluteUrl, siteSeo } from '@/server/seo';

export const dynamic = 'force-dynamic';

const PRIORITY = { category: 0.8, school: 0.8, booklist: 0.7, kit: 0.7, product: 0.6 } as const;

/** sitemap.xml (D-137): shop pages plus every active product, category, school and booklist. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const seo = await siteSeo();
  if (!seo.allowIndexing) return [];
  const [rows, stores] = await Promise.all([sitemapEntries(db()), publicStores(db())]);
  const fixed: MetadataRoute.Sitemap = [
    { url: absoluteUrl('/'), changeFrequency: 'daily', priority: 1 },
    { url: absoluteUrl('/schools'), changeFrequency: 'weekly', priority: 0.9 },
    { url: absoluteUrl('/booklists'), changeFrequency: 'weekly', priority: 0.9 },
    { url: absoluteUrl('/kit-finder'), changeFrequency: 'weekly', priority: 0.9 },
    { url: absoluteUrl('/stores'), changeFrequency: 'weekly', priority: 0.8 },
    ...stores.map((s) => ({
      url: absoluteUrl(`/stores/${s.slug}`),
      changeFrequency: 'weekly' as const,
      priority: 0.7,
    })),
    { url: absoluteUrl('/bulk'), changeFrequency: 'monthly', priority: 0.5 },
    ...['/privacy', '/terms', '/policies/shipping', '/policies/returns'].map((p) => ({
      url: absoluteUrl(p),
      changeFrequency: 'yearly' as const,
      priority: 0.2,
    })),
  ];
  return [
    ...fixed,
    ...rows.map((r) => ({
      url: absoluteUrl(r.path),
      lastModified: r.lastModified,
      changeFrequency: 'weekly' as const,
      priority: PRIORITY[r.kind],
    })),
  ];
}
