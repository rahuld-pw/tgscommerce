import { isAdmin } from '@gk/auth/roles';
import { type Database, schema, sql, type Tx, withUserContext } from '@gk/db';
import type { Actor } from '../admin/tx';
import type { AddressSnapshot } from '../checkout/order';
import { forbidden, notFound } from '../errors';
import { assertAtLocation } from '../inventory/ledger';
import { textArray, uuidArray } from '../sql';
import { navigationUrl } from '../orders/maps';
import { rolesFor } from './context';
import { type FulfilmentMode, nextStatuses, type ShipmentStatus, TRANSITIONS } from './machine';
import { OTP_MAX_SENDS } from './delivery';
import { shipmentDue } from './store';

/**
 * Read models for the store panel, the agent screen and admin order pages. Reads run under the
 * viewer's RLS context (staff see their stores, agents their assigned drops, admins all).
 */
export interface FulfilmentRow {
  id: string;
  shipmentNo: string;
  orderNo: string;
  orderId: string;
  locationId: string;
  locationName: string;
  mode: FulfilmentMode;
  status: ShipmentStatus;
  placedAt: string;
  customerName: string;
  customerPhone: string | null;
  itemCount: number;
  agentId: string | null;
  agentName: string | null;
  etaMinDate: string | null;
  etaMaxDate: string | null;
  collectBy: string | null;
  rescheduledFor: string | null;
  /** Booked delivery window (D-165), own delivery only. */
  deliverySlotStart: string | null;
  deliverySlotEnd: string | null;
  openBox: boolean;
  paymentMode: 'prepaid' | 'cod' | 'pay_at_store' | 'on_account';
  version: number;
}

/** Statuses that still need someone at the store to act. */
export const OPEN_STATUSES: readonly ShipmentStatus[] = [
  'awaiting_transfer',
  'awaiting_stock',
  'confirmed',
  'packing',
  'ready_for_pickup',
  'ready_to_ship',
  'awb_assigned',
  'out_for_delivery',
  'delivery_failed',
  'rescheduled',
  'rto_initiated',
];

type Filter = {
  status?: ShipmentStatus | 'open' | 'all';
  mode?: FulfilmentMode;
  q?: string | null;
  limit?: number;
};

async function rows(tx: Tx, where: ReturnType<typeof sql>, f: Filter): Promise<FulfilmentRow[]> {
  const status =
    !f.status || f.status === 'open'
      ? sql`s.status::text = any(${textArray(OPEN_STATUSES)})`
      : f.status === 'all'
        ? sql`true`
        : sql`s.status = ${f.status}`;
  const q = f.q?.trim();
  const res = (await tx.execute(sql`
    select s.id, s.shipment_no, o.order_no, o.id as order_id, s.location_id, l.name as location_name, s.mode, s.status,
           o.placed_at, i.buyer_snapshot, s.agent_id, s.eta_min_date, s.eta_max_date, s.pickup_window,
           s.rescheduled_for, s.delivery_slot_start, s.delivery_slot_end, s.open_box, o.payment_mode, s.version,
           (select coalesce(sum(si.quantity), 0)::int from ${schema.shipmentItems} si where si.shipment_id = s.id) as item_count
      from ${schema.shipments} s
      join ${schema.orders} o on o.id = s.order_id
      join ${schema.locations} l on l.id = s.location_id
      left join ${schema.invoices} i on i.shipment_id = s.id and i.voided_at is null
     where ${where} and ${status}
       ${f.mode ? sql`and s.mode = ${f.mode}` : sql``}
       ${q ? sql`and (s.shipment_no ilike ${`%${q}%`} or o.order_no ilike ${`%${q}%`} or i.buyer_snapshot->>'phone' ilike ${`%${q}%`})` : sql``}
     order by case s.status when 'ready_for_pickup' then 2 when 'confirmed' then 0 when 'packing' then 1 else 3 end,
              o.placed_at
     limit ${Math.min(f.limit ?? 100, 200)}`)) as unknown as Record<string, unknown>[];
  return res.map((r) => {
    const buyer = (r.buyer_snapshot as { name?: string; phone?: string } | null) ?? {};
    return {
      id: r.id as string,
      shipmentNo: r.shipment_no as string,
      orderNo: r.order_no as string,
      orderId: r.order_id as string,
      locationId: r.location_id as string,
      locationName: r.location_name as string,
      mode: r.mode as FulfilmentMode,
      status: r.status as ShipmentStatus,
      placedAt: new Date(r.placed_at as string).toISOString(),
      customerName: buyer.name ?? '',
      customerPhone: buyer.phone ?? null,
      itemCount: Number(r.item_count),
      agentId: (r.agent_id as string | null) ?? null,
      agentName: null,
      etaMinDate: (r.eta_min_date as string | null) ?? null,
      etaMaxDate: (r.eta_max_date as string | null) ?? null,
      collectBy: ((r.pickup_window as { collectBy?: string } | null) ?? {}).collectBy ?? null,
      rescheduledFor: (r.rescheduled_for as string | null) ?? null,
      deliverySlotStart: r.delivery_slot_start
        ? new Date(r.delivery_slot_start as string).toISOString()
        : null,
      deliverySlotEnd: r.delivery_slot_end
        ? new Date(r.delivery_slot_end as string).toISOString()
        : null,
      openBox: !!r.open_box,
      paymentMode: r.payment_mode as FulfilmentRow['paymentMode'],
      version: Number(r.version),
    };
  });
}

