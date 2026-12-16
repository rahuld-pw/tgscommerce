import type { CourierStatus } from './types';

/**
 * Provider statuses → our courier states. Anything not listed (booked, manifested, pickup
 * scheduled, delays, lost/damaged …) maps to null: it is stored on the timeline but does not
 * move the shipment; lost or damaged parcels are handled by an admin (DECISIONS D-080).
 */
const norm = (s: string) =>
  s
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '');

const SHIPROCKET_BY_LABEL: Record<string, CourierStatus> = {
  PICKED_UP: 'picked_up_by_courier',
  SHIPPED: 'picked_up_by_courier',
  HANDOVER_TO_COURIER: 'picked_up_by_courier',
  IN_TRANSIT: 'in_transit',
  REACHED_AT_DESTINATION: 'in_transit',
  REACHED_AT_DESTINATION_HUB: 'in_transit',
  REACHED_WAREHOUSE: 'in_transit',
  MISROUTED: 'in_transit',
  IN_FLIGHT: 'in_transit',
  OUT_FOR_DELIVERY: 'out_for_delivery',
  DELIVERED: 'delivered',
  UNDELIVERED: 'ndr',
  ISSUE_RELATED_TO_THE_RECIPIENT: 'ndr',
  RTO_INITIATED: 'rto_initiated',
  RTO_ACKNOWLEDGED: 'rto_initiated',
  RTO_IN_TRANSIT: 'rto_initiated',
  RTO_IN_INTRANSIT: 'rto_initiated',
  RTO_NDR: 'rto_initiated',
  RTO_OFD: 'rto_initiated',
  REACHED_BACK_AT_SELLER_CITY: 'rto_initiated',
  RTO_DELIVERED: 'rto_delivered',
  CANCELED: 'cancelled',
  CANCELLED: 'cancelled',
};

/** Shiprocket's numeric shipment status ids, used when the label is missing. */
const SHIPROCKET_BY_ID: Record<number, CourierStatus> = {
  6: 'picked_up_by_courier',
  7: 'delivered',
  8: 'cancelled',
  9: 'rto_initiated',
  10: 'rto_delivered',
  14: 'rto_initiated',
  17: 'out_for_delivery',
  18: 'in_transit',
  21: 'ndr',
  38: 'in_transit',
  40: 'rto_initiated',
  41: 'rto_initiated',
  42: 'picked_up_by_courier',
  46: 'rto_initiated',
  48: 'in_transit',
  51: 'picked_up_by_courier',
  77: 'ndr',
  78: 'rto_initiated',
};

export function mapShiprocketStatus(
  label: string | null | undefined,
  id?: number | string | null,
): CourierStatus | null {
  if (label) {
    const m = SHIPROCKET_BY_LABEL[norm(label)];
    if (m) return m;
  }
  const n = Number(id);
  return Number.isFinite(n) ? (SHIPROCKET_BY_ID[n] ?? null) : null;
}

/**
 * Delhivery: StatusType UD (forward), PU (picked up), DL (delivered / RTO delivered), RT
 * (return), CN (cancelled), PP (pickup pending). Undelivered attempts carry an `EOD-` scan code.
 */
export function mapDelhiveryStatus(
  statusType: string | null | undefined,
  status: string | null | undefined,
  code?: string | null,
): CourierStatus | null {
  const t = norm(statusType ?? '');
  const s = norm(status ?? '');
  if (t === 'CN' || s === 'CANCELLED' || s === 'CANCELED') return 'cancelled';
  if (t === 'DL') return s === 'RTO' || s === 'RTO_DELIVERED' ? 'rto_delivered' : 'delivered';
  if (t === 'RT') return s === 'RTO' || s === 'DELIVERED' ? 'rto_delivered' : 'rto_initiated';
  if (t === 'PU') return 'picked_up_by_courier';
  if (t === 'UD') {
    if (code && /^EOD-/i.test(code) && s !== 'DISPATCHED') return 'ndr';
    if (s === 'DISPATCHED') return 'out_for_delivery';
    if (s === 'IN_TRANSIT' || s === 'PENDING') return 'in_transit';
    return null;
  }
  return null;
}
