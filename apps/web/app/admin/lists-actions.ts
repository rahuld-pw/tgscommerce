'use server';

import { redirect } from 'next/navigation';
import type { Route } from 'next';
import { deleteTerm, saveTerm } from '@gk/core';
import { type CatalogTermKind, slugify } from '@gk/validators';
import { bool, type FormState, int, runAdmin, str } from '@/server/admin-action';
import { catalogListsChanged } from '@/server/categories';
import { t } from '@/lib/i18n';

// Tags show on product pages and in the shop filters.
const REVALIDATE = ['/admin/lists', '/admin/products', '/admin/kits', '/'];

export async function saveTermAction(_: FormState, fd: FormData): Promise<FormState> {
  const id = str(fd, 'id');
  const state = await runAdmin(async (ctx) => {
    const name = str(fd, 'name') ?? '';
    await saveTerm(ctx, {
      id,
      kind: (str(fd, 'kind') ?? '') as CatalogTermKind,
      name,
      slug: str(fd, 'slug') ?? slugify(name, 70),
      sort: int(fd, 'sort') ?? 0,
      active: id ? bool(fd, 'active') : true,
    });
    catalogListsChanged();
  }, REVALIDATE);
  // After an edit, go back to the "add" form.
  if (state?.ok && id) redirect('/admin/lists' as Route);
  return state;
}

export async function deleteTermAction(id: string, _: FormState): Promise<FormState> {
  const state = await runAdmin(async (ctx) => {
    await deleteTerm(ctx, id);
    catalogListsChanged();
    return t.admin.listsPage.removed;
  }, REVALIDATE);
  if (state?.ok) redirect('/admin/lists' as Route);
  return state;
}
