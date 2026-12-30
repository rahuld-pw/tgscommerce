import { type Database, schema, sql, type Tx, withUserContext } from '@gk/db';
import type { InvoiceDoc, PackingSlipDoc } from '@gk/documents';
import { decryptCode } from '../checkout/codes';
import type { AddressSnapshot } from '../checkout/order';
import type { Actor } from '../admin/tx';
import { notFound } from '../errors';
import { shipmentDue } from '../fulfilment/store';
import { assertAtLocation } from '../inventory/ledger';
import { uuidArray } from '../sql';
import { customerEvents, customerScans } from './timeline';
import { istParts } from '../time';
import { allowedBy } from '../fulfilment/machine';
import { returnableItems, returnWindowDays } from '../fulfilment/returns';

type ShipmentStatus = (typeof schema.shipments.$inferSelect)['status'];
type OrderStatus = (typeof schema.orders.$inferSelect)['status'];

export interface OrderSummary {
  id: string;
  orderNo: string;
  placedAt: string;
  status: OrderStatus;
  totalPaise: number;
  itemCount: number;
  shipments: { mode: 'pickup' | 'own_delivery' | 'courier'; status: ShipmentStatus }[];
}

/** The signed-in customer's orders, newest first (RLS: own orders only). */
export async function listMyOrders(
  db: Database,
  userId: string,
  opts: { limit?: number; before?: Date | null } = {},
): Promise<OrderSummary[]> {
  const limit = Math.min(Math.max(opts.limit ?? 20, 1), 50);
  return withUserContext(db, { userId }, async (tx) => {
    const orders = await tx
      .select()
      .from(schema.orders)
      .where(
        sql`${schema.orders.userId} = ${userId} and (${opts.before?.toISOString() ?? null}::timestamptz is null or ${schema.orders.placedAt} < ${opts.before?.toISOString() ?? null}::timestamptz)`,
      )
      .orderBy(sql`${schema.orders.placedAt} desc`)
      .limit(limit);
    if (!orders.length) return [];
    const ids = uuidArray(orders.map((o) => o.id));
    const [ships, counts] = await Promise.all([
      tx
        .select({
          orderId: schema.shipments.orderId,
          mode: schema.shipments.mode,
          status: schema.shipments.status,
        })
        .from(schema.shipments)
        .where(sql`${schema.shipments.orderId} = any(${ids})`)
        .orderBy(schema.shipments.shipmentNo),
      tx.execute(
        sql`select order_id, sum(quantity)::int as n from ${schema.orderItems} where order_id = any(${ids}) group by order_id`,
      ) as unknown as Promise<{ order_id: string; n: number }[]>,
    ]);
    const count = new Map(counts.map((c) => [c.order_id, c.n]));
    return orders.map((o) => ({
      id: o.id,
      orderNo: o.orderNo,
      placedAt: o.placedAt.toISOString(),
      status: o.status,
      totalPaise: o.totalPaise,
      itemCount: count.get(o.id) ?? 0,
      shipments: ships
        .filter((s) => s.orderId === o.id)
        .map((s) => ({ mode: s.mode, status: s.status })),
    }));
  });
}

export interface OrderItemView {
  id: string;
  skuId: string;
  productName: string;
  skuTitle: string;
  isKit: boolean;
  components: { title: string; quantity: number; selected: boolean }[];
  quantity: number;
  unitPricePaise: number;
  mrpPaise: number;
  offerDiscountPaise: number;
  couponDiscountPaise: number;
  lineTotalPaise: number;
}

