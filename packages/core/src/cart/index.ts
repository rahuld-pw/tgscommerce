import { type Database, type Executor, schema, sql, type Tx } from '@gk/db';
import { DomainError, invalid, notFound } from '../errors';
import { planCart } from '../checkout/plan';
import { loadSkus } from '../inventory/ledger';
import { uuidArray } from '../sql';

/**
 * Carts (SPEC §8). A cart belongs to a signed-in user or to a guest token (cookie / app storage).
 * Guests have no database identity, so cart services run on the server connection and every
 * query filters by the owner explicitly (DECISIONS D-053). Clients send ids, quantities and
 * choices only; prices and availability are worked out on every view.
 */
export type CartOwner = { userId: string } | { guestToken: string };

export const CART_MAX_LINES = 50;
export const CART_MAX_QTY = 99;

export type Cart = typeof schema.carts.$inferSelect;
export type CartItem = typeof schema.cartItems.$inferSelect;

const ownerWhere = (owner: CartOwner) =>
  'userId' in owner
    ? sql`${schema.carts.userId} = ${owner.userId}`
    : sql`${schema.carts.guestToken} = ${owner.guestToken} and ${schema.carts.userId} is null`;

export async function findCart(db: Executor, owner: CartOwner): Promise<Cart | null> {
  const [cart] = await db
    .select()
    .from(schema.carts)
    .where(sql`${ownerWhere(owner)} and ${schema.carts.status} = 'active'`)
    .limit(1);
  return cart ?? null;
}

/** The owner's active cart, created on first use. Safe under concurrent calls. */
export async function ensureCart(db: Executor, owner: CartOwner): Promise<Cart> {
  const existing = await findCart(db, owner);
  if (existing) return existing;
  await db
    .insert(schema.carts)
    .values('userId' in owner ? { userId: owner.userId } : { guestToken: owner.guestToken })
    .onConflictDoNothing();
  const cart = await findCart(db, owner);
  if (!cart) throw new DomainError('cart_unavailable', 'could not open a cart', 409);
  return cart;
}

export async function cartItems(db: Executor, cartId: string): Promise<CartItem[]> {
  return db
    .select()
    .from(schema.cartItems)
    .where(sql`${schema.cartItems.cartId} = ${cartId}`)
    .orderBy(schema.cartItems.createdAt, schema.cartItems.id);
}

export interface AddToCartInput {
  skuId: string;
  quantity: number;
  fulfilment?: 'pickup' | 'delivery';
  pickupLocationId?: string | null;
  /** Optional kit components (component SKU ids) the customer removed. */
  deselectedComponentIds?: readonly string[];
  openBox?: boolean | null;
  /** Shelf price the customer saw (for the "price updated" notice). */
  seenPricePaise?: number | null;
  /** Text for a personalised product (name labels), at most 60 characters. */
  personalisation?: string | null;
  /** Where the shopper is; defaults to the cart's pincode. Used for the stock limit (D-207). */
  pincode?: string | null;
}

/** Trim personalisation text; empty means none. Control characters are dropped. */
export function cleanPersonalisation(v: string | null | undefined): string | null {
  const s = (v ?? '')
    // eslint-disable-next-line no-control-regex -- strip control characters
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
  if (!s) return null;
  if (s.length > 60) throw invalid('personalisation is at most 60 characters');
  return s;
}

function assertQty(q: number) {
  if (!Number.isInteger(q) || q < 1 || q > CART_MAX_QTY)
    throw invalid(`quantity must be 1..${CART_MAX_QTY}`);
}

