import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  pgTable,
  smallint,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { id, timestamps, tstz } from './_helpers';
import { brands, products, skus } from './catalog';
import { profiles, studentProfiles } from './identity';
import { locations } from './locations';
import { orderItems, orders } from './orders';

/**
 * Purchase orders to suppliers (D-178): drafted from a store's reorder needs, one per supplier,
 * then sent and received against (each receipt is a `purchase_receipts` row with `po_id`).
 * Status: draft → sent → partly_received → received; draft or sent → cancelled.
 */
export const purchaseOrders = pgTable(
  'purchase_orders',
  {
    id: id(),
    poNo: text('po_no').notNull().unique(),
    locationId: uuid('location_id')
      .notNull()
      .references(() => locations.id),
    brandId: uuid('brand_id').references(() => brands.id, { onDelete: 'set null' }),
    supplierName: text('supplier_name').notNull(),
    supplierEmail: text('supplier_email'),
    supplierPhone: text('supplier_phone'),
    supplierGstin: text('supplier_gstin'),
    status: text('status').notNull().default('draft'),
    /** Expected delivery date (sent + the supplier's lead time unless changed). */
    expectedOn: date('expected_on'),
    notes: text('notes').notNull().default(''),
    createdBy: uuid('created_by').references(() => profiles.id, { onDelete: 'set null' }),
    sentBy: uuid('sent_by').references(() => profiles.id, { onDelete: 'set null' }),
    sentAt: tstz('sent_at'),
    /** First goods received against it. */
    firstReceivedAt: tstz('first_received_at'),
    closedAt: tstz('closed_at'),
    ...timestamps(),
  },
  (t) => [
    index('purchase_orders_location_idx').on(t.locationId, t.status),
    index('purchase_orders_brand_idx').on(t.brandId),
    check(
      'purchase_orders_status',
      sql`${t.status} in ('draft', 'sent', 'partly_received', 'received', 'cancelled')`,
    ),
  ],
);

export const purchaseOrderItems = pgTable(
  'purchase_order_items',
  {
    id: id(),
    poId: uuid('po_id')
      .notNull()
      .references(() => purchaseOrders.id, { onDelete: 'cascade' }),
    skuId: uuid('sku_id')
      .notNull()
      .references(() => skus.id),
    quantity: integer('quantity').notNull(),
    receivedQty: integer('received_qty').notNull().default(0),
    unitCostPaise: integer('unit_cost_paise').notNull().default(0),
  },
  (t) => [
    uniqueIndex('purchase_order_items_unique').on(t.poId, t.skuId),
    check('purchase_order_items_qty', sql`${t.quantity} between 1 and 100000`),
    check('purchase_order_items_received', sql`${t.receivedQty} >= 0`),
    check('purchase_order_items_cost', sql`${t.unitCostPaise} >= 0`),
  ],
);

/**
 * Stock write-offs (D-179): damaged, lost, expired or obsolete stock. Staff ask; a store manager
 * or admin approves, which writes the `damage` ledger row. Managers' own write-offs are approved
 * at once. The unit cost is the weighted-average cost when approved.
 */
export const stockWriteOffs = pgTable(
  'stock_write_offs',
  {
    id: id(),
    locationId: uuid('location_id')
      .notNull()
      .references(() => locations.id),
    skuId: uuid('sku_id')
      .notNull()
      .references(() => skus.id),
    quantity: integer('quantity').notNull(),
    reason: text('reason').notNull(),
    note: text('note').notNull().default(''),
    status: text('status').notNull().default('pending'),
    unitCostPaise: integer('unit_cost_paise'),
    requestedBy: uuid('requested_by').references(() => profiles.id, { onDelete: 'set null' }),
    decidedBy: uuid('decided_by').references(() => profiles.id, { onDelete: 'set null' }),
    decidedAt: tstz('decided_at'),
    decisionNote: text('decision_note'),
    ...timestamps(),
  },
  (t) => [
    index('stock_write_offs_location_idx').on(t.locationId, t.status, t.createdAt),
    check('stock_write_offs_qty', sql`${t.quantity} between 1 and 100000`),
    check(
      'stock_write_offs_reason',
      sql`${t.reason} in ('damaged', 'lost', 'expired', 'obsolete', 'other')`,
    ),
    check('stock_write_offs_status', sql`${t.status} in ('pending', 'approved', 'rejected')`),
  ],
);

/**
 * Institution accounts (D-180): a school or coaching centre that buys in bulk. Admins set the
 * credit limit and days for orders paid later ("on account").
 */
export const institutionAccounts = pgTable(
  'institution_accounts',
  {
    userId: uuid('user_id')
      .primaryKey()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    gstin: text('gstin'),
    billingAddress: text('billing_address'),
    creditLimitPaise: integer('credit_limit_paise').notNull().default(0),
    creditDays: smallint('credit_days').notNull().default(30),
    ...timestamps(),
  },
  (t) => [
    check('institution_accounts_limit', sql`${t.creditLimitPaise} >= 0`),
    check('institution_accounts_days', sql`${t.creditDays} between 0 and 180`),
  ],
);

/**
 * Bulk quotes (D-180): requested → quoted → accepted (an order is placed) or declined /
 * expired / cancelled. Quoted prices are GST-inclusive per unit; the order is priced by the
 * pricing engine with them as the line prices and no offers or coupons.
 */
