import 'server-only';
import { getSiteBrand, TtlCache } from '@gk/core';
import type { SiteBrand } from '@gk/validators';
import { t } from '@/lib/i18n';
import { db } from './db';

/**
 * Shop name and logo, edited at /admin/content (D-122). Cached in-process for 30 s; saves clear
 * this instance's copy.
 */
const cache = new TtlCache<'brand', Promise<SiteBrand>>(30_000, 1);

export function brandChanged() {
  cache.clear();
}

export function savedBrand(): Promise<SiteBrand> {
  let hit = cache.get('brand');
  if (!hit) {
    hit = getSiteBrand(db());
    hit.catch(() => cache.delete('brand'));
    cache.set('brand', hit);
  }
  return hit;
}

export interface Brand {
  name: string;
  /** Show the name next to the logo. Always true without a logo. */
  showName: boolean;
  /** Same-origin URL of the uploaded logo, or null for the default mark. */
  logoUrl: string | null;
}

export const logoUrl = (version: string) => `/brand/logo?v=${version}`;
export const faviconUrl = (version: string) => `/brand/icon?v=${version}`;

/** What pages show: the saved name (or the built-in one) and the logo URL. */
export async function siteBrand(): Promise<Brand> {
  const b = await savedBrand().catch(() => null);
  return {
    name: b?.shopName.trim() || t.app.name,
    showName: !b?.logo || b.showName,
    logoUrl: b?.logo ? logoUrl(b.logo.version) : null,
  };
}
