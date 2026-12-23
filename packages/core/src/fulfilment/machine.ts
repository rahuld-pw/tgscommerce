/**
 * Shipment state machines (PLAN §D.1–D.3) as plain data, plus order status derivation (§D.4).
 * Pure: no I/O. `transition()` in ./transition.ts enforces these tables.
 */
export type ShipmentStatus =
  | 'awaiting_transfer'
  /** Back-ordered (D-160): paid, waiting for stock to arrive at its location. */
  | 'awaiting_stock'
  | 'confirmed'
  | 'packing'
  | 'ready_for_pickup'
  | 'ready_to_ship'
  | 'awb_assigned'
  | 'picked_up_by_courier'
  | 'in_transit'
  | 'out_for_delivery'
  | 'delivered'
  | 'delivery_failed'
  | 'rescheduled'
  | 'rejected_at_door'
  | 'ndr'
  | 'rto_initiated'
  | 'rto_delivered'
  | 'expired'
  | 'cancelled';

export type FulfilmentMode = 'pickup' | 'own_delivery' | 'courier';

export type OrderStatus =
  | 'placed'
  | 'confirmed'
  | 'partially_shipped'
  | 'shipped'
  | 'partially_delivered'
  | 'delivered'
  | 'cancelled'
  | 'returned';

/**
 * Who may take an edge, relative to the shipment: staff/manager of its location, its assigned
 * agent, the customer who placed the order, a central/super admin, or the system (jobs,
 * webhooks, internal follow-ups such as a consolidation transfer arriving).
 */
export type Who = 'staff' | 'manager' | 'agent' | 'customer' | 'admin' | 'system';

interface Edge {
  from: readonly ShipmentStatus[];
  to: ShipmentStatus;
  by: readonly Who[];
}

const BEFORE_PACKING = ['awaiting_transfer', 'awaiting_stock', 'confirmed'] as const;

const PICKUP: readonly Edge[] = [
  { from: ['awaiting_transfer', 'awaiting_stock'], to: 'confirmed', by: ['system'] },
  { from: ['confirmed'], to: 'packing', by: ['staff', 'admin'] },
  { from: ['packing'], to: 'ready_for_pickup', by: ['staff', 'admin'] },
  // Handover at the store, only after the pickup code matched (the service checks it).
  { from: ['ready_for_pickup'], to: 'delivered', by: ['staff', 'admin'] },
  { from: BEFORE_PACKING, to: 'cancelled', by: ['customer', 'admin', 'system'] },
  { from: ['packing', 'ready_for_pickup'], to: 'cancelled', by: ['admin', 'system'] },
  { from: ['ready_for_pickup'], to: 'expired', by: ['system'] },
];

const OWN_DELIVERY: readonly Edge[] = [
  { from: ['awaiting_transfer', 'awaiting_stock'], to: 'confirmed', by: ['system'] },
  { from: ['confirmed'], to: 'packing', by: ['staff', 'admin'] },
  { from: ['packing', 'rescheduled'], to: 'out_for_delivery', by: ['staff', 'agent', 'admin'] },
  // OTP verified by the agent, or the admin fallback (reason + photo).
  { from: ['out_for_delivery'], to: 'delivered', by: ['agent', 'admin'] },
  { from: ['out_for_delivery'], to: 'rejected_at_door', by: ['agent'] },
  { from: ['out_for_delivery'], to: 'delivery_failed', by: ['agent', 'admin'] },
  { from: ['delivery_failed'], to: 'rescheduled', by: ['staff', 'customer', 'admin'] },
  { from: BEFORE_PACKING, to: 'cancelled', by: ['customer', 'admin', 'system'] },
  { from: ['packing', 'delivery_failed', 'rescheduled'], to: 'cancelled', by: ['admin'] },
];

