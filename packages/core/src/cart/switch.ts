import type { Database } from '@gk/db';
import { resolveAvailability } from '../availability';
import { type CartOwner, cartItems, findCart, updateCartItem } from './index';

export interface SwitchResult {
  /** Lines moved to the requested mode. */
  moved: number;
  /** Lines left as they were (not stocked at a city store, or not deliverable). */
  kept: number;
}

/**
 * Move every cart line to store pickup or to home delivery (D-125). Pickup goes to the first
 * pickup store at the pincode that has the whole quantity (stores come best first); a line no
 * store can supply stays on delivery. Delivery applies to lines that can be delivered to the
 * pincode; the rest stay at their store. Prices and stock are re-checked when the cart is viewed.
 */
export async function switchCartFulfilment(
  db: Database,
  owner: CartOwner,
  input: { to: 'pickup' | 'delivery'; pincode: string; now?: Date },
): Promise<SwitchResult> {
  const cart = await findCart(db, owner);
  if (!cart) return { moved: 0, kept: 0 };
  const items = (await cartItems(db, cart.id)).filter((i) => i.fulfilment !== input.to);
  if (!items.length) return { moved: 0, kept: 0 };
  const result = await resolveAvailability(
    db,
    items.map((i) => ({
      skuId: i.skuId,
      quantity: i.quantity,
      deselectedComponentIds: i.deselectedComponentIds,
    })),
    input.pincode,
    { fresh: true, now: input.now },
  );
  let moved = 0;
  for (const [n, item] of items.entries()) {
    const a = result.items[n];
    const store =
      input.to === 'pickup' ? a?.pickupLocations.find((p) => p.available >= item.quantity) : null;
    const ok = input.to === 'pickup' ? !!store : !!a && a.deliveryOptions.length > 0;
    if (!ok) continue;
    try {
      await updateCartItem(db, owner, item.id, {
        fulfilment: input.to,
        pickupLocationId: store?.locationId ?? null,
      });
      moved++;
    } catch {
      // The line changed meanwhile (removed or merged); leave it.
    }
  }
  return { moved, kept: items.length - moved };
}
