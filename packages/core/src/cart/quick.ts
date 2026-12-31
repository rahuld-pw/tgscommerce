import { type Database, type Executor, sql } from '@gk/db';
import { resolveAvailability } from '../availability';
import { DomainError } from '../errors';
import {
  addToCart,
  CART_MAX_QTY,
  type CartOwner,
  findCart,
  removeCartItem,
  updateCartItem,
} from './index';

/**
 * "Add" / "−" / "+" on product cards (D-109, D-110). The client sends a SKU id only; the server
 * chooses the fulfilment and re-checks availability. Every call returns the cart's quantity per
 * SKU, which the cards show in their steppers.
 */
export type CartQuantities = Record<string, number>;

/** Units in the owner's active cart per SKU (all lines of that SKU added together). */
export async function cartQuantities(db: Executor, owner: CartOwner): Promise<CartQuantities> {
  const cart = await findCart(db, owner);
  if (!cart) return {};
  const rows = (await db.execute(sql`
    select sku_id::text as sku_id, sum(quantity)::int as qty from cart_items
    where cart_id = ${cart.id} group by sku_id`)) as unknown as { sku_id: string; qty: number }[];
  return Object.fromEntries(rows.map((r) => [r.sku_id, r.qty]));
}

/** The line a card's stepper changes: the most recently touched line of that SKU. */
async function latestLine(db: Executor, cartId: string, skuId: string) {
  const [line] = (await db.execute(sql`
    select id::text, quantity from cart_items
    where cart_id = ${cartId} and sku_id = ${skuId}
    order by updated_at desc, created_at desc limit 1`)) as unknown as {
    id: string;
    quantity: number;
  }[];
  return line ?? null;
}

/**
 * One more unit of `skuId`. If the cart already has the SKU, its latest line grows (keeping the
 * delivery or pickup choice made there). Otherwise a line is added: delivery when it reaches the
 * pincode (or no pincode is known), else pickup at the first store that has it. A shopper who
 * chose "collect from a store" (`prefer: 'pickup'`) gets pickup whenever a store has it.
 */
export async function quickAddToCart(
  db: Database,
  owner: CartOwner,
  input: { skuId: string; pincode: string | null; prefer?: 'pickup' | 'delivery'; now?: Date },
): Promise<CartQuantities> {
  let choice: { fulfilment: 'delivery' | 'pickup'; pickupLocationId: string | null } = {
    fulfilment: 'delivery',
    pickupLocationId: null,
  };
  const before = await cartQuantities(db, owner);
  const inCart = before[input.skuId] ?? 0;
  if (input.pincode) {
    const [a] = (
      await resolveAvailability(db, [{ skuId: input.skuId }], input.pincode, { now: input.now })
    ).items;
    if (!a?.serviceable)
      throw new DomainError('not_available_here', 'this item is not available here', 422, {
        skuId: input.skuId,
      });
    if (a.maxQuantity > 0 && inCart >= a.maxQuantity)
      throw new DomainError('not_enough_stock', 'no more units are available', 422, {
        skuId: input.skuId,
        available: a.maxQuantity,
      });
    const pickup = a.pickupLocations[0];
    if (pickup && (input.prefer === 'pickup' || a.deliveryOptions.length === 0))
      choice = { fulfilment: 'pickup', pickupLocationId: pickup.locationId };
  }
  const cart = inCart > 0 ? await findCart(db, owner) : null;
  const line = cart ? await latestLine(db, cart.id, input.skuId) : null;
  if (line) {
    if (line.quantity >= CART_MAX_QTY)
      throw new DomainError('invalid', `at most ${CART_MAX_QTY} of an item`, 422);
    await updateCartItem(db, owner, line.id, {
      quantity: line.quantity + 1,
      pincode: input.pincode,
    });
  } else {
    await addToCart(db, owner, {
      skuId: input.skuId,
      quantity: 1,
      ...choice,
      pincode: input.pincode,
    });
  }
  return cartQuantities(db, owner);
}

/** One unit fewer of `skuId`: the latest line shrinks, or goes when it held one unit. */
export async function quickRemoveFromCart(
  db: Database,
  owner: CartOwner,
  skuId: string,
): Promise<CartQuantities> {
  const cart = await findCart(db, owner);
  const line = cart ? await latestLine(db, cart.id, skuId) : null;
  if (line) {
    if (line.quantity > 1)
      await updateCartItem(db, owner, line.id, { quantity: line.quantity - 1 });
    else await removeCartItem(db, owner, line.id);
  }
  return cartQuantities(db, owner);
}
