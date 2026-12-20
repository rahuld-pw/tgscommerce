'use server';

import { redirect } from 'next/navigation';
import type { Route } from 'next';
import {
  type AdminContext,
  deleteMarketingItem,
  invalid,
  saveHeroSlide,
  savePopup,
  saveSponsoredProduct,
  storeMarketingImage,
} from '@gk/core';
import { fromIst } from '@gk/pricing';
import { bool, type FormState, int, runAdmin, str } from '@/server/admin-action';
import { marketingChanged } from '@/server/marketing';
import { storage } from '@/server/services';
import { t } from '@/lib/i18n';

// The home page and every shop page may show slides, sponsored cards or pop-ups.
const REVALIDATE = ['/admin/marketing', '/'];

function istTime(fd: FormData, key: string): Date | null {
  const v = str(fd, key);
  if (v === undefined) return null;
  try {
    return fromIst(v);
  } catch {
    throw invalid(`${key}: not a date/time`);
  }
}

/** New upload → its key; else the current key unless "remove" is ticked. */
async function imageKey(ctx: AdminContext, fd: FormData): Promise<string | null> {
  const file = fd.get('image');
  if (file instanceof File && file.size > 0)
    return storeMarketingImage(ctx, storage(), new Uint8Array(await file.arrayBuffer()));
  if (bool(fd, 'removeImage')) return null;
  return str(fd, 'currentImageKey') ?? null;
}

export async function saveSlideAction(_: FormState, fd: FormData): Promise<FormState> {
  const id = str(fd, 'id') ?? null;
  let created: string | null = null;
  const state = await runAdmin(async (ctx) => {
    const r = await saveHeroSlide(ctx, {
      id,
      title: str(fd, 'title') ?? '',
      subtitle: str(fd, 'subtitle') ?? null,
      badge: str(fd, 'badge') ?? null,
      ctaLabel: str(fd, 'ctaLabel') ?? null,
      link: str(fd, 'link') ?? '/',
      theme: (str(fd, 'theme') ?? 'brand') as 'brand',
      offerCampaignId: str(fd, 'offerCampaignId') ?? null,
      productId: str(fd, 'productId') ?? null,
      sort: int(fd, 'sort') ?? 0,
      active: bool(fd, 'active'),
      startsAt: istTime(fd, 'startsAt'),
      endsAt: istTime(fd, 'endsAt'),
      imageKey: await imageKey(ctx, fd),
    });
    if (!id) created = r.id;
    marketingChanged();
  }, REVALIDATE);
  if (created) redirect(`/admin/marketing/slides/${created}` as Route);
  return state;
}

export async function savePopupAction(_: FormState, fd: FormData): Promise<FormState> {
  const id = str(fd, 'id') ?? null;
  let created: string | null = null;
  const state = await runAdmin(async (ctx) => {
    const r = await savePopup(ctx, {
      id,
      name: str(fd, 'name') ?? '',
      title: str(fd, 'title') ?? '',
      body: str(fd, 'body') ?? null,
      ctaLabel: str(fd, 'ctaLabel') ?? null,
      link: str(fd, 'link') ?? null,
      couponCode: str(fd, 'couponCode') ?? null,
      productId: str(fd, 'productId') ?? null,
      theme: (str(fd, 'theme') ?? 'brand') as 'brand',
      trigger: (str(fd, 'trigger') ?? 'delay') as 'delay',
      delaySeconds: int(fd, 'delaySeconds') ?? 4,
      frequency: (str(fd, 'frequency') ?? 'daily') as 'daily',
      audience: (str(fd, 'audience') ?? 'all') as 'all',
      pages: (str(fd, 'pages') ?? 'home') as 'home',
      priority: int(fd, 'priority') ?? 0,
      active: bool(fd, 'active'),
      startsAt: istTime(fd, 'startsAt'),
      endsAt: istTime(fd, 'endsAt'),
      imageKey: await imageKey(ctx, fd),
    });
    if (!id) created = r.id;
    marketingChanged();
  }, REVALIDATE);
  if (created) redirect(`/admin/marketing/popups/${created}` as Route);
  return state;
}

export async function saveSponsoredAction(_: FormState, fd: FormData): Promise<FormState> {
  return runAdmin(async (ctx) => {
    await saveSponsoredProduct(ctx, {
      id: str(fd, 'id') ?? null,
      productId: str(fd, 'productId') ?? '',
      sponsor: str(fd, 'sponsor') ?? null,
      sort: int(fd, 'sort') ?? 0,
      active: bool(fd, 'active'),
      startsAt: istTime(fd, 'startsAt'),
      endsAt: istTime(fd, 'endsAt'),
    });
    marketingChanged();
  }, REVALIDATE);
}

export async function deleteMarketingAction(_: FormState, fd: FormData): Promise<FormState> {
  const kind = str(fd, 'kind') as 'slide' | 'sponsored' | 'popup';
  const state = await runAdmin(async (ctx) => {
    if (!['slide', 'sponsored', 'popup'].includes(kind)) throw invalid('unknown item');
    await deleteMarketingItem(ctx, kind, str(fd, 'id') ?? '');
    marketingChanged();
    return t.marketing.deleted;
  }, REVALIDATE);
  if (state?.ok && kind !== 'sponsored') redirect('/admin/marketing' as Route);
  return state;
}
