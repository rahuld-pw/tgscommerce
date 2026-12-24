import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  date,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { createdAt, id, timestamps, tstz } from './_helpers';
import {
  actorType,
  movementType,
  reservationStatus,
  stockCountStatus,
  transferReason,
  transferStatus,
} from './enums';
import { skus } from './catalog';
import { profiles } from './identity';
import { locations } from './locations';

export const inventoryLevels = pgTable(
  'inventory_levels',
  {
    skuId: uuid('sku_id')
      .notNull()
      .references(() => skus.id),
    locationId: uuid('location_id')
      .notNull()
      .references(() => locations.id),
    onHand: integer('on_hand').notNull().default(0),
    reserved: integer('reserved').notNull().default(0),
    available: integer('available').generatedAlwaysAs(sql`on_hand - reserved`),
    inTransitIn: integer('in_transit_in').notNull().default(0),
    reorderLevel: integer('reorder_level').notNull().default(0),
    version: bigint('version', { mode: 'number' }).notNull().default(0),
    ...timestamps(),
  },
  (t) => [
    primaryKey({ columns: [t.skuId, t.locationId] }),
    index('inventory_levels_location_idx').on(t.locationId),
    // Low-stock lookups (PLAN §B.5).
    index('inventory_levels_low_idx')
      .on(t.locationId)
      .where(sql`${t.onHand} - ${t.reserved} <= ${t.reorderLevel} and ${t.reorderLevel} > 0`),
    check(
      'inventory_levels_non_negative',
      sql`${t.onHand} >= 0 and ${t.reserved} >= 0 and ${t.inTransitIn} >= 0`,
    ),
    check('inventory_levels_reserved_le_on_hand', sql`${t.reserved} <= ${t.onHand}`),
  ],
);

/** Append-only stock ledger. UPDATE/DELETE are blocked by trigger (migration 0002). */
export const inventoryMovements = pgTable(
  'inventory_movements',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    skuId: uuid('sku_id')
      .notNull()
      .references(() => skus.id),
    locationId: uuid('location_id')
      .notNull()
      .references(() => locations.id),
    type: movementType('type').notNull(),
    qtyOnHandDelta: integer('qty_on_hand_delta').notNull().default(0),
    qtyReservedDelta: integer('qty_reserved_delta').notNull().default(0),
    refType: text('ref_type').notNull(),
    refId: uuid('ref_id'),
    reason: text('reason'),
    actorType: actorType('actor_type').notNull(),
    actorId: uuid('actor_id'),
    createdAt: createdAt(),
  },
  (t) => [
    index('inventory_movements_sku_loc_idx').on(t.skuId, t.locationId, t.id),
    index('inventory_movements_loc_idx').on(t.locationId, t.id),
    index('inventory_movements_ref_idx').on(t.refType, t.refId),
    index('inventory_movements_created_idx').on(t.createdAt),
  ],
);

export const stockReservations = pgTable(
  'stock_reservations',
  {
    id: id(),
    checkoutSessionId: uuid('checkout_session_id').notNull(),
    skuId: uuid('sku_id')
      .notNull()
      .references(() => skus.id),
    locationId: uuid('location_id')
      .notNull()
      .references(() => locations.id),
    quantity: integer('quantity').notNull(),
    status: reservationStatus('status').notNull().default('active'),
    expiresAt: tstz('expires_at').notNull(),
    orderItemId: uuid('order_item_id'),
    ...timestamps(),
  },
  (t) => [
    index('stock_reservations_status_exp_idx').on(t.status, t.expiresAt),
    index('stock_reservations_checkout_idx').on(t.checkoutSessionId),
    check('stock_reservations_qty', sql`${t.quantity} > 0`),
  ],
);

export const skuLocationCosts = pgTable(
  'sku_location_costs',
  {
    skuId: uuid('sku_id')
      .notNull()
      .references(() => skus.id),
    locationId: uuid('location_id')
      .notNull()
      .references(() => locations.id),
    avgCostPaise: integer('avg_cost_paise').notNull().default(0),
    ...timestamps(),
  },
  (t) => [primaryKey({ columns: [t.skuId, t.locationId] })],
);

export const purchaseReceipts = pgTable(
  'purchase_receipts',
  {
    id: id(),
    locationId: uuid('location_id')
      .notNull()
      .references(() => locations.id),
    supplierName: text('supplier_name').notNull(),
    /** Received against a purchase order (D-178); no FK object here to avoid an import cycle. */
    poId: uuid('po_id'),
    invoiceNo: text('invoice_no'),
    invoiceDate: date('invoice_date'),
    receivedBy: uuid('received_by').references(() => profiles.id),
    notes: text('notes'),
    ...timestamps(),
  },
  (t) => [index('purchase_receipts_location_idx').on(t.locationId)],
);