export interface ShipmentView {
  id: string;
  shipmentNo: string;
  mode: 'pickup' | 'own_delivery' | 'courier';
  status: ShipmentStatus;
  location: { name: string; schoolName: string | null; address: string; phone: string | null };
  etaMinDate: string | null;
  etaMaxDate: string | null;
  pickupWindow: { readyDate: string; collectBy: string } | null;
  /** The pickup code itself, for the customer only, while the parcel awaits collection. */
  pickupCode: string | null;
  pickupHint: string | null;
  /** Pay at store: what this part still owes (D-134, D-156); 0 otherwise. */
  duePaise: number;
  invoiceNo: string | null;
  items: { orderItemId: string; quantity: number }[];
  events: { status: ShipmentStatus; at: string; note: string | null }[];
  /** The delivery OTP, for the customer only, while the parcel is out for delivery. */
  deliveryOtp: string | null;
  rescheduledFor: string | null;
  canCancel: boolean;
  /** Courier parcels once booked: AWB, courier and the courier's scans (newest first). */
  courier: { awb: string; courierName: string | null; trackingUrl: string | null } | null;
  tracking: { at: string; status: string; location: string | null }[];
}

export interface ReturnView {
  id: string;
  returnNo: string;
  source: 'customer' | 'open_box' | 'cancellation' | 'pickup_expiry' | 'rto';
  status: 'requested' | 'approved' | 'rejected' | 'picked_up' | 'received' | 'refunded';
  refundPaise: number;
  note: string | null;
  createdAt: string;
  items: { orderItemId: string; quantity: number }[];
}

export interface RefundView {
  amountPaise: number;
  status: 'pending' | 'processing' | 'processed' | 'failed';
  method: string;
  createdAt: string;
}

export interface ReturnableView {
  orderItemId: string;
  max: number;
  reasons: string[];
  until: string;
}

export interface OrderDetail extends OrderSummary {
  subtotalMrpPaise: number;
  subtotalPaise: number;
  offerDiscountPaise: number;
  couponDiscountPaise: number;
  shippingPaise: number;
  taxPaise: number;
  paymentMode: 'prepaid' | 'cod' | 'pay_at_store' | 'on_account';
  paymentStatus: string | null;
  couponCode: string | null;
  /** Paid with a gift card or credit note (D-158). */
  creditPaise: number;
  address: AddressSnapshot | null;
  items: OrderItemView[];
  shipmentDetails: ShipmentView[];
  canCancel: boolean;
  returnable: ReturnableView[];
  returns: ReturnView[];
  refunds: RefundView[];
}

/** The pickup code shows once the parcel is ready at the store (D-183). */
const LIVE_PICKUP: ReadonlySet<ShipmentStatus> = new Set(['ready_for_pickup']);

/** One of the customer's orders by number, with the pickup code(s) decrypted. */
export async function getMyOrder(
  db: Database,
  userId: string,
  orderNo: string,
  pepper: string,
): Promise<OrderDetail> {
  // Settings are not shopper-readable under RLS: read the return window on the owner connection.
  const days = await returnWindowDays(db);
  const detail = await withUserContext(db, { userId }, async (tx) => {
    const [o] = await tx
      .select()
      .from(schema.orders)
      .where(sql`${schema.orders.orderNo} = ${orderNo} and ${schema.orders.userId} = ${userId}`);
    if (!o) throw notFound('order');
    return orderDetail(tx, o, pepper, { revealCodes: true, returnDays: days, now: new Date() });
  });
  // Owner connection: a paid payment link is not visible to shoppers under RLS (D-156).
  if (detail.paymentMode === 'pay_at_store')
    for (const sh of detail.shipmentDetails) {
      const [due] = (await db.execute(
        sql`select ${shipmentDue(sql`${sh.id}::uuid`)} as n`,
      )) as unknown as { n: number }[];
      sh.duePaise = Number(due?.n ?? 0);
    }
  return detail;
}

