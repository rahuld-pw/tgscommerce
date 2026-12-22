import 'server-only';
import { cache } from 'react';
import { listCategoryTree, listSchools, termFacets, TtlCache } from '@gk/core';
import { db } from './db';

/** Active category tree, read once per request (header, menus, listing sidebars). */
export const categoryTree = cache(() => listCategoryTree(db()));

/** The slim shape the header menus need (also passed to client components). */
export type MenuCategory = {
  name: string;
  slug: string;
  children: { name: string; slug: string }[];
};

export async function menuCategories(): Promise<MenuCategory[]> {
  return (await categoryTree()).map((c) => ({
    name: c.name,
    slug: c.slug,
    children: c.children.map((x) => ({ name: x.name, slug: x.slug })),
  }));
}

/**
 * Board / stream / subject / medium / publisher / section filter values (D-123), the same for
 * every shopper: cached 30 s in-process; admin saves call catalogListsChanged().
 */
const facetCache = new TtlCache<'all', ReturnType<typeof termFacets>>(30_000, 1);
export function catalogFacets() {
  let hit = facetCache.get('all');
  if (!hit) {
    hit = termFacets(db());
    hit.catch(() => facetCache.delete('all'));
    facetCache.set('all', hit);
  }
  return hit;
}
export function catalogListsChanged() {
  facetCache.clear();
  schoolCache.clear();
}

/** Active schools for the School filter (name and city), cached like the facets. */
export type FilterSchool = { slug: string; name: string; city: string };
const schoolCache = new TtlCache<'all', Promise<FilterSchool[]>>(30_000, 1);
export function filterSchools(): Promise<FilterSchool[]> {
  let hit = schoolCache.get('all');
  if (!hit) {
    hit = listSchools(db()).then((rows) =>
      rows.map((r) => ({ slug: r.slug, name: r.name, city: r.city })),
    );
    hit.catch(() => schoolCache.delete('all'));
    schoolCache.set('all', hit);
  }
  return hit;
}
