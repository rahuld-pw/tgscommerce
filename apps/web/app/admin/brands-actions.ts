'use server';

import { redirect } from 'next/navigation';
import type { Route } from 'next';
import { type AdminContext, autoSlug, deleteBrand, saveBrand, storeBrandLogo } from '@gk/core';
import { t } from '@/lib/i18n';
import { bool, type FormState, int, nullable, runAdmin, str } from '@/server/admin-action';
import { catalogListsChanged } from '@/server/categories';
import { storage } from '@/server/services';

const PATHS = ['/admin/brands', '/admin/products', '/p', '/search'];

async function logoKey(ctx: AdminContext, fd: FormData): Promise<string | null | undefined> {
  const file = fd.get('logo');
  if (file instanceof File && file.size > 0)
    return storeBrandLogo(ctx, storage(), new Uint8Array(await file.arrayBuffer()));
  if (bool(fd, 'removeLogo')) return null;
  return undefined;
}

/** Create or update a brand with its logo, maker and supplier details (D-177). */
export async function saveBrandAction(_: FormState, fd: FormData): Promise<FormState> {
  const id = str(fd, 'id');
  let created: string | null = null;
  const state = await runAdmin(async (ctx) => {
    const name = str(fd, 'name') ?? '';
    const r = await saveBrand(
      ctx,
      {
        id,
        name,
        slug: str(fd, 'slug') ?? (await autoSlug(ctx, 'brand', name, id)),
        description: str(fd, 'description') ?? '',
        website: nullable(fd, 'website'),
        manufacturerName: nullable(fd, 'manufacturerName'),
        manufacturerAddress: nullable(fd, 'manufacturerAddress'),
        countryOfOrigin: nullable(fd, 'countryOfOrigin'),
        active: id ? bool(fd, 'active') : true,
        supplier: fd.has('supplierShown')
          ? {
              supplierName: nullable(fd, 'supplierName'),
              contactName: nullable(fd, 'contactName'),
              phone: nullable(fd, 'phone'),
              email: nullable(fd, 'email'),
              gstin: nullable(fd, 'gstin'),
              address: nullable(fd, 'address'),
              leadTimeDays: int(fd, 'leadTimeDays') ?? null,
              notes: str(fd, 'notes') ?? '',
            }
          : undefined,
      },
      await logoKey(ctx, fd),
    );
    catalogListsChanged();
    if (!id) created = r.id;
    return t.brands.saved;
  }, PATHS);
  if (created) redirect(`/admin/brands/${created}` as Route);
  return state;
}

export async function deleteBrandAction(_: FormState, fd: FormData): Promise<FormState> {
  const state = await runAdmin(async (ctx) => {
    await deleteBrand(ctx, str(fd, 'id') ?? '');
    catalogListsChanged();
    return t.brands.deleted;
  }, PATHS);
  if (state?.ok) redirect('/admin/brands' as Route);
  return state;
}