async function orderDetail(
  tx: Tx,
  o: typeof schema.orders.$inferSelect,
  pepper: string,
  opts: { revealCodes: boolean; returnDays: number; now: Date },
): Promise<OrderDetail> {
  const [items, ships, payment, coupon, credit] = await Promise.all([
    tx
      .select()
      .from(schema.orderItems)
      .where(sql`${schema.orderItems.orderId} = ${o.id}`)
      .orderBy(schema.orderItems.createdAt, schema.orderItems.id),
    tx
      .select({
        s: schema.shipments,
        name: schema.locations.name,
        address: schema.locations.addressLine,
        city: schema.locations.city,
        pincode: schema.locations.pincode,
        phone: schema.locations.phone,
      })
      .from(schema.shipments)
      .innerJoin(schema.locations, sql`${schema.locations.id} = ${schema.shipments.locationId}`)
      .where(sql`${schema.shipments.orderId} = ${o.id}`)
      .orderBy(schema.shipments.shipmentNo),
    tx
      .select({ status: schema.payments.status })
      .from(schema.payments)
      .where(sql`${schema.payments.orderId} = ${o.id} and ${schema.payments.status} <> 'failed'`)
      .limit(1),
    o.couponId
      ? tx
          .select({ code: schema.coupons.code })
          .from(schema.coupons)
          .where(sql`${schema.coupons.id} = ${o.couponId}`)
          .catch(() => [])
      : Promise.resolve([]),
    tx
      .select({ paise: schema.checkoutSessions.creditPaise })
      .from(schema.checkoutSessions)
      .where(sql`${schema.checkoutSessions.id} = ${o.checkoutSessionId}`),
  ]);
  const shipIds = ships.map((s) => s.s.id);
  const [shipItems, codes, invoices, events, schools, scans] = shipIds.length
    ? await Promise.all([
        tx
          .select({
            shipmentId: schema.shipmentItems.shipmentId,
            orderItemId: schema.shipmentItems.orderItemId,
            componentSkuId: schema.shipmentItems.componentSkuId,
            quantity: schema.shipmentItems.quantity,
          })
          .from(schema.shipmentItems)
          .where(sql`${schema.shipmentItems.shipmentId} = any(${uuidArray(shipIds)})`),
        tx
          .select()
          .from(schema.verificationCodes)
          .where(
            sql`${schema.verificationCodes.shipmentId} = any(${uuidArray(shipIds)}) and ${schema.verificationCodes.consumedAt} is null`,
          ),
        tx
          .select({ shipmentId: schema.invoices.shipmentId, no: schema.invoices.invoiceNo })
          .from(schema.invoices)
          .where(
            sql`${schema.invoices.shipmentId} = any(${uuidArray(shipIds)}) and ${schema.invoices.voidedAt} is null`,
          ),
        tx
          .select()
          .from(schema.shipmentEvents)
          .where(sql`${schema.shipmentEvents.shipmentId} = any(${uuidArray(shipIds)})`)
          .orderBy(schema.shipmentEvents.id),
        tx
          .select({ locationId: schema.schools.locationId, name: schema.schools.name })
          .from(schema.schools)
          .where(
            sql`${schema.schools.locationId} = any(${uuidArray(ships.map((s) => s.s.locationId))})`,
          ),
        tx
          .select({
            shipmentId: schema.shipmentTrackingEvents.shipmentId,
            at: schema.shipmentTrackingEvents.eventAt,
            status: schema.shipmentTrackingEvents.providerStatus,
            location: schema.shipmentTrackingEvents.locationText,
          })
          .from(schema.shipmentTrackingEvents)
          .where(sql`${schema.shipmentTrackingEvents.shipmentId} = any(${uuidArray(shipIds)})`)
          .orderBy(
            // Oldest first, like the status timeline above it (its last row is "now").
            sql`${schema.shipmentTrackingEvents.eventAt}, ${schema.shipmentTrackingEvents.createdAt}`,
          ),
      ])
    : [[], [], [], [], [], []];
  const items2: OrderItemView[] = items.map((i) => ({
    id: i.id,
    skuId: i.skuId,
    productName: i.productName,
    skuTitle: i.skuTitle,
    isKit: i.isKit,
    components: (
      (i.kitComponentsSnapshot as
        { title: string; quantity: number; selected: boolean }[] | null) ?? []
    ).map((c) => ({ title: c.title, quantity: c.quantity, selected: c.selected })),
    quantity: i.quantity,
    unitPricePaise: i.unitPricePaise,
    mrpPaise: i.mrpPaise,
    offerDiscountPaise: i.offerDiscountPaise,
    couponDiscountPaise: i.couponDiscountPaise,
    lineTotalPaise: i.lineTotalPaise,
  }));
  const shipmentDetails: ShipmentView[] = ships.map(({ s, ...loc }) => {
    const code = codes.find((c) => c.shipmentId === s.id && c.kind === 'pickup_code');
    const otp = codes.find((c) => c.shipmentId === s.id && c.kind === 'delivery_otp');
    const reveal = opts.revealCodes && code?.codeCipher && LIVE_PICKUP.has(s.status);
    // Per order item, the units in this shipment (kit components roll up to the kit).
    const perItem = new Map<string, number>();
    for (const si of shipItems.filter((x) => x.shipmentId === s.id)) {
      const it = items.find((i) => i.id === si.orderItemId);
      if (si.componentSkuId) perItem.set(si.orderItemId, it?.quantity ?? 1);
      else perItem.set(si.orderItemId, (perItem.get(si.orderItemId) ?? 0) + si.quantity);
    }
    return {
      id: s.id,
      shipmentNo: s.shipmentNo,
      mode: s.mode,
      status: s.status,
      duePaise: 0,
      location: {
        name: loc.name,
        schoolName: schools.find((x) => x.locationId === s.locationId)?.name ?? null,
        address: `${loc.address}, ${loc.city} ${loc.pincode}`,
        phone: loc.phone,
      },
      etaMinDate: s.etaMinDate,
      etaMaxDate: s.etaMaxDate,
      pickupWindow: (s.pickupWindow as ShipmentView['pickupWindow']) ?? null,
      pickupCode: reveal ? decryptCode(pepper, code.codeCipher!) : null,
      pickupHint: code?.hint ?? null,
      invoiceNo: invoices.find((x) => x.shipmentId === s.id)?.no ?? null,
      items: [...perItem].map(([orderItemId, quantity]) => ({ orderItemId, quantity })),
      events: customerEvents(
        events
          .filter((e) => e.shipmentId === s.id)
          .filter((e) => e.fromStatus !== e.toStatus)
          .map((e) => ({
            status: e.toStatus,
            at: e.createdAt.toISOString(),
            note: CUSTOMER_NOTES.has(e.toStatus) ? e.reason : null,
          })),
      ),
      deliveryOtp:
        opts.revealCodes && otp?.codeCipher && s.status === 'out_for_delivery'
          ? decryptCode(pepper, otp.codeCipher)
          : null,
      rescheduledFor: s.rescheduledFor,
      canCancel: allowedBy(s.mode, s.status, 'cancelled').includes('customer'),
      courier:
        s.mode === 'courier' && s.awb
          ? { awb: s.awb, courierName: s.courierName, trackingUrl: s.trackingUrl }
          : null,
      tracking: customerScans(
        scans
          .filter((e) => e.shipmentId === s.id)
          .map((e) => ({ at: e.at.toISOString(), status: e.status, location: e.location })),
      ).slice(-50),
    };
  });
  const [returns, returnItems, refunds] = await Promise.all([
    tx
      .select()
      .from(schema.returns)
      .where(sql`${schema.returns.orderId} = ${o.id}`)
      .orderBy(schema.returns.createdAt),
    tx
      .select({
        returnId: schema.returnItems.returnId,
        orderItemId: schema.returnItems.orderItemId,
        quantity: schema.returnItems.quantity,
        perItem: schema.returnItems.shipmentItemId,
      })
      .from(schema.returnItems)
      .innerJoin(schema.returns, sql`${schema.returns.id} = ${schema.returnItems.returnId}`)
      .where(sql`${schema.returns.orderId} = ${o.id}`),
    tx
      .select({
        amountPaise: schema.refunds.amountPaise,
        status: schema.refunds.status,
        method: schema.refunds.method,
        createdAt: schema.refunds.createdAt,
      })
      .from(schema.refunds)
      .where(sql`${schema.refunds.orderId} = ${o.id}`)
      .orderBy(schema.refunds.createdAt),
  ]);
  const returnable = await returnableItems(tx, o, opts.now, opts.returnDays);
  return {
    id: o.id,
    orderNo: o.orderNo,
    placedAt: o.placedAt.toISOString(),
    status: o.status,
    totalPaise: o.totalPaise,
    itemCount: items.reduce((n, i) => n + i.quantity, 0),
    shipments: ships.map((s) => ({ mode: s.s.mode, status: s.s.status })),
    subtotalMrpPaise: o.subtotalMrpPaise,
    subtotalPaise: o.subtotalPaise,
    offerDiscountPaise: o.offerDiscountPaise,
    couponDiscountPaise: o.couponDiscountPaise,
    shippingPaise: o.shippingPaise,
    taxPaise: o.taxPaise,
    paymentMode: o.paymentMode,
    paymentStatus: payment[0]?.status ?? null,
    couponCode: coupon[0]?.code ?? null,
    creditPaise: credit[0]?.paise ?? 0,
    address: (o.addressSnapshot as AddressSnapshot | null) ?? null,
    items: items2,
    shipmentDetails,
    canCancel: shipmentDetails.some((x) => x.canCancel),
    returnable: [...returnable].map(([orderItemId, r]) => ({
      orderItemId,
      max: r.max,
      reasons: [...r.reasons],
      until: r.until.toISOString(),
    })),
    returns: returns.map((r) => ({
      id: r.id,
      returnNo: r.returnNo,
      source: r.source,
      status: r.status,
      refundPaise: r.refundPaise,
      note: r.status === 'rejected' ? r.note : null,
      createdAt: r.createdAt.toISOString(),
      items: rollUp(
        returnItems.filter((i) => i.returnId === r.id),
        items,
      ),
    })),
    refunds: refunds.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
  };
}

