import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { citext, id, pincodeType, timestamps, tstz } from './_helpers';
import { cartFulfilment, cartStatus } from './enums';
import { skus } from './catalog';
import { profiles } from './identity';
import { locations } from './locations';

export const carts = pgTable(
  'carts',
  {
    id: id(),
    status: cartStatus('status').notNull().default('active'),
    userId: uuid('user_id').references(() => profiles.id, { onDelete: 'cascade' }),
    guestToken: text('guest_token').unique(),
    pincode: pincodeType('pincode'),
    city: text('city'),
    shipTogether: boolean('ship_together').notNull().default(false),
    couponCode: citext('coupon_code'),
    /** Last abandoned-cart reminder (D-157); another is sent only after the cart changes. */
    remindedAt: tstz('reminded_at'),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('carts_one_active_per_user')
      .on(t.userId)
      .where(sql`${t.status} = 'active' and ${t.userId} is not null`),
    check('carts_owner', sql`${t.userId} is not null or ${t.guestToken} is not null`),
  ],
);

export const cartItems = pgTable(
  'cart_items',
  {
    id: id(),
    cartId: uuid('cart_id')
      .notNull()
      .references(() => carts.id, { onDelete: 'cascade' }),
    skuId: uuid('sku_id')
      .notNull()
      .references(() => skus.id),
    quantity: integer('quantity').notNull(),
    fulfilment: cartFulfilment('fulfilment').notNull().default('delivery'),
    pickupLocationId: uuid('pickup_location_id').references(() => locations.id),
    deselectedComponentIds: uuid('deselected_component_ids')
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    openBox: boolean('open_box'),
    lastSeenPricePaise: integer('last_seen_price_paise'),
    unserviceable: boolean('unserviceable').notNull().default(false),
    /** Text for a personalised product, e.g. the child's name on labels. */
    personalisation: text('personalisation'),
    ...timestamps(),
  },
  (t) => [
    index('cart_items_cart_idx').on(t.cartId),
    uniqueIndex('cart_items_line_unique').on(
      t.cartId,
      t.skuId,
      t.fulfilment,
      sql`coalesce(${t.pickupLocationId}, '00000000-0000-0000-0000-000000000000'::uuid)`,
      t.deselectedComponentIds,
    ),
    check('cart_items_qty', sql`${t.quantity} between 1 and 99`),
    check(
      'cart_items_pickup_location',
      sql`(${t.fulfilment} = 'pickup') = (${t.pickupLocationId} is not null)`,
    ),
  ],
);