/** Agent names need profiles, which staff cannot read under RLS: looked up on the owner pool. */
async function withAgentNames(db: Database, list: FulfilmentRow[]) {
  const ids = [...new Set(list.map((r) => r.agentId).filter((x): x is string => !!x))];
  if (!ids.length) return list;
  const names = await db
    .select({
      id: schema.profiles.id,
      name: schema.profiles.fullName,
      email: schema.profiles.email,
      phone: schema.profiles.phone,
    })
    .from(schema.profiles)
    .where(sql`${schema.profiles.id} = any(${uuidArray(ids)})`);
  const of = new Map(names.map((n) => [n.id, n.name ?? n.email ?? n.phone ?? '']));
  return list.map((r) => ({ ...r, agentName: r.agentId ? (of.get(r.agentId) ?? null) : null }));
}

/** The store's order queue (staff of the store or admins). */
export async function storeQueue(
  db: Database,
  actor: Actor,
  locationId: string,
  f: Filter = {},
): Promise<FulfilmentRow[]> {
  assertAtLocation(actor, locationId, 'staff');
  const list = await withUserContext(db, { userId: actor.userId }, (tx) =>
    rows(tx, sql`s.location_id = ${locationId}`, f),
  );
  return withAgentNames(db, list);
}

/** Admin: shipments across locations. */
export async function adminShipments(
  db: Database,
  actor: Actor,
  f: Filter & { locationId?: string | null } = {},
) {
  if (!isAdmin(actor)) throw forbidden('only admins can see all shipments');
  const list = await withUserContext(db, { userId: actor.userId }, (tx) =>
    rows(tx, f.locationId ? sql`s.location_id = ${f.locationId}` : sql`true`, f),
  );
  return withAgentNames(db, list);
}