/** Customer-visible notes on these events (failure reasons, cancellations). */
const CUSTOMER_NOTES: ReadonlySet<ShipmentStatus> = new Set([
  'delivery_failed',
  'cancelled',
  'rescheduled',
]);

/**
 * Return items in order-item units. Component-level rows of a kit (open box, cancellation) show
 * the kit once: the refund amount says how much of it was refunded.
 */
function rollUp(
  rows: { orderItemId: string; quantity: number; perItem: string | null }[],
  items: (typeof schema.orderItems.$inferSelect)[],
) {
  const out = new Map<string, number>();
  for (const r of rows) {
    const kitPart = !!r.perItem && !!items.find((i) => i.id === r.orderItemId)?.isKit;
    const prev = out.get(r.orderItemId) ?? 0;
    out.set(r.orderItemId, kitPart ? Math.max(prev, 1) : prev + r.quantity);
  }
  return [...out].map(([orderItemId, quantity]) => ({ orderItemId, quantity }));
}

// ---------------------------------------------------------------- documents

const istDateText = (d: Date) => {
  const [y, m, day] = istParts(d).date.split('-').map(Number) as [number, number, number];
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  return `${String(day).padStart(2, '0')} ${months[m - 1]} ${y}`;
};

const MODE_TEXT = { pickup: 'Pickup', own_delivery: 'Store delivery', courier: 'Courier' } as const;

