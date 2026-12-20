import 'server-only';
import { cache } from 'react';
import { listCategoryTree } from '@gk/core';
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