/** The agent's drops: assigned shipments not finished yet, plus today's completed ones. */
export async function agentDrops(db: Database, actor: Actor): Promise<AgentDrop[]> {
  const list = await withUserContext(db, { userId: actor.userId }, async (tx) => {
    const base = await rows(
      tx,
      sql`s.agent_id = ${actor.userId} and s.mode = 'own_delivery'
          and (s.status in ('packing', 'out_for_delivery', 'delivery_failed', 'rescheduled')
               or (s.status in ('delivered', 'rejected_at_door') and s.delivered_at > now() - interval '18 hours'))`,
      { status: 'all', limit: 100 },
    );
    if (!base.length) return [];
    const extra = (await tx.execute(sql`
      select s.id, o.address_snapshot, o.payment_mode,
             (select coalesce(sum(x.v), 0)::int from (
                select distinct oi.id, oi.line_total_paise + oi.shipping_alloc_paise as v
                  from ${schema.shipmentItems} si join ${schema.orderItems} oi on oi.id = si.order_item_id
                 where si.shipment_id = s.id) x) as value_paise
        from ${schema.shipments} s join ${schema.orders} o on o.id = s.order_id
       where s.id = any(${uuidArray(base.map((b) => b.id))})`)) as unknown as {
      id: string;
      address_snapshot: AddressSnapshot | null;
      payment_mode: string;
      value_paise: number;
    }[];
    const of = new Map(extra.map((e) => [e.id, e]));
    const drops = base.map((b) => {
      const e = of.get(b.id);
      const a = e?.address_snapshot ?? null;
      const text = a
        ? [a.line1, a.line2, a.landmark, a.city, a.pincode].filter(Boolean).join(', ')
        : '';
      return {
        ...b,
        address: a,
        addressText: text,
        mapUrl: navigationUrl(a, text),
        pinned: typeof a?.lat === 'number' && typeof a?.lng === 'number',
        // COD: what the agent collects if everything is accepted (rejections reduce it).
        collectPaise: e?.payment_mode === 'cod' ? Number(e.value_paise) : 0,
      };
    });
    // Open drops first, by booked delivery window (D-165); unbooked ones after them.
    const done = (d: FulfilmentRow) => d.status === 'delivered' || d.status === 'rejected_at_door';
    return drops.sort(
      (a, b) =>
        Number(done(a)) - Number(done(b)) ||
        (a.deliverySlotStart ?? '9').localeCompare(b.deliverySlotStart ?? '9'),
    );
  });
  return list;
}

export interface AgentDrop extends FulfilmentRow {
  address: AddressSnapshot | null;
  addressText: string;
  mapUrl: string | null;
  /** The customer saved a map pin, so the link goes to the exact spot (D-203). */
  pinned: boolean;
  collectPaise: number;
}

export interface ShipmentItemView {
  id: string;
  orderItemId: string;
  name: string;
  skuCode: string;
  quantity: number;
  heldQty: number;
  openBoxResult: 'pending' | 'ok' | 'rejected';
  rejectReason: string | null;
}

export interface ShipmentDetailView extends FulfilmentRow {
  address: AddressSnapshot | null;
  items: ShipmentItemView[];
  events: {
    from: ShipmentStatus | null;
    to: ShipmentStatus;
    at: string;
    reason: string | null;
    actorType: string;
  }[];
  /** Next statuses this viewer may move the shipment to. */
  next: ShipmentStatus[];
  /** Pay at store: what this shipment still owes (D-134, D-156); 0 otherwise. */
  duePaise: number;
  /** Roles the viewer holds for this shipment. */
  as: string[];
  codeHint: string | null;
  codeLockedUntil: string | null;
  otpSendsLeft: number | null;
  agents: { id: string; name: string }[];
  returns: {
    id: string;
    returnNo: string;
    source: string;
    status: string;
    refundPaise: number;
    items: {
      returnItemId: string;
      name: string;
      quantity: number;
      condition: string | null;
      reason: string | null;
    }[];
  }[];
  proofs: {
    at: string;
    lat: number | null;
    lng: number | null;
    photoKeys: string[];
    otpVerified: boolean;
    fallbackReason: string | null;
  }[];
  consolidation: { transferId: string; transferNo: string; status: string; from: string }[];
  /** Courier booking (courier mode once booked). */
  courier: CourierInfo | null;
  /** Courier scans, newest first (raw provider statuses). */
  tracking: TrackingRow[];
}