/**
 * Who may open a shipment's documents: the customer (own order) or staff who can see the
 * shipment. Runs under RLS, so anything else reads as not found.
 */
async function loadShipment(tx: Tx, shipmentId: string) {
  const [row] = await tx
    .select({ s: schema.shipments, o: schema.orders })
    .from(schema.shipments)
    .innerJoin(schema.orders, sql`${schema.orders.id} = ${schema.shipments.orderId}`)
    .where(sql`${schema.shipments.id} = ${shipmentId}`);
  if (!row) throw notFound('shipment');
  return row;
}

async function shipmentLines(tx: Tx, shipmentId: string) {
  return (await tx.execute(sql`
    select si.order_item_id, si.component_sku_id, si.quantity, oi.product_name, oi.sku_title, oi.quantity as item_qty,
      s.sku_code, cs.sku_code as component_code, cs.title as component_title
    from ${schema.shipmentItems} si
    join ${schema.orderItems} oi on oi.id = si.order_item_id
    join ${schema.skus} s on s.id = oi.sku_id
    left join ${schema.skus} cs on cs.id = si.component_sku_id
    where si.shipment_id = ${shipmentId}
    order by oi.created_at, oi.id, cs.sku_code`)) as unknown as {
    order_item_id: string;
    component_sku_id: string | null;
    quantity: number;
    product_name: string;
    sku_title: string;
    item_qty: number;
    sku_code: string;
    component_code: string | null;
    component_title: string | null;
  }[];
}