export const bulkQuotes = pgTable(
  'bulk_quotes',
  {
    id: id(),
    quoteNo: text('quote_no').notNull().unique(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id),
    institutionName: text('institution_name').notNull(),
    gstin: text('gstin'),
    contactName: text('contact_name').notNull(),
    phone: text('phone').notNull(),
    email: text('email'),
    /** The store that packs it; the institution collects it there. */
    locationId: uuid('location_id').references(() => locations.id),
    neededBy: date('needed_by'),
    message: text('message').notNull().default(''),
    status: text('status').notNull().default('requested'),
    validUntil: date('valid_until'),
    adminNote: text('admin_note').notNull().default(''),
    /** Paying later on the institution's credit (else pay online before packing). */
    onAccount: boolean('on_account').notNull().default(false),
    quotedBy: uuid('quoted_by').references(() => profiles.id, { onDelete: 'set null' }),
    quotedAt: tstz('quoted_at'),
    orderId: uuid('order_id').references(() => orders.id),
    acceptedAt: tstz('accepted_at'),
    /** On account: when payment is due, and what was received (bank transfer or cheque). */
    dueOn: date('due_on'),
    paidPaise: integer('paid_paise').notNull().default(0),
    ...timestamps(),
  },
  (t) => [
    index('bulk_quotes_user_idx').on(t.userId, t.createdAt),
    index('bulk_quotes_status_idx').on(t.status, t.createdAt),
    check(
      'bulk_quotes_status',
      sql`${t.status} in ('requested', 'quoted', 'accepted', 'declined', 'expired', 'cancelled')`,
    ),
    check('bulk_quotes_paid', sql`${t.paidPaise} >= 0`),
  ],
);

export const bulkQuoteItems = pgTable(
  'bulk_quote_items',
  {
    id: id(),
    quoteId: uuid('quote_id')
      .notNull()
      .references(() => bulkQuotes.id, { onDelete: 'cascade' }),
    skuId: uuid('sku_id')
      .notNull()
      .references(() => skus.id),
    quantity: integer('quantity').notNull(),
    /** GST-inclusive price of one unit, set by an admin when quoting. */
    unitPricePaise: integer('unit_price_paise'),
    sort: integer('sort').notNull().default(0),
  },
  (t) => [
    uniqueIndex('bulk_quote_items_unique').on(t.quoteId, t.skuId),
    check('bulk_quote_items_qty', sql`${t.quantity} between 1 and 10000`),
    check('bulk_quote_items_price', sql`${t.unitPricePaise} is null or ${t.unitPricePaise} >= 0`),
  ],
);

/**
 * Wishlists (D-181): saved products, optionally for one child. Shared by a code per
 * (parent, child) list; family open `/w/<code>` and buy into their own cart.
 */
export const wishlistItems = pgTable(
  'wishlist_items',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    studentProfileId: uuid('student_profile_id').references(() => studentProfiles.id, {
      onDelete: 'cascade',
    }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    /** The offer campaign last sent in a "now on offer" message, so each offer nudges once. */
    nudgedCampaignId: uuid('nudged_campaign_id'),
    nudgedAt: tstz('nudged_at'),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('wishlist_items_unique').on(
      t.userId,
      t.productId,
      sql`coalesce(${t.studentProfileId}, '00000000-0000-0000-0000-000000000000'::uuid)`,
    ),
    index('wishlist_items_product_idx').on(t.productId),
  ],
);

export const wishlistShares = pgTable(
  'wishlist_shares',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    studentProfileId: uuid('student_profile_id').references(() => studentProfiles.id, {
      onDelete: 'cascade',
    }),
    code: text('code').notNull().unique(),
    opens: integer('opens').notNull().default(0),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('wishlist_shares_list').on(
      t.userId,
      sql`coalesce(${t.studentProfileId}, '00000000-0000-0000-0000-000000000000'::uuid)`,
    ),
  ],
);

/**
 * Ratings and reviews (D-182): one per customer per product, only after an item of it was
 * delivered to them; shown once a moderator approves it.
 */
export const productReviews = pgTable(
  'product_reviews',
  {
    id: id(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    orderItemId: uuid('order_item_id').references(() => orderItems.id, { onDelete: 'set null' }),
    rating: smallint('rating').notNull(),
    title: text('title').notNull().default(''),
    body: text('body').notNull().default(''),
    /** First name and initial, fixed when written. */
    authorName: text('author_name').notNull(),
    status: text('status').notNull().default('pending'),
    moderatedBy: uuid('moderated_by').references(() => profiles.id, { onDelete: 'set null' }),
    moderatedAt: tstz('moderated_at'),
    rejectReason: text('reject_reason'),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('product_reviews_unique').on(t.productId, t.userId),
    index('product_reviews_product_idx').on(t.productId, t.status, t.createdAt),
    index('product_reviews_status_idx').on(t.status, t.createdAt),
    check('product_reviews_rating', sql`${t.rating} between 1 and 5`),
    check('product_reviews_status', sql`${t.status} in ('pending', 'approved', 'rejected')`),
    check('product_reviews_title', sql`length(${t.title}) <= 120`),
    check('product_reviews_body', sql`length(${t.body}) <= 2000`),
  ],
);