export interface CourierInfo {
  provider: string;
  awb: string;
  courierName: string | null;
  trackingUrl: string | null;
  pickupScheduledFor: string | null;
  ndrReason: string | null;
  ndrAction: string | null;
  attempts: number;
}

export interface TrackingRow {
  at: string;
  providerStatus: string;
  mapped: ShipmentStatus | null;
  location: string | null;
}

/** Tracking rows of a shipment (callers check the viewer may see it). */
export async function trackingRows(tx: Tx | Database, shipmentId: string): Promise<TrackingRow[]> {
  const list = await tx
    .select()
    .from(schema.shipmentTrackingEvents)
    .where(sql`${schema.shipmentTrackingEvents.shipmentId} = ${shipmentId}`)
    .orderBy(
      sql`${schema.shipmentTrackingEvents.eventAt} desc, ${schema.shipmentTrackingEvents.id}`,
    )
    .limit(100);
  return list.map((e) => ({
    at: e.eventAt.toISOString(),
    providerStatus: e.providerStatus,
    mapped: e.mappedStatus,
    location: e.locationText,
  }));
}

export function courierInfo(s: typeof schema.shipments.$inferSelect): CourierInfo | null {
  if (!s.awb || !s.provider) return null;
  return {
    provider: s.provider,
    awb: s.awb,
    courierName: s.courierName,
    trackingUrl: s.trackingUrl,
    pickupScheduledFor: s.pickupScheduledFor,
    ndrReason: s.ndrReason,
    ndrAction: s.ndrAction,
    attempts: s.deliveryAttempts,
  };
}