const itemTitle = (productName: string, skuTitle: string) =>
  skuTitle && skuTitle !== productName ? `${productName} - ${skuTitle}` : productName;

export async function invoiceDocument(
  db: Database,
  userId: string,
  shipmentId: string,
): Promise<InvoiceDoc> {
  return withUserContext(db, { userId }, async (tx) => {
    const { s, o } = await loadShipment(tx, shipmentId);
    const [inv] = await tx
      .select()
      .from(schema.invoices)
      .where(sql`${schema.invoices.shipmentId} = ${s.id} and ${schema.invoices.voidedAt} is null`);
    if (!inv) throw notFound('invoice');
    const [seller] = await tx
      .select()
      .from(schema.locations)
      .where(sql`${schema.locations.id} = ${inv.sellerLocationId}`);
    const lines = await shipmentLines(tx, s.id);
    const itemIds = [...new Set(lines.map((l) => l.order_item_id))];
    const items = await tx
      .select()
      .from(schema.orderItems)
      .where(sql`${schema.orderItems.id} = any(${uuidArray(itemIds)})`)
      .orderBy(schema.orderItems.createdAt, schema.orderItems.id);
    const totals = inv.totals as {
      taxablePaise: number;
      cgstPaise: number;
      sgstPaise: number;
      igstPaise: number;
      totalPaise: number;
      shipping: {
        chargedPaise: number;
        gstRateBp: number;
        taxablePaise: number;
        cgstPaise: number;
        sgstPaise: number;
        igstPaise: number;
      } | null;
    };
    const buyer = inv.buyerSnapshot as {
      name: string;
      phone: string;
      address: AddressSnapshot | null;
    };
    const a = buyer.address;
    // Institution bulk orders (D-180) carry the buyer's GSTIN.
    const [bulk] = (await tx.execute(sql`
      select gstin, institution_name from ${schema.bulkQuotes}
       where order_id = ${o.id} and gstin is not null limit 1`)) as unknown as {
      gstin: string;
      institution_name: string;
    }[];
    return {
      title: 'Tax Invoice',
      invoiceNo: inv.invoiceNo,
      invoiceDate: istDateText(inv.issuedAt),
      orderNo: o.orderNo,
      shipmentNo: s.shipmentNo,
      placeOfSupply: inv.placeOfSupplyState,
      seller: {
        name: seller?.legalName || seller?.name || 'PenPencil Store',
        lines: seller ? [seller.name, seller.addressLine, `${seller.city} ${seller.pincode}`] : [],
        gstin: inv.sellerGstin,
        state: seller?.state ?? null,
      },
      buyer: {
        name: buyer.name || 'Customer',
        lines: a
          ? [a.line1, a.line2 ?? '', a.landmark ?? '', `${a.city} ${a.pincode}`]
          : ['Collected at store'],
        phone: buyer.phone,
        state: a?.state ?? inv.placeOfSupplyState,
        gstin: bulk?.gstin ?? null,
      },
      lines: items.map((i) => ({
        description: itemTitle(i.productName, i.skuTitle),
        hsn: i.hsnCode,
        quantity: i.quantity,
        unitPricePaise: i.unitPricePaise,
        discountPaise: i.offerDiscountPaise + i.couponDiscountPaise,
        taxablePaise: i.taxablePaise,
        gstRateBp: i.gstRateBp,
        cgstPaise: i.cgstPaise,
        sgstPaise: i.sgstPaise,
        igstPaise: i.igstPaise,
        totalPaise: i.lineTotalPaise,
      })),
      shipping: totals.shipping
        ? {
            hsn: '9965',
            taxablePaise: totals.shipping.taxablePaise,
            gstRateBp: totals.shipping.gstRateBp,
            cgstPaise: totals.shipping.cgstPaise,
            sgstPaise: totals.shipping.sgstPaise,
            igstPaise: totals.shipping.igstPaise,
            totalPaise: totals.shipping.chargedPaise,
          }
        : null,
      totals: {
        taxablePaise: totals.taxablePaise,
        cgstPaise: totals.cgstPaise,
        sgstPaise: totals.sgstPaise,
        igstPaise: totals.igstPaise,
        totalPaise: totals.totalPaise,
      },
      paymentMode:
        o.paymentMode === 'cod'
          ? 'Cash on delivery'
          : o.paymentMode === 'pay_at_store'
            ? 'Pay at store'
            : o.paymentMode === 'on_account'
              ? 'On account (credit)'
              : 'Prepaid (online)',
      footer:
        'Prices are inclusive of GST. This is a computer-generated invoice and needs no signature.',
    };
  });
}

