import type { BadgeTone } from '@gk/ui';
import type { ShipmentStatus } from '@gk/core';

export function shipmentTone(s: ShipmentStatus): BadgeTone {
  if (['delivered', 'collected'].includes(s)) return 'success';
  if (['cancelled', 'expired', 'rto_delivered'].includes(s)) return 'danger';
  if (['delivery_failed', 'ndr', 'rejected_at_door', 'rto_initiated', 'rto_in_transit'].includes(s))
    return 'warning';
  if (s === 'confirmed') return 'brand';
  if (['packing', 'awaiting_transfer', 'awaiting_stock'].includes(s)) return 'neutral';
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
