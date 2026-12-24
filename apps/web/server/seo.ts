import 'server-only';
import type { SiteSeo } from '@gk/validators';
import { siteSeoSchema } from '@gk/validators';
import { savedBrand, siteBrand } from './brand';
import { env } from './env';

/** Search settings from Admin → Site content (D-137), or the defaults. */
export async function siteSeo(): Promise<SiteSeo> {
  const b = await savedBrand().catch(() => null);
  return b?.seo ?? siteSeoSchema.parse({});
}

/** Absolute URL for a site path, from APP_URL. */
export function absoluteUrl(path = '/'): string {
  return new URL(path, env().APP_URL).toString();
}

/** Organization + WebSite (with site search) structured data for the home page. */
export async function siteJsonLd() {
  const [brand, seo] = await Promise.all([siteBrand(), siteSeo()]);
  const home = absoluteUrl('/');
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: brand.name,
      url: home,
      logo: absoluteUrl(brand.logoUrl ?? '/icons/icon-512.png'),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: brand.name,
      url: home,
      description: seo.description || undefined,
      potentialAction: {
        '@type': 'SearchAction',
        target: { '@type': 'EntryPoint', urlTemplate: `${absoluteUrl('/search')}?q={q}` },
        'query-input': 'required name=q',
      },
    },
  ];
}

/** BreadcrumbList from [name, path] pairs (Home first is added for you). */
export function breadcrumbJsonLd(items: [string, string][]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [['Home', '/'] as [string, string], ...items].map(([name, path], i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name,
      item: absoluteUrl(path),
    })),
  };
}

interface ProductLdInput {
  name: string;
  slug: string;
  path: string;
  description: string;
  brand: string | null;
  isbn?: string | null;
  author?: string | null;
  category?: string;
  imageUrls: string[];
  skus: { skuCode: string; pricePaise: number; offer: { pricePaise: number } | null }[];
  /** True / false when the shopper's pincode is known; null leaves availability out. */
  available: boolean | null;
  /** Approved reviews (D-182); left out with none. */
  rating?: { average: number; count: number } | null;
}

/** Product structured data with INR offers (lowest and highest SKU price after offers). */
export function productJsonLd(p: ProductLdInput) {
  const prices = p.skus.map((s) => (s.offer?.pricePaise ?? s.pricePaise) / 100);
  const availability =
    p.available === null
      ? undefined
      : p.available
        ? 'https://schema.org/InStock'
        : 'https://schema.org/OutOfStock';
  const url = absoluteUrl(p.path);
  const offers =
    prices.length <= 1
      ? {
          '@type': 'Offer',
          url,
          priceCurrency: 'INR',
          price: (prices[0] ?? 0).toFixed(2),
          availability,
          itemCondition: 'https://schema.org/NewCondition',
        }
      : {
          '@type': 'AggregateOffer',
          url,
          priceCurrency: 'INR',
          lowPrice: Math.min(...prices).toFixed(2),
          highPrice: Math.max(...prices).toFixed(2),
          offerCount: prices.length,
          availability,
        };
  return {
    '@context': 'https://schema.org',
    '@type': p.isbn ? ['Product', 'Book'] : 'Product',
    name: p.name,
    description: p.description.slice(0, 5000) || undefined,
    sku: p.skus[0]?.skuCode,
    isbn: p.isbn || undefined,
    author: p.author ? { '@type': 'Person', name: p.author } : undefined,
    brand: p.brand ? { '@type': 'Brand', name: p.brand } : undefined,
    category: p.category,
    image: p.imageUrls.length ? p.imageUrls.map((u) => absoluteUrl(u)) : undefined,
    url,
    offers,
    aggregateRating: p.rating?.count
      ? {
          '@type': 'AggregateRating',
          ratingValue: p.rating.average.toFixed(1),
          reviewCount: p.rating.count,
          bestRating: 5,
          worstRating: 1,
        }
      : undefined,
  };
}

/** Plain-text description for meta tags: whitespace collapsed, cut at a word near 160 chars. */
export function metaDescription(text: string, fallback?: string): string | undefined {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (!flat) return fallback;
  if (flat.length <= 160) return flat;
  const cut = flat.slice(0, 157);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 100 ? cut.lastIndexOf(' ') : 157)}…`;
}
