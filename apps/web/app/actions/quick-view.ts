'use server';

import { z } from 'zod';
import {
  DomainError,
  getProductDetail,
  type ItemAvailability,
  type SkuView,
  resolveAvailability,
} from '@gk/core';
import { db } from '@/server/db';
import { currentLocation, shopMode } from '@/server/location';
import { storage } from '@/server/services';

/** What the product quick view shows (D-142). Prices and availability come from the server. */
export interface QuickViewData {
  slug: string;
  name: string;
  categoryName: string;
  imageUrl: string | null;
  imageAlt: string;
  description: string;
  schools: string[];
  skus: SkuView[];
  optionAxes: Record<string, string[]>;
  availability: Record<string, ItemAvailability>;
  pincode: string | null;
  preferPickup: boolean;
}

const slugInput = z.string().trim().min(1).max(200);

/** Load one product for the quick view; null if it is missing, inactive or a kit. */
export async function quickViewAction(raw: string): Promise<QuickViewData | null> {
  const parsed = slugInput.safeParse(raw);
  if (!parsed.success) return null;
  let product;
  try {
    product = await getProductDetail(db(), parsed.data);
  } catch (e) {
    if (e instanceof DomainError && e.status === 404) return null;
    throw e;
  }
  if (product.type === 'kit') return null;
  const loc = await currentLocation();
  const preferPickup = !!loc && (await shopMode()) === 'pickup';
  const availability = loc
    ? await resolveAvailability(
        db(),
        product.skus.map((s) => ({ skuId: s.id })),
        loc.pincode,
      )
    : null;
  const image = product.images[0];
  return {
    slug: product.slug,
    name: product.name,
    categoryName: product.category.name,
    imageUrl: image ? storage().publicUrl(image.key) : null,
    imageAlt: image?.alt || product.name,
    description: product.description,
    schools: product.schools.map((s) => s.name),
    skus: product.skus,
    optionAxes: product.optionAxes,
    availability: Object.fromEntries((availability?.items ?? []).map((i) => [i.skuId, i])),
    pincode: loc?.pincode ?? null,
    preferPickup,
  };
}