/** Staff only: the packing slip of a shipment at one of the actor's locations. */
export async function packingSlipDocument(
  db: Database,
  actor: Actor,
  shipmentId: string,
): Promise<PackingSlipDoc> {
  return withUserContext(db, { userId: actor.userId }, async (tx) => {
    const { s, o } = await loadShipment(tx, shipmentId);
    assertAtLocation(actor, s.locationId, 'staff');
    const [loc] = await tx
      .select({ name: schema.locations.name })
      .from(schema.locations)
      .where(sql`${schema.locations.id} = ${s.locationId}`);
    const lines = await shipmentLines(tx, s.id);
    const items: PackingSlipDoc['items'] = [];
    for (const l of lines) {
      let it = items.find((x) => (x as { _id?: string })._id === l.order_item_id);
      if (!it) {
        it = Object.assign(
          {
            code: l.sku_code,
            title: itemTitle(l.product_name, l.sku_title),
            quantity: l.component_sku_id ? l.item_qty : 0,
            components: [] as { code: string; title: string; quantity: number }[],
          },
          { _id: l.order_item_id },
        );
        items.push(it);
      }
      if (l.component_sku_id)
        it.components!.push({
          code: l.component_code ?? '',
          title: l.component_title ?? '',
          quantity: l.quantity,
        });
      else it.quantity += l.quantity;
    }
    const a = o.addressSnapshot as AddressSnapshot | null;
    const [profile] = await tx
      .select({ name: schema.profiles.fullName, phone: schema.profiles.phone })
      .from(schema.profiles)
      .where(sql`${schema.profiles.id} = ${o.userId}`)
      .catch(() => []);
    return {
      shipmentNo: s.shipmentNo,
      orderNo: o.orderNo,
      date: istDateText(o.placedAt),
      mode: MODE_TEXT[s.mode],
      location: loc?.name ?? '',
      customer: {
        name: a?.name ?? profile?.name ?? 'Customer',
        lines:
          s.mode === 'pickup' || !a
            ? []
            : [a.line1, a.line2 ?? '', a.landmark ?? '', `${a.city} ${a.pincode}`],
        phone: a?.phone ?? profile?.phone ?? null,
      },
      items: items.map(({ code, title, quantity, components }) => ({
        code,
        title,
        quantity,
        ...(components?.length ? { components } : {}),
      })),
      notes: [
        s.mode === 'pickup'
          ? 'Check the customer’s pickup code before handing over.'
          : s.openBox
            ? 'Open-box delivery: the customer checks each item at the door.'
            : 'Pack securely; include the invoice.',
      ],
    };
  });
}