/** Validate a line's SKU, kit selection and pickup store. Returns the normalised selection. */
async function validateLine(
  db: Executor,
  input: Pick<
    AddToCartInput,
    'skuId' | 'fulfilment' | 'pickupLocationId' | 'deselectedComponentIds'
  >,
): Promise<{ deselected: string[]; pickupLocationId: string | null }> {
  const [sku] = await loadSkus(db, { ids: [input.skuId] });
  if (!sku || !sku.active)
    throw new DomainError('sku_unavailable', 'this item is not available', 422, {
      skuId: input.skuId,
    });
  if (sku.kitOnly)
    throw new DomainError('kit_only', 'this item is sold only as part of a kit', 422, {
      skuId: input.skuId,
    });
  const deselected = [...new Set(input.deselectedComponentIds ?? [])].sort();
  if (deselected.length) {
    if (sku.kind !== 'virtual_kit') throw invalid('only kits have optional components');
    const comps = await db
      .select({
        id: schema.kitComponents.componentSkuId,
        optional: schema.kitComponents.optional,
      })
      .from(schema.kitComponents)
      .where(sql`${schema.kitComponents.kitSkuId} = ${sku.id}`);
    const byId = new Map(comps.map((c) => [c.id, c.optional]));
    if (deselected.some((id) => byId.get(id) !== true))
      throw invalid('only optional kit components can be removed');
    if (deselected.length >= comps.length) throw invalid('a kit needs at least one component');
  }
  let pickupLocationId: string | null = null;
  if ((input.fulfilment ?? 'delivery') === 'pickup') {
    if (!input.pickupLocationId) throw invalid('choose a pickup store');
    const [loc] = await db
      .select({ id: schema.locations.id })
      .from(schema.locations)
      .where(
        sql`${schema.locations.id} = ${input.pickupLocationId} and ${schema.locations.active} and ${schema.locations.pickupEnabled}`,
      );
    if (!loc) throw invalid('this store does not offer pickup');
    pickupLocationId = loc.id;
  }
  return { deselected, pickupLocationId };
}

/** Insert a line or add to the identical line already in the cart (capped at 99). */
async function upsertLine(
  tx: Executor,
  cartId: string,
  line: {
    skuId: string;
    quantity: number;
    fulfilment: 'pickup' | 'delivery';
    pickupLocationId: string | null;
    deselected: readonly string[];
    openBox: boolean | null;
    seenPricePaise: number | null;
    personalisation?: string | null;
  },
): Promise<string> {
  const rows = (await tx.execute(sql`
    insert into ${schema.cartItems}
      (cart_id, sku_id, quantity, fulfilment, pickup_location_id, deselected_component_ids,
       open_box, last_seen_price_paise, personalisation)
    values (${cartId}, ${line.skuId}, ${line.quantity}, ${line.fulfilment},
      ${line.pickupLocationId}::uuid, ${uuidArray([...line.deselected])}, ${line.openBox}::boolean,
      ${line.seenPricePaise}::int, ${line.personalisation ?? null}::text)
    on conflict (cart_id, sku_id, fulfilment,
      coalesce(pickup_location_id, '00000000-0000-0000-0000-000000000000'::uuid),
      deselected_component_ids)
    do update set quantity = least(${CART_MAX_QTY}, cart_items.quantity + excluded.quantity),
      open_box = coalesce(excluded.open_box, cart_items.open_box),
      personalisation = coalesce(excluded.personalisation, cart_items.personalisation),
      updated_at = now()
    returning id`)) as unknown as { id: string }[];
  return rows[0]!.id;
}

async function touch(tx: Executor, cartId: string) {
  await tx
    .update(schema.carts)
    .set({ updatedAt: sql`now()` })
    .where(sql`${schema.carts.id} = ${cartId}`);
}

async function lineCount(tx: Executor, cartId: string): Promise<number> {
  const [r] = (await tx.execute(
    sql`select count(*)::int as n from ${schema.cartItems} where cart_id = ${cartId}`,
  )) as unknown as { n: number }[];
  return r?.n ?? 0;
}