export async function shipmentDetail(
  db: Database,
  actor: Actor,
  shipmentId: string,
): Promise<ShipmentDetailView> {
  const view = await withUserContext(db, { userId: actor.userId }, async (tx) => {
    const [row] = await rows(tx, sql`s.id = ${shipmentId}`, { status: 'all' });
    if (!row) throw notFound('shipment');
    const [orderRow] = await tx
      .select({ userId: schema.orders.userId, address: schema.orders.addressSnapshot })
      .from(schema.orders)
      .where(sql`${schema.orders.id} = ${row.orderId}`);
    const roles = rolesFor(
      { kind: 'user', user: actor },
      { locationId: row.locationId, agentId: row.agentId },
      orderRow!.userId,
    );
    roles.delete('customer');
    if (!roles.size) throw notFound('shipment');
    const [ship] = await tx
      .select()
      .from(schema.shipments)
      .where(sql`${schema.shipments.id} = ${shipmentId}`);
    const [items, events, rets, retItems, proofs, transfers, tracking] = await Promise.all([
      tx.execute(sql`
        select si.id, si.order_item_id, si.quantity, si.held_qty, si.open_box_result, si.reject_reason,
               coalesce(cs.sku_code, ks.sku_code) as sku_code,
               case when si.component_sku_id is null then oi.product_name || ' (' || oi.sku_title || ')'
                    else oi.product_name || ': ' || coalesce(cs.title, '') end as name
          from ${schema.shipmentItems} si
          join ${schema.orderItems} oi on oi.id = si.order_item_id
          join ${schema.skus} ks on ks.id = oi.sku_id
          left join ${schema.skus} cs on cs.id = si.component_sku_id
         where si.shipment_id = ${shipmentId} order by oi.product_name, si.id`) as unknown as Promise<
        Record<string, unknown>[]
      >,
      tx
        .select()
        .from(schema.shipmentEvents)
        .where(sql`${schema.shipmentEvents.shipmentId} = ${shipmentId}`)
        .orderBy(schema.shipmentEvents.id),
      tx
        .select()
        .from(schema.returns)
        .where(sql`${schema.returns.shipmentId} = ${shipmentId}`)
        .orderBy(schema.returns.createdAt),
      tx.execute(sql`
        select ri.id, ri.return_id, ri.quantity, ri.condition, ri.reason, oi.product_name, coalesce(k.title, '') as title
          from ${schema.returnItems} ri join ${schema.returns} r on r.id = ri.return_id
          join ${schema.orderItems} oi on oi.id = ri.order_item_id
          left join ${schema.skus} k on k.id = ri.sku_id
         where r.shipment_id = ${shipmentId}`) as unknown as Promise<Record<string, unknown>[]>,
      tx
        .select()
        .from(schema.deliveryProofs)
        .where(sql`${schema.deliveryProofs.shipmentId} = ${shipmentId}`)
        .orderBy(schema.deliveryProofs.createdAt),
      tx.execute(sql`
        select t.id, t.transfer_no, t.status, l.name as from_name from ${schema.stockTransfers} t
          join ${schema.locations} l on l.id = t.from_location_id
         where t.order_id = ${row.orderId} and t.to_location_id = ${row.locationId} and t.reason = 'consolidation'`) as unknown as Promise<
        Record<string, unknown>[]
      >,
      trackingRows(tx, shipmentId),
    ]);
    const mode = row.mode;
    const next = nextStatuses(mode, row.status).filter((to) =>
      TRANSITIONS[mode].some(
        (e) => e.to === to && e.from.includes(row.status) && e.by.some((w) => roles.has(w)),
      ),
    );
    return {
      ...row,
      duePaise: 0,
      address: (orderRow!.address as AddressSnapshot | null) ?? null,
      items: items.map((i) => ({
        id: i.id as string,
        orderItemId: i.order_item_id as string,
        name: i.name as string,
        skuCode: i.sku_code as string,
        quantity: Number(i.quantity),
        heldQty: Number(i.held_qty),
        openBoxResult: i.open_box_result as ShipmentItemView['openBoxResult'],
        rejectReason: (i.reject_reason as string | null) ?? null,
      })),
      events: events.map((e) => ({
        from: e.fromStatus,
        to: e.toStatus,
        at: e.createdAt.toISOString(),
        reason: e.reason,
        actorType: e.actorType,
      })),
      next,
      as: [...roles],
      codeHint: null as string | null,
      codeLockedUntil: null as string | null,
      otpSendsLeft: null as number | null,
      agents: [] as { id: string; name: string }[],
      returns: rets.map((r) => ({
        id: r.id,
        returnNo: r.returnNo,
        source: r.source,
        status: r.status,
        refundPaise: r.refundPaise,
        items: retItems
          .filter((i) => i.return_id === r.id)
          .map((i) => ({
            returnItemId: i.id as string,
            name: `${i.product_name as string}${i.title ? ` (${i.title as string})` : ''}`,
            quantity: Number(i.quantity),
            condition: (i.condition as string | null) ?? null,
            reason: (i.reason as string | null) ?? null,
          })),
      })),
      proofs: proofs.map((p) => ({
        at: p.createdAt.toISOString(),
        lat: p.lat,
        lng: p.lng,
        photoKeys: p.photoKeys,
        otpVerified: p.otpVerified,
        fallbackReason: p.fallbackReason,
      })),
      consolidation: transfers.map((t) => ({
        transferId: t.id as string,
        transferNo: t.transfer_no as string,
        status: t.status as string,
        from: t.from_name as string,
      })),
      courier: courierInfo(ship!),
      tracking,
    };
  });
  // Explicitly checked above (the viewer works on this shipment): code hints, agents, names.
  const [code] = await db
    .select()
    .from(schema.verificationCodes)
    .where(
      sql`${schema.verificationCodes.shipmentId} = ${shipmentId} and ${schema.verificationCodes.consumedAt} is null`,
    )
    .orderBy(schema.verificationCodes.createdAt);
  if (code) {
    view.codeHint = code.hint;
    view.codeLockedUntil =
      code.lockedUntil && code.lockedUntil > new Date() ? code.lockedUntil.toISOString() : null;
    if (code.kind === 'delivery_otp')
      view.otpSendsLeft = Math.max(0, OTP_MAX_SENDS - code.sendCount);
  }
  if (view.mode === 'own_delivery' && (view.as.includes('staff') || view.as.includes('admin'))) {
    view.agents = await locationAgents(db, view.locationId);
  }
  const [named] = await withAgentNames(db, [view]);
  view.agentName = named!.agentName;
  // Owner connection: payment links are not visible to staff under RLS (D-156).
  if (view.paymentMode === 'pay_at_store') {
    const [due] = (await db.execute(
      sql`select ${shipmentDue(sql`${view.id}::uuid`)} as n`,
    )) as unknown as { n: number }[];
    view.duePaise = Number(due?.n ?? 0);
  }
  return view;
}