export const purchaseReceiptItems = pgTable(
  'purchase_receipt_items',
  {
    id: id(),
    receiptId: uuid('receipt_id')
      .notNull()
      .references(() => purchaseReceipts.id, { onDelete: 'cascade' }),
    skuId: uuid('sku_id')
      .notNull()
      .references(() => skus.id),
    quantity: integer('quantity').notNull(),
    unitCostPaise: integer('unit_cost_paise').notNull().default(0),
  },
  (t) => [
    index('purchase_receipt_items_receipt_idx').on(t.receiptId),
    check('purchase_receipt_items_qty', sql`${t.quantity} > 0`),
  ],
);

export const stockTransfers = pgTable(
  'stock_transfers',
  {
    id: id(),
    transferNo: text('transfer_no').notNull().unique(),
    fromLocationId: uuid('from_location_id')
      .notNull()
      .references(() => locations.id),
    toLocationId: uuid('to_location_id')
      .notNull()
      .references(() => locations.id),
    status: transferStatus('status').notNull().default('requested'),
    reason: transferReason('reason').notNull().default('replenishment'),
    orderId: uuid('order_id'),
    requestedBy: uuid('requested_by').references(() => profiles.id),
    approvedBy: uuid('approved_by').references(() => profiles.id),
    dispatchedAt: tstz('dispatched_at'),
    receivedAt: tstz('received_at'),
    notes: text('notes'),
    ...timestamps(),
  },
  (t) => [
    index('stock_transfers_from_idx').on(t.fromLocationId, t.status),
    index('stock_transfers_to_idx').on(t.toLocationId, t.status),
    check('stock_transfers_distinct', sql`${t.fromLocationId} <> ${t.toLocationId}`),
  ],
);

export const stockTransferItems = pgTable(
  'stock_transfer_items',
  {
    id: id(),
    transferId: uuid('transfer_id')
      .notNull()
      .references(() => stockTransfers.id, { onDelete: 'cascade' }),
    skuId: uuid('sku_id')
      .notNull()
      .references(() => skus.id),
    qtyRequested: integer('qty_requested').notNull(),
    qtyDispatched: integer('qty_dispatched'),
    qtyReceived: integer('qty_received'),
    discrepancyNote: text('discrepancy_note'),
  },
  (t) => [
    uniqueIndex('stock_transfer_items_sku_uq').on(t.transferId, t.skuId),
    check('stock_transfer_items_qty', sql`${t.qtyRequested} > 0`),
  ],
);

export const stockCounts = pgTable(
  'stock_counts',
  {
    id: id(),
    locationId: uuid('location_id')
      .notNull()
      .references(() => locations.id),
    status: stockCountStatus('status').notNull().default('draft'),
    scopeNote: text('scope_note'),
    countedBy: uuid('counted_by').references(() => profiles.id),
    approvedBy: uuid('approved_by').references(() => profiles.id),
    submittedAt: tstz('submitted_at'),
    approvedAt: tstz('approved_at'),
    ...timestamps(),
  },
  (t) => [index('stock_counts_location_idx').on(t.locationId, t.status)],
);

export const stockCountItems = pgTable(
  'stock_count_items',
  {
    id: id(),
    countId: uuid('count_id')
      .notNull()
      .references(() => stockCounts.id, { onDelete: 'cascade' }),
    skuId: uuid('sku_id')
      .notNull()
      .references(() => skus.id),
    systemQty: integer('system_qty').notNull(),
    countedQty: integer('counted_qty'),
    variance: integer('variance').generatedAlwaysAs(sql`counted_qty - system_qty`),
  },
  (t) => [
    uniqueIndex('stock_count_items_sku_uq').on(t.countId, t.skuId),
    check('stock_count_items_counted', sql`${t.countedQty} is null or ${t.countedQty} >= 0`),
  ],
);

export const kitAssemblies = pgTable(
  'kit_assemblies',
  {
    id: id(),
    kitSkuId: uuid('kit_sku_id')
      .notNull()
      .references(() => skus.id),
    locationId: uuid('location_id')
      .notNull()
      .references(() => locations.id),
    /** Positive = assemble, negative = disassemble. */
    quantity: integer('quantity').notNull(),
    actorId: uuid('actor_id').references(() => profiles.id),
    createdAt: createdAt(),
  },
  (t) => [
    check('kit_assemblies_qty', sql`${t.quantity} <> 0`),
    index('kit_assemblies_location_idx').on(t.locationId, t.createdAt),
  ],
);
