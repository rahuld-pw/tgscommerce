import type { ShipmentStatus } from '@gk/core';

export function shipmentTone(s: ShipmentStatus): 'neutral' | 'success' | 'warning' | 'info' {
  if (s === 'delivered') return 'success';
  if (['delivery_failed', 'ndr', 'rejected_at_door', 'cancelled', 'expired'].includes(s))
    return 'warning';
  if (['confirmed', 'packing', 'awaiting_transfer'].includes(s)) return 'neutral';
  return 'info';
}

export const STORE_FILTERS = [
  'open',
  'confirmed',
  'packing',
  'ready_for_pickup',
  'ready_to_ship',
  'awb_assigned',
  'out_for_delivery',
  'delivery_failed',
  'all',
] as const;
export type StoreFilter = (typeof STORE_FILTERS)[number];

export const readFilter = (v: unknown): StoreFilter =>
  STORE_FILTERS.includes(v as StoreFilter) ? (v as StoreFilter) : 'open';

/** "Ask the customer" link for a phone number. */
export const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;