/** Delivery agents of a location (owner pool; callers check the viewer works there). */
export async function locationAgents(db: Database, locationId: string) {
  const list = await db
    .select({
      id: schema.profiles.id,
      name: schema.profiles.fullName,
      email: schema.profiles.email,
      phone: schema.profiles.phone,
    })
    .from(schema.userRoles)
    .innerJoin(schema.profiles, sql`${schema.profiles.id} = ${schema.userRoles.userId}`)
    .where(
      sql`${schema.userRoles.role} = 'delivery_agent' and ${schema.userRoles.locationId} = ${locationId}`,
    )
    .orderBy(schema.profiles.fullName, schema.profiles.email);
  // Staff pick an agent by who they are, never by an id (name · email · phone).
  return list.map((a) => ({
    id: a.id,
    name: [a.name, a.email, a.phone].filter(Boolean).join(' · ') || '—',
  }));
}

export interface ReturnQueueRow {
  id: string;
  returnNo: string;
  orderNo: string;
  shipmentId: string | null;
  shipmentNo: string | null;
  locationName: string | null;
  source: string;
  status: string;
  reason: string | null;
  refundPaise: number;
  createdAt: string;
}

/** Returns needing attention at a store (or everywhere, for admins). */
export async function returnsQueue(
  db: Database,
  actor: Actor,
  f: { locationId?: string | null; status?: string | 'open' } = {},
): Promise<ReturnQueueRow[]> {
  if (f.locationId) assertAtLocation(actor, f.locationId, 'staff');
  else if (!isAdmin(actor)) throw forbidden('only admins can see all returns');
  return withUserContext(db, { userId: actor.userId }, async (tx) => {
    const status =
      !f.status || f.status === 'open'
        ? sql`r.status in ('requested', 'approved', 'picked_up')`
        : sql`r.status = ${f.status}`;
    const list = (await tx.execute(sql`
      select r.id, r.return_no, o.order_no, r.shipment_id, s.shipment_no, l.name as location_name,
             r.source, r.status, r.reason, r.refund_paise, r.created_at
        from ${schema.returns} r join ${schema.orders} o on o.id = r.order_id
        left join ${schema.shipments} s on s.id = r.shipment_id
        left join ${schema.locations} l on l.id = s.location_id
       where ${status} ${f.locationId ? sql`and s.location_id = ${f.locationId}` : sql``}
       order by r.created_at limit 200`)) as unknown as Record<string, unknown>[];
    return list.map((r) => ({
      id: r.id as string,
      returnNo: r.return_no as string,
      orderNo: r.order_no as string,
      shipmentId: (r.shipment_id as string | null) ?? null,
      shipmentNo: (r.shipment_no as string | null) ?? null,
      locationName: (r.location_name as string | null) ?? null,
      source: r.source as string,
      status: r.status as string,
      reason: (r.reason as string | null) ?? null,
      refundPaise: Number(r.refund_paise),
      createdAt: new Date(r.created_at as string).toISOString(),
    }));
  });
}

export interface RefundQueueRow {
  id: string;
  orderNo: string;
  amountPaise: number;
  status: string;
  method: string;
  reason: string;
  attempts: number;
  lastError: string | null;
  createdAt: string;
}