/**
 * Keep a line within what can be ordered at the cart's pincode (D-207). Runs the same planner
 * as the cart view over the whole cart, so other lines of the same item count too. Over the
 * limit, the line drops to the most that can be ordered; when that is no more than the line
 * held before (`before`), nothing could be added and the change is refused. Without a pincode
 * nothing is checked here (the cart view asks for one before checkout).
 */
async function capToStock(
  tx: Executor,
  cartId: string,
  itemId: string,
  before: number,
  pincode: string | null | undefined,
  now = new Date(),
): Promise<number | null> {
  const [cart] = await tx
    .select({ pincode: schema.carts.pincode, shipTogether: schema.carts.shipTogether })
    .from(schema.carts)
    .where(sql`${schema.carts.id} = ${cartId}`);
  const pin = pincode ?? cart?.pincode ?? null;
  if (!pin) return null;
  const items = await cartItems(tx, cartId);
  const line = items.find((i) => i.id === itemId);
  if (!line) return null;
  const { plan } = await planCart(tx, items, {
    pincode: pin,
    shipTogether: cart?.shipTogether ?? false,
    now,
    unitValue: () => 0,
  });
  const p = plan.problems.find(
    (x) => x.lineId === itemId && (x.code === 'out_of_stock' || x.code === 'pickup_unavailable'),
  );
  if (!p || p.maxQuantity >= line.quantity) return null;
  const max = Math.max(0, p.maxQuantity);
  if (max <= 0)
    throw new DomainError('out_of_stock', 'Sorry, this is out of stock right now.', 409, {
      available: 0,
    });
  if (max <= before && line.quantity > before)
    throw new DomainError(
      'not_enough_stock',
      'You already have all the units we have in stock.',
      409,
      {
        available: max,
      },
    );
  await tx
    .update(schema.cartItems)
    .set({ quantity: max, updatedAt: sql`now()` })
    .where(sql`${schema.cartItems.id} = ${itemId}`);
  return max;
}

