import { apportion } from '@gk/pricing';

/**
 * Refund values for part of an order line (DECISIONS D-070). Pure.
 *
 * A line's paid amount (`lineTotalPaise`, after offers and coupon, GST-inclusive) is spread
 * evenly over its units with cumulative flooring, so refunding units one by one or all at once
 * gives the same total and the last unit takes the remainder: refunding every unit returns the
 * line total exactly.
 */
export function unitsValue(
  lineTotal: number,
  totalUnits: number,
  already: number,
  units: number,
): number {
  if (totalUnits <= 0 || units <= 0) return 0;
  const a = Math.min(already, totalUnits);
  const b = Math.min(already + units, totalUnits);
  return Math.floor((lineTotal * b) / totalUnits) - Math.floor((lineTotal * a) / totalUnits);
}

export interface KitComponentSnap {
  skuId: string;
  quantity: number;
  selected: boolean;
  unitPricePaise: number;
}

/**
 * How a kit line's paid amount splits over its selected components, weighted by each
 * component's shelf price × quantity at order time (largest remainder, exact).
 */
export function kitComponentValues(
  lineTotal: number,
  components: readonly KitComponentSnap[],
): Map<string, number> {
  const sel = components.filter((c) => c.selected);
  if (!sel.length) return new Map();
  const priced = sel.map((c) => Math.max(0, c.unitPricePaise) * c.quantity);
  const shares = apportion(lineTotal, priced.some((w) => w > 0) ? priced : sel.map(() => 1));
  const out = new Map<string, number>();
  sel.forEach((c, i) => out.set(c.skuId, (out.get(c.skuId) ?? 0) + shares[i]!));
  return out;
}

export interface RefundableUnit {
  lineTotalPaise: number;
  /** Units in the line (for a kit component: component qty × kit qty). */
  totalUnits: number;
  /** Units of the same line (or component) already refunded. */
  alreadyRefunded: number;
  units: number;
}

export const refundFor = (u: RefundableUnit): number =>
  unitsValue(u.lineTotalPaise, u.totalUnits, u.alreadyRefunded, u.units);
