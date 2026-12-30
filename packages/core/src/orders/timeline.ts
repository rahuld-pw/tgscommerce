import type { schema } from '@gk/db';

type ShipmentStatus = (typeof schema.shipments.$inferSelect)['status'];

/**
 * What the customer's timelines show (D-202). Two internal steps can mean one thing to a
 * customer (a courier booking is "ready to ship" again), and a courier often reports one scan
 * twice (the scan itself and its "current status"). Neither should appear as two rows.
 */

/** Statuses that read the same as another to a customer. */
const SAME_AS: Partial<Record<ShipmentStatus, ShipmentStatus>> = {
  awb_assigned: 'ready_to_ship',
};

/** Drops a status row that repeats the row before it (after the aliases above). */
export function customerEvents<T extends { status: ShipmentStatus }>(rows: readonly T[]): T[] {
  const out: T[] = [];
  for (const r of rows) {
    const prev = out.at(-1);
    if (prev && (SAME_AS[prev.status] ?? prev.status) === (SAME_AS[r.status] ?? r.status)) continue;
    out.push(r);
  }
  return out;
}

const norm = (x: string) =>
  x
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, ' ');
/** Scans this close together with the same status are one scan. */
const SAME_SCAN_MS = 10 * 60_000;

/** Merges a courier scan with the one before it when both say the same thing at about the same
 * time; the copy with a place wins. Rows are oldest first. */
export function customerScans<
  T extends { at: string | Date; status: string; location: string | null },
>(rows: readonly T[]): T[] {
  const out: T[] = [];
  for (const r of rows) {
    const prev = out.at(-1);
    if (
      prev &&
      norm(prev.status) === norm(r.status) &&
      Math.abs(new Date(r.at).getTime() - new Date(prev.at).getTime()) <= SAME_SCAN_MS &&
      (!prev.location || !r.location || prev.location === r.location)
    ) {
      if (!prev.location && r.location) out[out.length - 1] = r;
      continue;
    }
    out.push(r);
  }
  return out;
}