/** Admin: refunds that failed or wait for a manual payout. */
export async function refundsQueue(
  db: Database,
  actor: Actor,
  f: { status?: 'open' | 'all' } = {},
): Promise<RefundQueueRow[]> {
  if (!isAdmin(actor)) throw forbidden('only admins can see refunds');
  return withUserContext(db, { userId: actor.userId }, async (tx) => {
    const list = (await tx.execute(sql`
      select f.id, o.order_no, f.amount_paise, f.status, f.method, f.reason, f.attempts, f.last_error, f.created_at
        from ${schema.refunds} f join ${schema.orders} o on o.id = f.order_id
       where ${f.status === 'all' ? sql`true` : sql`f.status <> 'processed'`}
       order by f.created_at desc limit 200`)) as unknown as Record<string, unknown>[];
    return list.map((r) => ({
      id: r.id as string,
      orderNo: r.order_no as string,
      amountPaise: Number(r.amount_paise),
      status: r.status as string,
      method: r.method as string,
      reason: r.reason as string,
      attempts: Number(r.attempts),
      lastError: (r.last_error as string | null) ?? null,
      createdAt: new Date(r.created_at as string).toISOString(),
    }));
  });
}

export interface CourierQueueRow extends FulfilmentRow {
  provider: string | null;
  awb: string | null;
  courierName: string | null;
  ndrReason: string | null;
  ndrAction: string | null;
  attempts: number;
  lastScan: string | null;
  lastScanAt: string | null;
}

export type CourierQueueFilter = 'ndr' | 'rto' | 'transit' | 'stuck';

/**
 * Admin courier queue (SPEC §9.4): NDRs waiting for a decision, returns to origin on the way,
 * parcels in transit, and booked parcels the courier has not collected after a day.
 */
export async function courierQueue(
  db: Database,
  actor: Actor,
  filter: CourierQueueFilter,
  now = new Date(),
): Promise<CourierQueueRow[]> {
  if (!isAdmin(actor)) throw forbidden('only admins can see the courier queue');
  const where =
    filter === 'ndr'
      ? sql`s.status = 'ndr'`
      : filter === 'rto'
        ? sql`s.status = 'rto_initiated'`
        : filter === 'transit'
          ? sql`s.status in ('picked_up_by_courier', 'in_transit', 'out_for_delivery')`
          : sql`s.status = 'awb_assigned' and s.updated_at < ${new Date(now.getTime() - 86_400_000).toISOString()}::timestamptz`;
  return withUserContext(db, { userId: actor.userId }, async (tx) => {
    const base = await rows(tx, sql`s.mode = 'courier' and ${where}`, {
      status: 'all',
      limit: 200,
    });
    if (!base.length) return [];
    const extra = (await tx.execute(sql`
      select s.id, s.provider, s.awb, s.courier_name, s.ndr_reason, s.ndr_action, s.delivery_attempts,
             te.provider_status, te.event_at
        from ${schema.shipments} s
        left join lateral (
          select provider_status, event_at from ${schema.shipmentTrackingEvents}
           where shipment_id = s.id order by event_at desc limit 1) te on true
       where s.id = any(${uuidArray(base.map((b) => b.id))})`)) as unknown as Record<
      string,
      unknown
    >[];
    const by = new Map(extra.map((e) => [e.id as string, e]));
    return base.map((b) => {
      const e = by.get(b.id) ?? {};
      return {
        ...b,
        provider: (e.provider as string | null) ?? null,
        awb: (e.awb as string | null) ?? null,
        courierName: (e.courier_name as string | null) ?? null,
        ndrReason: (e.ndr_reason as string | null) ?? null,
        ndrAction: (e.ndr_action as string | null) ?? null,
        attempts: Number(e.delivery_attempts ?? 0),
        lastScan: (e.provider_status as string | null) ?? null,
        lastScanAt: e.event_at ? new Date(e.event_at as string).toISOString() : null,
      };
    });
  });
}
