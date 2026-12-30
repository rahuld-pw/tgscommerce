import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { createdAt, id, pincodeType, timestamps, tstz } from './_helpers';
import {
  actorType,
  checkoutStatus,
  codeKind,
  fulfilmentMode,
  itemCondition,
  openBoxResult,
  orderStatus,
  paymentMode,
  paymentStatus,
  refundStatus,
  returnSource,
  returnStatus,
  shipmentStatus,
  shippingProvider,
} from './enums';
import { carts } from './cart';
import { skus } from './catalog';
import { coupons } from './pricing';
import { profiles } from './identity';
import { locations, schools } from './locations';
import { stockTransfers } from './inventory';

/** Server-side checkout intent. The order is created only after verified payment (DECISIONS D-001). */
export const checkoutSessions = pgTable(
  'checkout_sessions',
  {
    id: id(),
    cartId: uuid('cart_id')
      .notNull()
      .references(() => carts.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id),
    status: checkoutStatus('status').notNull().default('open'),
    pricingSnapshot: jsonb('pricing_snapshot').notNull(),
    allocationPlan: jsonb('allocation_plan').notNull(),
    addressSnapshot: jsonb('address_snapshot'),
    totalPaise: integer('total_paise').notNull(),
    providerOrderId: text('provider_order_id').unique(),
    paymentMode: paymentMode('payment_mode').notNull().default('prepaid'),
    expiresAt: tstz('expires_at').notNull(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    /** Gift card / credit note used as part payment (D-158); the rest is paid online. */
    creditId: uuid('credit_id').references((): AnyPgColumn => storeCredits.id),
    creditPaise: integer('credit_paise').notNull().default(0),
    ...timestamps(),
  },
  (t) => [
    index('checkout_sessions_user_idx').on(t.userId),
    check(
      'checkout_sessions_credit',
      sql`${t.creditPaise} >= 0 and ${t.creditPaise} <= ${t.totalPaise}`,
    ),
    index('checkout_sessions_status_idx').on(t.status, t.expiresAt),
  ],
);

export const orders = pgTable(
  'orders',
  {
    id: id(),
    orderNo: text('order_no').notNull().unique(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id),
    checkoutSessionId: uuid('checkout_session_id')
      .notNull()
      .unique()
      .references(() => checkoutSessions.id),
    status: orderStatus('status').notNull().default('placed'),
    pincode: pincodeType('pincode'),
    shipTogether: boolean('ship_together').notNull().default(false),
    addressSnapshot: jsonb('address_snapshot'),
    subtotalMrpPaise: integer('subtotal_mrp_paise').notNull(),
    subtotalPaise: integer('subtotal_paise').notNull(),
    offerDiscountPaise: integer('offer_discount_paise').notNull().default(0),
    couponDiscountPaise: integer('coupon_discount_paise').notNull().default(0),
    shippingPaise: integer('shipping_paise').notNull().default(0),
    taxPaise: integer('tax_paise').notNull().default(0),
    totalPaise: integer('total_paise').notNull(),
    couponId: uuid('coupon_id').references(() => coupons.id),
    paymentMode: paymentMode('payment_mode').notNull().default('prepaid'),
    /** Where the order came from: the shop (`online`) or a store counter sale (`counter`, D-173). */
    channel: text('channel').notNull().default('online'),
    placedAt: tstz('placed_at').notNull().defaultNow(),
    cancelledAt: tstz('cancelled_at'),
    cancelReason: text('cancel_reason'),
    ...timestamps(),
  },
  (t) => [
    index('orders_user_placed_idx').on(t.userId, t.placedAt.desc()),
    index('orders_status_idx').on(t.status, t.placedAt),
    check('orders_channel', sql`${t.channel} in ('online', 'counter')`),
    index('orders_placed_idx').on(t.placedAt),
    index('orders_coupon_idx')
      .on(t.couponId)
      .where(sql`${t.couponId} is not null`),
  ],
);

export const orderItems = pgTable(
  'order_items',
  {
    id: id(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    skuId: uuid('sku_id')
      .notNull()
      .references(() => skus.id),
    productName: text('product_name').notNull(),
    skuTitle: text('sku_title').notNull(),
    isKit: boolean('is_kit').notNull().default(false),
    kitComponentsSnapshot: jsonb('kit_components_snapshot'),
    quantity: integer('quantity').notNull(),
    mrpPaise: integer('mrp_paise').notNull(),
    unitPricePaise: integer('unit_price_paise').notNull(),
    offerTierId: uuid('offer_tier_id'),
    offerDiscountPaise: integer('offer_discount_paise').notNull().default(0),
    couponDiscountPaise: integer('coupon_discount_paise').notNull().default(0),
    shippingAllocPaise: integer('shipping_alloc_paise').notNull().default(0),
    lineTotalPaise: integer('line_total_paise').notNull(),
    personalisation: text('personalisation'),
    taxablePaise: integer('taxable_paise').notNull(),
    gstRateBp: integer('gst_rate_bp').notNull(),
    cgstPaise: integer('cgst_paise').notNull().default(0),
    sgstPaise: integer('sgst_paise').notNull().default(0),
    igstPaise: integer('igst_paise').notNull().default(0),
    /** Snapshot of the product's HSN; null when it had none (D-184). */
    hsnCode: text('hsn_code'),
    fulfilmentMode: fulfilmentMode('fulfilment_mode').notNull(),
    priceSnapshot: jsonb('price_snapshot').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index('order_items_order_idx').on(t.orderId),
    index('order_items_sku_idx').on(t.skuId),
    check('order_items_qty', sql`${t.quantity} > 0`),
  ],
);

export const shipments = pgTable(
  'shipments',
  {
    id: id(),
    shipmentNo: text('shipment_no').notNull().unique(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    locationId: uuid('location_id')
      .notNull()
      .references(() => locations.id),
    mode: fulfilmentMode('mode').notNull(),
    status: shipmentStatus('status').notNull().default('confirmed'),
    consolidationTransferId: uuid('consolidation_transfer_id').references(() => stockTransfers.id),
    openBox: boolean('open_box').notNull().default(false),
    etaMinDate: date('eta_min_date'),
    etaMaxDate: date('eta_max_date'),
    agentId: uuid('agent_id').references(() => profiles.id),
    pickupWindow: jsonb('pickup_window'),
    pickupExpiresAt: tstz('pickup_expires_at'),
    provider: shippingProvider('provider'),
    /** Provider order id (Shiprocket needs it to cancel). */
    providerOrderId: text('provider_order_id'),
    providerShipmentId: text('provider_shipment_id'),
    awb: text('awb'),
    courierName: text('courier_name'),
    /** Set while a courier booking call is in flight, so two clicks book once (D-079). */
    courierBookingAt: tstz('courier_booking_at'),
    pickupScheduledFor: date('pickup_scheduled_for'),
    /** Courier NDR: the reason of the latest failed attempt and what we told the courier. */
    ndrReason: text('ndr_reason'),
    ndrAction: text('ndr_action'),
    trackingUrl: text('tracking_url'),
    labelKey: text('label_key'),
    packedAt: tstz('packed_at'),
    shippedAt: tstz('shipped_at'),
    deliveredAt: tstz('delivered_at'),
    deliveredBy: uuid('delivered_by').references(() => profiles.id),
    /** Own delivery: failed attempts so far and the date the customer asked for (D-071). */
    deliveryAttempts: integer('delivery_attempts').notNull().default(0),
    rescheduledFor: date('rescheduled_for'),
    /** Booked pickup slot start (D-129). */
    pickupSlotAt: tstz('pickup_slot_at'),
    /** Booked delivery window (D-165), own delivery only. */
    deliverySlotStart: tstz('delivery_slot_start'),
    deliverySlotEnd: tstz('delivery_slot_end'),
    cancelledAt: tstz('cancelled_at'),
    lastTrackingSyncAt: tstz('last_tracking_sync_at'),
    version: bigint('version', { mode: 'number' }).notNull().default(0),
    ...timestamps(),
  },
  (t) => [
    index('shipments_location_status_idx').on(t.locationId, t.status),
    index('shipments_order_idx').on(t.orderId),
    index('shipments_consolidation_idx')
      .on(t.consolidationTransferId)
      .where(sql`${t.consolidationTransferId} is not null`),
    index('shipments_agent_status_idx').on(t.agentId, t.status),
    index('shipments_awb_idx').on(t.provider, t.awb),
    index('shipments_active_courier_idx')
      .on(t.status)
      .where(
        sql`${t.status} in ('picked_up_by_courier','in_transit','out_for_delivery','ndr','rto_initiated')`,
      ),
  ],
);

/**
 * Live tracking (D-205): the delivery person's latest position for an own-delivery shipment
 * while it is out for delivery. One row per shipment, overwritten; deleted when the shipment
 * leaves out_for_delivery. Written and read only by the server.
 */
export const deliveryPositions = pgTable('delivery_positions', {
  shipmentId: uuid('shipment_id')
    .primaryKey()
    .references(() => shipments.id, { onDelete: 'cascade' }),
  agentId: uuid('agent_id')
    .notNull()
    .references(() => profiles.id, { onDelete: 'cascade' }),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  accuracyM: integer('accuracy_m'),
  recordedAt: tstz('recorded_at').notNull(),
  updatedAt: tstz('updated_at').notNull().defaultNow(),
});

export const shipmentItems = pgTable(
  'shipment_items',
  {
    id: id(),
    shipmentId: uuid('shipment_id')
      .notNull()
      .references(() => shipments.id, { onDelete: 'cascade' }),
    orderItemId: uuid('order_item_id')
      .notNull()
      .references(() => orderItems.id),
    /** For kits: one row per component, to drive picking and stock. */
    componentSkuId: uuid('component_sku_id').references(() => skus.id),
    quantity: integer('quantity').notNull(),
    /** Where this item's stock comes from (differs from the shipment's location for ship-together). */
    sourceLocationId: uuid('source_location_id').references(() => locations.id),
    /**
     * Units currently reserved for this item at the shipment's location (D-067). Equals quantity
     * once consolidation transfers arrive; 0 after the stock is committed or released.
     */
    heldQty: integer('held_qty').notNull().default(0),
    openBoxResult: openBoxResult('open_box_result').notNull().default('pending'),
    rejectReason: text('reject_reason'),
    rejectPhotoKey: text('reject_photo_key'),
  },
  (t) => [
    index('shipment_items_shipment_idx').on(t.shipmentId),
    index('shipment_items_order_item_idx').on(t.orderItemId),
    check('shipment_items_qty', sql`${t.quantity} > 0`),
    check('shipment_items_held', sql`${t.heldQty} >= 0 and ${t.heldQty} <= ${t.quantity}`),
  ],
);

/** Append-only record of every shipment transition. */
export const shipmentEvents = pgTable(
  'shipment_events',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    shipmentId: uuid('shipment_id')
      .notNull()
      .references(() => shipments.id, { onDelete: 'cascade' }),
    fromStatus: shipmentStatus('from_status'),
    toStatus: shipmentStatus('to_status').notNull(),
    actorType: actorType('actor_type').notNull(),
    actorId: uuid('actor_id'),
    reason: text('reason'),
    meta: jsonb('meta').notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [index('shipment_events_shipment_idx').on(t.shipmentId, t.id)],
);

export const shipmentTrackingEvents = pgTable(
  'shipment_tracking_events',
  {
    id: id(),
    shipmentId: uuid('shipment_id')
      .notNull()
      .references(() => shipments.id, { onDelete: 'cascade' }),
    provider: shippingProvider('provider').notNull(),
    providerStatus: text('provider_status').notNull(),
    mappedStatus: shipmentStatus('mapped_status'),
    locationText: text('location_text'),
    eventAt: tstz('event_at').notNull(),
    raw: jsonb('raw').notNull(),
    dedupeKey: text('dedupe_key').notNull().unique(),
    createdAt: createdAt(),
  },
  (t) => [index('shipment_tracking_events_shipment_idx').on(t.shipmentId, t.eventAt)],
);

/** Pickup codes and delivery OTPs. Only an HMAC of the code is stored (DECISIONS D-008). */
export const verificationCodes = pgTable(
  'verification_codes',
  {
    id: id(),
    shipmentId: uuid('shipment_id')
      .notNull()
      .references(() => shipments.id, { onDelete: 'cascade' }),
    kind: codeKind('kind').notNull(),
    codeHash: text('code_hash').notNull(),
    hint: text('hint').notNull(),
    /**
     * Pickup codes only: the code encrypted (AES-256-GCM, key derived from CODE_PEPPER) so the
     * customer can see it again on the order page (DECISIONS D-058). Staff verify against code_hash.
     */
    codeCipher: text('code_cipher'),
    expiresAt: tstz('expires_at'),
    attempts: integer('attempts').notNull().default(0),
    lockedUntil: tstz('locked_until'),
    consumedAt: tstz('consumed_at'),
    consumedBy: uuid('consumed_by').references(() => profiles.id),
    sendCount: integer('send_count').notNull().default(0),
    lastSentAt: tstz('last_sent_at'),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('verification_codes_one_live')
      .on(t.shipmentId, t.kind)
      .where(sql`${t.consumedAt} is null`),
  ],
);

export const verificationAttempts = pgTable(
  'verification_attempts',
  {
    id: id(),
    verificationCodeId: uuid('verification_code_id')
      .notNull()
      .references(() => verificationCodes.id, { onDelete: 'cascade' }),
    actorId: uuid('actor_id'),
    success: boolean('success').notNull(),
    ip: text('ip'),
    createdAt: createdAt(),
  },
  (t) => [
    index('verification_attempts_code_idx').on(t.verificationCodeId),
    index('verification_attempts_created_idx').on(t.createdAt),
  ],
);

export const deliveryProofs = pgTable(
  'delivery_proofs',
  {
    id: id(),
    shipmentId: uuid('shipment_id')
      .notNull()
      .references(() => shipments.id, { onDelete: 'cascade' }),
    agentId: uuid('agent_id').references(() => profiles.id),
    lat: doublePrecision('lat'),
    lng: doublePrecision('lng'),
    photoKeys: text('photo_keys')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    otpVerified: boolean('otp_verified').notNull().default(false),
    fallbackReason: text('fallback_reason'),
    fallbackAuthorizedBy: uuid('fallback_authorized_by').references(() => profiles.id),
    createdAt: createdAt(),
  },
  (t) => [index('delivery_proofs_shipment_idx').on(t.shipmentId)],
);

export const payments = pgTable(
  'payments',
  {
    id: id(),
    checkoutSessionId: uuid('checkout_session_id')
      .notNull()
      .references(() => checkoutSessions.id),
    orderId: uuid('order_id').references(() => orders.id),
    provider: text('provider').notNull().default('razorpay'),
    providerOrderId: text('provider_order_id').notNull(),
    providerPaymentId: text('provider_payment_id').unique(),
    status: paymentStatus('status').notNull().default('created'),
    amountPaise: integer('amount_paise').notNull(),
    method: text('method'),
    capturedAt: tstz('captured_at'),
    raw: jsonb('raw'),
    ...timestamps(),
  },
  (t) => [
    index('payments_checkout_idx').on(t.checkoutSessionId),
    index('payments_order_idx').on(t.orderId),
  ],
);

/**
 * Payment links (D-156): pay a pay-at-store shipment online before collecting it, from a link
 * anyone holding it can open. The token is stored hashed (lookup) and AES-encrypted (to show or
 * send it again); notifications carry only the link id.
 */
export const paymentLinks = pgTable(
  'payment_links',
  {
    id: id(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    shipmentId: uuid('shipment_id')
      .notNull()
      .references(() => shipments.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    tokenCipher: text('token_cipher').notNull(),
    amountPaise: integer('amount_paise').notNull(),
    status: text('status').notNull().default('open'),
    provider: text('provider'),
    providerOrderId: text('provider_order_id').unique(),
    paymentId: uuid('payment_id').references(() => payments.id),
    expiresAt: tstz('expires_at').notNull(),
    paidAt: tstz('paid_at'),
    createdBy: uuid('created_by'),
    ...timestamps(),
  },
  (t) => [
    index('payment_links_shipment_idx').on(t.shipmentId, t.status),
    check('payment_links_status', sql`${t.status} in ('open', 'paid', 'cancelled')`),
    check('payment_links_amount', sql`${t.amountPaise} > 0`),
  ],
);

export const returns = pgTable(
  'returns',
  {
    id: id(),
    returnNo: text('return_no').notNull().unique(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id),
    shipmentId: uuid('shipment_id').references(() => shipments.id),
    source: returnSource('source').notNull(),
    status: returnStatus('status').notNull().default('requested'),
    reason: text('reason'),
    requestedBy: uuid('requested_by').references(() => profiles.id),
    approvedBy: uuid('approved_by').references(() => profiles.id),
    /** Staff note on rejection or receipt. */
    note: text('note'),
    refundPaise: integer('refund_paise').notNull().default(0),
    receivedAt: tstz('received_at'),
    receivedBy: uuid('received_by').references(() => profiles.id),
    ...timestamps(),
  },
  (t) => [
    index('returns_order_idx').on(t.orderId),
    index('returns_status_idx').on(t.status),
    index('returns_shipment_idx').on(t.shipmentId),
  ],
);

export const returnItems = pgTable(
  'return_items',
  {
    id: id(),
    returnId: uuid('return_id')
      .notNull()
      .references(() => returns.id, { onDelete: 'cascade' }),
    orderItemId: uuid('order_item_id')
      .notNull()
      .references(() => orderItems.id),
    /** Open-box rejections are per shipment item (kits: per component). */
    shipmentItemId: uuid('shipment_item_id').references(() => shipmentItems.id),
    /** Stock SKU coming back (a kit component, or the order item's SKU). */
    skuId: uuid('sku_id')
      .notNull()
      .references(() => skus.id),
    quantity: integer('quantity').notNull(),
    reason: text('reason'),
    refundPaise: integer('refund_paise').notNull().default(0),
    condition: itemCondition('condition'),
    photoKeys: text('photo_keys')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
  },
  (t) => [
    index('return_items_return_idx').on(t.returnId),
    index('return_items_order_item_idx').on(t.orderItemId),
    check('return_items_qty', sql`${t.quantity} > 0`),
  ],
);

export const refunds = pgTable(
  'refunds',
  {
    id: id(),
    /** Null for manual refunds (COD orders: paid back outside the gateway, D-070). */
    paymentId: uuid('payment_id').references(() => payments.id),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id),
    shipmentId: uuid('shipment_id').references(() => shipments.id),
    returnId: uuid('return_id').references(() => returns.id),
    method: text('method').notNull().default('provider'),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    nextAttemptAt: tstz('next_attempt_at'),
    processedAt: tstz('processed_at'),
    /** Above the refund approval limit: waits for a second admin (D-193). */
    heldForApproval: boolean('held_for_approval').notNull().default(false),
    amountPaise: integer('amount_paise').notNull(),
    status: refundStatus('status').notNull().default('pending'),
    providerRefundId: text('provider_refund_id').unique(),
    reason: text('reason').notNull(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    createdBy: uuid('created_by').references(() => profiles.id),
    ...timestamps(),
  },
  (t) => [
    index('refunds_order_idx').on(t.orderId),
    index('refunds_shipment_idx').on(t.shipmentId),
    index('refunds_retry_idx').on(t.status, t.nextAttemptAt),
    check('refunds_amount', sql`${t.amountPaise} > 0`),
    check('refunds_method', sql`${t.method} in ('provider', 'manual', 'credit')`),
  ],
);

export const invoices = pgTable(
  'invoices',
  {
    id: id(),
    invoiceNo: text('invoice_no').notNull().unique(),
    shipmentId: uuid('shipment_id')
      .notNull()
      .references(() => shipments.id),
    sellerLocationId: uuid('seller_location_id')
      .notNull()
      .references(() => locations.id),
    sellerGstin: text('seller_gstin'),
    buyerSnapshot: jsonb('buyer_snapshot').notNull(),
    placeOfSupplyState: text('place_of_supply_state').notNull(),
    totals: jsonb('totals').notNull(),
    pdfKey: text('pdf_key'),
    issuedAt: tstz('issued_at').notNull().defaultNow(),
    /** Set when the shipment moves to another seller before packing (D-072). */
    voidedAt: tstz('voided_at'),
    voidReason: text('void_reason'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('invoices_shipment_live_uq')
      .on(t.shipmentId)
      .where(sql`${t.voidedAt} is null`),
  ],
);

/** Per seller location per Indian financial year (e.g. fy = '26-27'). */
export const invoiceSequences = pgTable(
  'invoice_sequences',
  {
    locationId: uuid('location_id')
      .notNull()
      .references(() => locations.id),
    fy: text('fy').notNull(),
    lastNo: integer('last_no').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.locationId, t.fy] })],
);

/**
 * Gift cards and school credit notes (D-158): stored value spent at checkout. The code is kept
 * as an HMAC hash (lookup) and an AES copy (admins can show it again); `last4` is the hint.
 * A credit note may be tied to one customer and/or one school (then it pays only for that
 * school's products and kits). `balance_paise` is a cache of the ledger below.
 */
export const storeCredits = pgTable(
  'store_credits',
  {
    id: id(),
    kind: text('kind').notNull(),
    codeHash: text('code_hash').notNull().unique(),
    codeCipher: text('code_cipher').notNull(),
    last4: text('last4').notNull(),
    userId: uuid('user_id').references(() => profiles.id, { onDelete: 'set null' }),
    schoolId: uuid('school_id').references(() => schools.id),
    initialPaise: integer('initial_paise').notNull(),
    balancePaise: integer('balance_paise').notNull(),
    status: text('status').notNull().default('active'),
    expiresAt: tstz('expires_at'),
    note: text('note'),
    issuedBy: uuid('issued_by'),
    ...timestamps(),
  },
  (t) => [
    index('store_credits_user_idx').on(t.userId),
    check('store_credits_kind', sql`${t.kind} in ('gift_card', 'credit_note')`),
    check('store_credits_status', sql`${t.status} in ('active', 'void')`),
    check('store_credits_amounts', sql`${t.initialPaise} > 0 and ${t.balancePaise} >= 0`),
  ],
);

/** Append-only ledger of a credit: issue (+), hold at checkout (−), release (+), refund (+), void (−). */
export const storeCreditMoves = pgTable(
  'store_credit_moves',
  {
    id: id(),
    creditId: uuid('credit_id')
      .notNull()
      .references(() => storeCredits.id),
    kind: text('kind').notNull(),
    amountPaise: integer('amount_paise').notNull(),
    checkoutSessionId: uuid('checkout_session_id').references(() => checkoutSessions.id),
    orderId: uuid('order_id').references(() => orders.id),
    refundId: uuid('refund_id').references(() => refunds.id),
    createdBy: uuid('created_by'),
    note: text('note'),
    createdAt: tstz('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('store_credit_moves_credit_idx').on(t.creditId, t.createdAt),
    index('store_credit_moves_session_idx').on(t.checkoutSessionId),
    check(
      'store_credit_moves_kind',
      sql`${t.kind} in ('issue', 'hold', 'release', 'refund', 'void')`,
    ),
    check('store_credit_moves_amount', sql`${t.amountPaise} <> 0`),
  ],
);

/**
 * Daily payment check (D-161): one row per run. Compares our payments and refunds for one IST
 * day with what the payment provider recorded, and checks our own records add up. `issues` is a
 * list of `{kind, ref, orderNo?, ourPaise?, theirPaise?, note}`; `summary` holds the totals.
 */
export const paymentChecks = pgTable(
  'payment_checks',
  {
    id: id(),
    /** The IST calendar day checked. */
    checkDate: date('check_date').notNull(),
    status: text('status').notNull().default('running'),
    provider: text('provider'),
    /** False when the provider cannot list payments (fake, or keys missing): ours only. */
    providerChecked: boolean('provider_checked').notNull().default(false),
    summary: jsonb('summary').notNull().default({}),
    issues: jsonb('issues').notNull().default([]),
    issueCount: integer('issue_count').notNull().default(0),
    error: text('error'),
    triggeredBy: uuid('triggered_by').references(() => profiles.id, { onDelete: 'set null' }),
    finishedAt: tstz('finished_at'),
    ...timestamps(),
  },
  (t) => [
    index('payment_checks_date_idx').on(t.checkDate),
    check('payment_checks_status', sql`${t.status} in ('running', 'ok', 'issues', 'failed')`),
  ],
);

/**
 * End-of-day till close (D-162): one row per store per IST day. `expected_*` are what the system
 * recorded (desk cash and UPI, own-agent cash on delivery); `counted_*` are what staff counted.
 * A shortfall stays flagged on the admin page until someone marks it checked.
 */
export const tillCloses = pgTable(
  'till_closes',
  {
    id: id(),
    locationId: uuid('location_id')
      .notNull()
      .references(() => locations.id),
    businessDate: date('business_date').notNull(),
    expectedCashPaise: integer('expected_cash_paise').notNull(),
    expectedCodPaise: integer('expected_cod_paise').notNull(),
    expectedUpiPaise: integer('expected_upi_paise').notNull(),
    countedCashPaise: integer('counted_cash_paise').notNull(),
    countedUpiPaise: integer('counted_upi_paise').notNull(),
    /** counted cash − (desk cash + cash on delivery); negative = short. */
    cashDiffPaise: integer('cash_diff_paise').notNull(),
    upiDiffPaise: integer('upi_diff_paise').notNull(),
    status: text('status').notNull(),
    note: text('note'),
    closedBy: uuid('closed_by').references(() => profiles.id, { onDelete: 'set null' }),
    closedAt: tstz('closed_at').notNull(),
    reviewedBy: uuid('reviewed_by').references(() => profiles.id, { onDelete: 'set null' }),
    reviewedAt: tstz('reviewed_at'),
    reviewNote: text('review_note'),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('till_closes_day_uq').on(t.locationId, t.businessDate),
    index('till_closes_date_idx').on(t.businessDate),
    check('till_closes_status', sql`${t.status} in ('balanced', 'short', 'over')`),
    check('till_closes_counted', sql`${t.countedCashPaise} >= 0 and ${t.countedUpiPaise} >= 0`),
  ],
);

/** Pickup desk queue tokens (D-164): one running number per store per IST day. */
export const queueTokens = pgTable(
  'queue_tokens',
  {
    id: id(),
    locationId: uuid('location_id')
      .notNull()
      .references(() => locations.id),
    businessDate: date('business_date').notNull(),
    tokenNo: integer('token_no').notNull(),
    /** The ready pickup it is for (customer tokens, or a desk token given an order number). */
    shipmentId: uuid('shipment_id').references(() => shipments.id, { onDelete: 'set null' }),
    userId: uuid('user_id').references(() => profiles.id, { onDelete: 'set null' }),
    name: text('name'),
    source: text('source').notNull(),
    status: text('status').notNull().default('waiting'),
    counter: text('counter'),
    calledAt: tstz('called_at'),
    doneAt: tstz('done_at'),
    createdBy: uuid('created_by').references(() => profiles.id, { onDelete: 'set null' }),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('queue_tokens_no_uq').on(t.locationId, t.businessDate, t.tokenNo),
    index('queue_tokens_shipment_idx').on(t.shipmentId),
    index('queue_tokens_user_idx').on(t.userId),
    check('queue_tokens_status', sql`${t.status} in ('waiting', 'called', 'served', 'skipped')`),
    check('queue_tokens_source', sql`${t.source} in ('customer', 'desk')`),
  ],
);

/**
 * Uniform size exchanges (D-167): the same product in another size, swapped at a store
 * without a refund or a new order. `requested` holds the new size at the store; `completed`
 * takes the old one back and hands the new one over. A dearer size is paid at the desk (cash
 * or UPI); a cheaper one leaves a credit note for the difference.
 */
export const sizeExchanges = pgTable(
  'size_exchanges',
  {
    id: id(),
    exchangeNo: text('exchange_no').notNull().unique(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id),
    orderItemId: uuid('order_item_id')
      .notNull()
      .references(() => orderItems.id),
    userId: uuid('user_id').references(() => profiles.id, { onDelete: 'set null' }),
    locationId: uuid('location_id')
      .notNull()
      .references(() => locations.id),
    fromSkuId: uuid('from_sku_id')
      .notNull()
      .references(() => skus.id),
    toSkuId: uuid('to_sku_id')
      .notNull()
      .references(() => skus.id),
    quantity: integer('quantity').notNull(),
    /** (new price − old price) × quantity at shelf prices: > 0 collected, < 0 credited. */
    differencePaise: integer('difference_paise').notNull().default(0),
    /** GST snapshot for the difference (the dearer side's SKU). */
    hsnCode: text('hsn_code'),
    gstRateBp: integer('gst_rate_bp').notNull().default(0),
    status: text('status').notNull().default('requested'),
    source: text('source').notNull(),
    reason: text('reason'),
    holdUntil: tstz('hold_until'),
    condition: text('condition'),
    collectMethod: text('collect_method'),
    collectReference: text('collect_reference'),
    creditId: uuid('credit_id').references(() => storeCredits.id),
    requestedBy: uuid('requested_by').references(() => profiles.id, { onDelete: 'set null' }),
    completedBy: uuid('completed_by').references(() => profiles.id, { onDelete: 'set null' }),
    completedAt: tstz('completed_at'),
    ...timestamps(),
  },
  (t) => [
    index('size_exchanges_order_idx').on(t.orderId),
    index('size_exchanges_item_idx').on(t.orderItemId),
    index('size_exchanges_location_idx').on(t.locationId, t.status),
    index('size_exchanges_user_idx').on(t.userId),
    check('size_exchanges_qty', sql`${t.quantity} > 0`),
    check(
      'size_exchanges_status',
      sql`${t.status} in ('requested', 'completed', 'cancelled', 'expired')`,
    ),
    check('size_exchanges_source', sql`${t.source} in ('customer', 'desk')`),
    check(
      'size_exchanges_condition',
      sql`${t.condition} is null or ${t.condition} in ('resellable', 'damaged')`,
    ),
    check(
      'size_exchanges_method',
      sql`${t.collectMethod} is null or ${t.collectMethod} in ('cash', 'upi')`,
    ),
  ],
);