export async function addToCart(
  db: Database,
  owner: CartOwner,
  input: AddToCartInput,
): Promise<{ cartId: string; itemId: string; limitedTo: number | null }> {
  assertQty(input.quantity);
  const v = await validateLine(db, input);
  const cart = await ensureCart(db, owner);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select id from ${schema.carts} where id = ${cart.id} for update`);
    const prior = await sameLineQuantity(tx, cart.id, {
      skuId: input.skuId,
      fulfilment: input.fulfilment ?? 'delivery',
      pickupLocationId: v.pickupLocationId,
      deselected: v.deselected,
    });
    const itemId = await upsertLine(tx, cart.id, {
      skuId: input.skuId,
      quantity: input.quantity,
      fulfilment: input.fulfilment ?? 'delivery',
      pickupLocationId: v.pickupLocationId,
      deselected: v.deselected,
      openBox: input.openBox ?? null,
      seenPricePaise: input.seenPricePaise ?? null,
      personalisation: cleanPersonalisation(input.personalisation),
    });
    if ((await lineCount(tx, cart.id)) > CART_MAX_LINES)
      throw invalid(`a cart holds at most ${CART_MAX_LINES} lines`);
    const limitedTo = await capToStock(tx, cart.id, itemId, prior, input.pincode);
    await touch(tx, cart.id);
    return { cartId: cart.id, itemId, limitedTo };
  });
}

/** Quantity of the identical line already in the cart (0 when there is none). */
async function sameLineQuantity(
  tx: Executor,
  cartId: string,
  line: {
    skuId: string;
    fulfilment: 'pickup' | 'delivery';
    pickupLocationId: string | null;
    deselected: readonly string[];
  },
): Promise<number> {
  const [r] = (await tx.execute(sql`
    select quantity from ${schema.cartItems}
    where cart_id = ${cartId} and sku_id = ${line.skuId} and fulfilment = ${line.fulfilment}
      and coalesce(pickup_location_id, '00000000-0000-0000-0000-000000000000'::uuid)
        = coalesce(${line.pickupLocationId}::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
      and deselected_component_ids = ${uuidArray([...line.deselected])}`)) as unknown as {
    quantity: number;
  }[];
  return r?.quantity ?? 0;
}

async function ownedItem(tx: Executor, owner: CartOwner, itemId: string) {
  const rows = await tx
    .select({ item: schema.cartItems })
    .from(schema.cartItems)
    .innerJoin(schema.carts, sql`${schema.carts.id} = ${schema.cartItems.cartId}`)
    .where(
      sql`${schema.cartItems.id} = ${itemId} and ${ownerWhere(owner)} and ${schema.carts.status} = 'active'`,
    )
    .for('update');
  const row = rows[0];
  if (!row) throw notFound('cart item');
  return row.item;
}

export interface UpdateCartItemInput {
  quantity?: number;
  fulfilment?: 'pickup' | 'delivery';
  pickupLocationId?: string | null;
  openBox?: boolean | null;
  /** Name for labels on a personalised line (D-130); null clears it. */
  personalisation?: string | null;
  /** Where the shopper is; defaults to the cart's pincode (D-207). */
  pincode?: string | null;
}

/**
 * Change a line's quantity, fulfilment or pickup store. If the change makes it identical to
 * another line, the two merge.
 */
export async function updateCartItem(
  db: Database,
  owner: CartOwner,
  itemId: string,
  input: UpdateCartItemInput,
): Promise<{ limitedTo: number | null }> {
  if (input.quantity !== undefined) assertQty(input.quantity);
  return db.transaction(async (tx) => {
    const item = await ownedItem(tx, owner, itemId);
    const fulfilment = input.fulfilment ?? item.fulfilment;
    const pickupLocationId =
      fulfilment === 'delivery' ? null : (input.pickupLocationId ?? item.pickupLocationId);
    const changedPlace =
      fulfilment !== item.fulfilment || pickupLocationId !== item.pickupLocationId;
    let lineId = item.id;
    if (changedPlace) {
      const v = await validateLine(tx, {
        skuId: item.skuId,
        fulfilment,
        pickupLocationId,
        deselectedComponentIds: item.deselectedComponentIds,
      });
      await tx.delete(schema.cartItems).where(sql`${schema.cartItems.id} = ${item.id}`);
      lineId = await upsertLine(tx, item.cartId, {
        skuId: item.skuId,
        quantity: input.quantity ?? item.quantity,
        fulfilment,
        pickupLocationId: v.pickupLocationId,
        deselected: item.deselectedComponentIds,
        openBox: input.openBox === undefined ? item.openBox : input.openBox,
        seenPricePaise: item.lastSeenPricePaise,
        personalisation:
          input.personalisation === undefined
            ? item.personalisation
            : cleanPersonalisation(input.personalisation),
      });
    } else {
      await tx
        .update(schema.cartItems)
        .set({
          quantity: input.quantity ?? item.quantity,
          openBox: input.openBox === undefined ? item.openBox : input.openBox,
          ...(input.personalisation === undefined
            ? {}
            : { personalisation: cleanPersonalisation(input.personalisation) }),
          updatedAt: sql`now()`,
        })
        .where(sql`${schema.cartItems.id} = ${item.id}`);
    }
    // Only a change that asks for more (or moves the line) can go over the stock limit.
    const asked = input.quantity ?? item.quantity;
    const limitedTo =
      changedPlace || asked > item.quantity
        ? await capToStock(tx, item.cartId, lineId, changedPlace ? 0 : item.quantity, input.pincode)
        : null;
    await touch(tx, item.cartId);
    return { limitedTo };
  });
}

export async function removeCartItem(db: Database, owner: CartOwner, itemId: string) {
  await db.transaction(async (tx) => {
    const item = await ownedItem(tx, owner, itemId);
    await tx.delete(schema.cartItems).where(sql`${schema.cartItems.id} = ${item.id}`);
    await touch(tx, item.cartId);
  });
}

export interface CartOptionsInput {
  pincode?: string | null;
  city?: string | null;
  shipTogether?: boolean;
  /** Empty string or null removes the coupon. */
  couponCode?: string | null;
}

export async function setCartOptions(db: Database, owner: CartOwner, input: CartOptionsInput) {
  const cart = await ensureCart(db, owner);
  const patch: Partial<typeof schema.carts.$inferInsert> = {};
  if (input.pincode !== undefined) {
    if (input.pincode !== null && !/^[1-9]\d{5}$/.test(input.pincode))
      throw invalid('invalid pincode');
    patch.pincode = input.pincode;
  }
  if (input.city !== undefined) patch.city = input.city;
  if (input.shipTogether !== undefined) patch.shipTogether = input.shipTogether;
  if (input.couponCode !== undefined) {
    const code = input.couponCode?.trim().toUpperCase() || null;
    if (code && !/^[A-Z0-9_-]{3,32}$/.test(code)) throw invalid('invalid coupon code');
    patch.couponCode = code;
  }
  if (Object.keys(patch).length === 0) return cart;
  const [row] = await db
    .update(schema.carts)
    .set({ ...patch, updatedAt: sql`now()` })
    .where(sql`${schema.carts.id} = ${cart.id}`)
    .returning();
  return row!;
}

/**
 * At sign-in: move a guest cart into the user's cart. Identical lines add up (capped at 99); the
 * user's own coupon and options win, else the guest's carry over. Idempotent.
 */
export async function mergeGuestCart(
  db: Database,
  guestToken: string,
  userId: string,
): Promise<{ merged: number }> {
  return db.transaction(async (tx) => {
    const [guest] = await tx
      .select()
      .from(schema.carts)
      .where(
        sql`${schema.carts.guestToken} = ${guestToken} and ${schema.carts.userId} is null and ${schema.carts.status} = 'active'`,
      )
      .for('update');
    if (!guest) return { merged: 0 };
    const [mine] = await tx
      .select()
      .from(schema.carts)
      .where(sql`${schema.carts.userId} = ${userId} and ${schema.carts.status} = 'active'`)
      .for('update');
    if (!mine) {
      // Adopt the guest cart as is.
      await tx
        .update(schema.carts)
        .set({ userId, guestToken: null, updatedAt: sql`now()` })
        .where(sql`${schema.carts.id} = ${guest.id}`);
      return { merged: await lineCount(tx, guest.id) };
    }
    const items = await cartItems(tx, guest.id);
    for (const i of items) {
      await upsertLine(tx, mine.id, {
        skuId: i.skuId,
        quantity: i.quantity,
        fulfilment: i.fulfilment,
        pickupLocationId: i.pickupLocationId,
        deselected: i.deselectedComponentIds,
        openBox: i.openBox,
        seenPricePaise: i.lastSeenPricePaise,
        personalisation: i.personalisation,
      });
    }
    await tx
      .update(schema.carts)
      .set({
        couponCode: mine.couponCode ?? guest.couponCode,
        pincode: mine.pincode ?? guest.pincode,
        city: mine.city ?? guest.city,
        shipTogether: mine.shipTogether || guest.shipTogether,
        updatedAt: sql`now()`,
      })
      .where(sql`${schema.carts.id} = ${mine.id}`);
    await tx
      .update(schema.carts)
      .set({ status: 'merged', updatedAt: sql`now()` })
      .where(sql`${schema.carts.id} = ${guest.id}`);
    return { merged: items.length };
  });
}

/** Lines removed after an order is placed from the cart (the cart itself becomes converted). */
export async function convertCart(tx: Tx, cartId: string) {
  await tx
    .update(schema.carts)
    .set({ status: 'converted', updatedAt: sql`now()` })
    .where(sql`${schema.carts.id} = ${cartId} and ${schema.carts.status} = 'active'`);
}

export * from './view';
export * from './switch';
