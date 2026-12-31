'use server';

import { revalidatePath } from 'next/cache';
import { type FreeDeliveryHint, removeCartItem, updateCartItem, viewCart } from '@gk/core';
import { productHref } from '@/components/catalog/product-card';
import { format, t } from '@/lib/i18n';
import { currentUser } from '@/server/auth';
import { cartOwner } from '@/server/cart';
import { db } from '@/server/db';
import { currentLocation } from '@/server/location';
import { storage } from '@/server/services';

export interface DrawerLine {
  id: string;
  name: string;
  variant: string | null;
  href: string;
  imageUrl: string | null;
  isKit: boolean;
  quantity: number;
  max: number;
  unitPaise: number | null;
  totalPaise: number | null;
  offerLabel: string | null;
  problem: string | null;
}

export interface DrawerData {
  count: number;
  lines: DrawerLine[];
  subtotalPaise: number | null;
  savingsPaise: number;
  totalPaise: number | null;
  ready: boolean;
  freeDelivery: FreeDeliveryHint | null;
}

/**
 * The cart as the slide-in drawer shows it. Same checks as the cart page (`viewCart` re-prices
 * and re-checks every line); the drawer only displays what the server computed.
 */
export async function cartDrawerAction(): Promise<DrawerData> {
  const [owner, loc, user] = await Promise.all([cartOwner(), currentLocation(), currentUser()]);
  const empty: DrawerData = {
    count: 0,
    lines: [],
    subtotalPaise: null,
    savingsPaise: 0,
    totalPaise: null,
    ready: false,
    freeDelivery: null,
  };
  if (!owner) return empty;
  const view = await viewCart(db(), owner, {
    pincode: loc?.pincode ?? null,
    userId: user?.userId ?? null,
  });
  const s = storage();
  const totals = view.quote?.totals;
  return {
    count: view.itemCount,
    ready: view.ready,
    subtotalPaise: totals?.subtotalPaise ?? null,
    savingsPaise: (totals?.offerDiscountPaise ?? 0) + (totals?.couponDiscountPaise ?? 0),
    totalPaise: totals?.totalPaise ?? null,
    freeDelivery: view.freeDelivery,
    lines: view.lines.map((l) => ({
      id: l.id,
      name: l.productName,
      variant: l.title && l.title !== 'Standard' ? l.title : null,
      href: productHref({ slug: l.productSlug, type: l.isKit ? 'kit' : 'standard' }),
      imageUrl: l.imageKey ? s.publicUrl(l.imageKey) : null,
      isKit: l.isKit,
      quantity: l.quantity,
      max: Math.max(l.quantity, Math.min(99, l.maxQuantity ?? 99)),
      unitPaise: l.unitPricePaise,
      totalPaise: l.unitPricePaise == null ? null : l.unitPricePaise * l.quantity,
      offerLabel: l.offerLabel,
      problem: l.problem
        ? `${t.cart.problems[l.problem]}${
            l.problem === 'out_of_stock' && l.maxQuantity
              ? ` · ${format(t.cart.onlyLeft, { n: l.maxQuantity })}`
              : ''
          }`
        : null,
    })),
  };
}

/** Change a line's quantity from the drawer; returns the refreshed drawer. */
export async function drawerQuantityAction(itemId: string, quantity: number): Promise<DrawerData> {
  const owner = await cartOwner();
  if (owner && Number.isInteger(quantity) && quantity >= 1 && quantity <= 99)
    await updateCartItem(db(), owner, itemId, {
      quantity,
      pincode: (await currentLocation())?.pincode ?? null,
    }).catch(() => undefined);
  revalidatePath('/', 'layout');
  return cartDrawerAction();
}

/** Remove a line from the drawer; returns the refreshed drawer. */
export async function drawerRemoveAction(itemId: string): Promise<DrawerData> {
  const owner = await cartOwner();
  if (owner) await removeCartItem(db(), owner, itemId).catch(() => undefined);
  revalidatePath('/', 'layout');
  return cartDrawerAction();
}