const COURIER: readonly Edge[] = [
  { from: ['awaiting_transfer', 'awaiting_stock'], to: 'confirmed', by: ['system'] },
  { from: ['confirmed'], to: 'packing', by: ['staff', 'admin'] },
  { from: ['packing'], to: 'ready_to_ship', by: ['staff', 'admin'] },
  { from: ['ready_to_ship'], to: 'awb_assigned', by: ['staff', 'admin', 'system'] },
  { from: ['awb_assigned'], to: 'picked_up_by_courier', by: ['staff', 'admin', 'system'] },
  { from: ['picked_up_by_courier'], to: 'in_transit', by: ['system', 'admin'] },
  { from: ['in_transit', 'ndr'], to: 'out_for_delivery', by: ['system', 'admin'] },
  { from: ['out_for_delivery'], to: 'delivered', by: ['system', 'admin'] },
  { from: ['in_transit', 'out_for_delivery'], to: 'ndr', by: ['system', 'admin'] },
  {
    from: ['picked_up_by_courier', 'in_transit', 'out_for_delivery', 'ndr'],
    to: 'rto_initiated',
    by: ['system', 'admin'],
  },
  { from: ['rto_initiated'], to: 'rto_delivered', by: ['system', 'staff', 'admin'] },
  { from: BEFORE_PACKING, to: 'cancelled', by: ['customer', 'admin', 'system'] },
  { from: ['packing', 'ready_to_ship', 'awb_assigned'], to: 'cancelled', by: ['admin'] },
];

export const TRANSITIONS: Readonly<Record<FulfilmentMode, readonly Edge[]>> = {
  pickup: PICKUP,
  own_delivery: OWN_DELIVERY,
  courier: COURIER,
};

export const TERMINAL: ReadonlySet<ShipmentStatus> = new Set([
  'delivered',
  'rejected_at_door',
  'rto_delivered',
  'expired',
  'cancelled',
]);

/** Who may move a shipment of `mode` from `from` to `to` (empty: the move is illegal). */
export function allowedBy(mode: FulfilmentMode, from: ShipmentStatus, to: ShipmentStatus): Who[] {
  const out = new Set<Who>();
  for (const e of TRANSITIONS[mode])
    if (e.to === to && e.from.includes(from)) e.by.forEach((w) => out.add(w));
  return [...out];
}

export function nextStatuses(mode: FulfilmentMode, from: ShipmentStatus): ShipmentStatus[] {
  return [...new Set(TRANSITIONS[mode].filter((e) => e.from.includes(from)).map((e) => e.to))];
}

/**
 * Stock moments (PLAN §D): the goods leave the location (stock is committed: on hand and
 * reserved both drop) at handover for pickups, when the agent leaves for own delivery and when
 * the courier collects. Before that a cancellation just releases the hold.
 */
export function commitsStock(mode: FulfilmentMode, to: ShipmentStatus): boolean {
  if (mode === 'pickup') return to === 'delivered';
  if (mode === 'own_delivery') return to === 'out_for_delivery';
  return to === 'picked_up_by_courier';
}

/** Statuses customers see as "on the way / ready" (ready_for_pickup counts, DECISIONS D-069). */
const SHIPPED: ReadonlySet<ShipmentStatus> = new Set([
  'ready_for_pickup',
  'out_for_delivery',
  'picked_up_by_courier',
  'in_transit',
  'ndr',
  'delivery_failed',
  'rescheduled',
]);

const GONE: ReadonlySet<ShipmentStatus> = new Set(['cancelled', 'expired']);
/** Done from the customer's point of view: delivered, or ended with the goods back with us. */
const ENDED_BACK: ReadonlySet<ShipmentStatus> = new Set(['rejected_at_door', 'rto_delivered']);

export interface ShipmentSnapshot {
  status: ShipmentStatus;
  /** True when every accepted unit of the shipment came back through returns. */
  fullyReturned?: boolean;
}

/** Order status from its shipments (PLAN §D.4). */
export function deriveOrderStatus(shipments: readonly ShipmentSnapshot[]): OrderStatus {
  const live = shipments.filter((s) => !GONE.has(s.status));
  if (!shipments.length || !live.length) return 'cancelled';
  const done = live.filter((s) => s.status === 'delivered' || ENDED_BACK.has(s.status));
  const delivered = live.filter((s) => s.status === 'delivered');
  if (done.length === live.length) {
    if (!delivered.length) return 'cancelled';
    if (delivered.every((s) => s.fullyReturned)) return 'returned';
    return 'delivered';
  }
  if (delivered.length) return 'partially_delivered';
  const shipped = live.filter((s) => SHIPPED.has(s.status) || ENDED_BACK.has(s.status));
  if (shipped.length === live.length) return 'shipped';
  if (shipped.length) return 'partially_shipped';
  if (
    live.some(
      (s) =>
        s.status !== 'awaiting_transfer' &&
        s.status !== 'awaiting_stock' &&
        s.status !== 'confirmed',
    )
  )
    return 'confirmed';
  return 'placed';
}
