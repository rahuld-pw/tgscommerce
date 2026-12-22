import { assertPaise, mulDiv, percentOf } from './money';

export interface KitComponentInput {
  componentSkuId: string;
  quantity: number;
  optional: boolean;
  /** Current selling price of one unit of the component (GST-inclusive paise). */
  unitPricePaise: number;
  unitMrpPaise: number;
}

export interface KitPricingInput {
  pricingMode: 'fixed' | 'components_minus_discount';
  /** Kit SKU selling price; used when pricingMode = fixed. */
  fixedPricePaise?: number;
  discount?: { type: 'percent' | 'flat'; value: number } | null;
  components: KitComponentInput[];
  /** Optional components the customer removed. */
  deselectedComponentIds?: readonly string[];
}

export interface KitPrice {
  /** What the customer pays for one kit (before offers/coupons, which Phase 4 applies). */
  pricePaise: number;
  /** Sum of selected components' MRP, for strike-through display. */
  mrpPaise: number;
  /** Sum of selected components' selling prices. */
  selectedComponentsPaise: number;
  /** Price reduction caused by deselection (0 when nothing removed). */
  deselectionCreditPaise: number;
  selectedComponentIds: string[];
}

export class KitConfigError extends Error {
  constructor(
    public readonly code:
      'component_not_optional' | 'unknown_component' | 'empty_kit' | 'missing_fixed_price',
    public readonly componentSkuId?: string,
  ) {
    super(code);
    this.name = 'KitConfigError';
  }
}

/**
 * Price one kit.
 *
 * - components_minus_discount: Σ(selected component price × qty) − kit discount
 *   (percent of that sum, or flat capped at the sum).
 * - fixed: the fixed kit price; deselecting an optional component reduces it by that
 *   component's selling value scaled by (fixed price ÷ full components value), so the kit's
 *   discount ratio is preserved (DECISIONS D-025).
 *
 * Only optional components may be deselected; at least one component must remain.
 */
export function priceKit(input: KitPricingInput): KitPrice {
  const deselected = new Set(input.deselectedComponentIds ?? []);
  const known = new Set(input.components.map((c) => c.componentSkuId));
  for (const id of deselected)
    if (!known.has(id)) throw new KitConfigError('unknown_component', id);

  let fullValue = 0;
  let selectedValue = 0;
  let selectedMrp = 0;
  const selectedIds: string[] = [];
  for (const c of input.components) {
    assertPaise(c.unitPricePaise, 'unitPricePaise');
    assertPaise(c.unitMrpPaise, 'unitMrpPaise');
    if (!Number.isInteger(c.quantity) || c.quantity <= 0)
      throw new RangeError('component quantity must be a positive integer');
    const value = c.unitPricePaise * c.quantity;
    fullValue += value;
    if (deselected.has(c.componentSkuId)) {
      if (!c.optional) throw new KitConfigError('component_not_optional', c.componentSkuId);
      continue;
    }
    selectedValue += value;
    selectedMrp += c.unitMrpPaise * c.quantity;
    selectedIds.push(c.componentSkuId);
  }
  // A packed kit (D-124) has no components: only a fixed price makes sense for it.
  const packed = input.components.length === 0;
  if (selectedIds.length === 0 && (!packed || input.pricingMode !== 'fixed'))
    throw new KitConfigError('empty_kit');

  if (input.pricingMode === 'fixed') {
    if (input.fixedPricePaise === undefined) throw new KitConfigError('missing_fixed_price');
    assertPaise(input.fixedPricePaise, 'fixedPricePaise');
    const removedValue = fullValue - selectedValue;
    const credit =
      fullValue === 0
        ? 0
        : Math.min(input.fixedPricePaise, mulDiv(removedValue, input.fixedPricePaise, fullValue));
    const price = input.fixedPricePaise - credit;
    return {
      pricePaise: price,
      mrpPaise: Math.max(selectedMrp, price),
      selectedComponentsPaise: selectedValue,
      deselectionCreditPaise: credit,
      selectedComponentIds: selectedIds,
    };
  }

  const fullPrice = applyKitDiscount(fullValue, input.discount);
  const price = applyKitDiscount(selectedValue, input.discount);
  return {
    pricePaise: price,
    mrpPaise: Math.max(selectedMrp, price),
    selectedComponentsPaise: selectedValue,
    deselectionCreditPaise: fullPrice - price,
    selectedComponentIds: selectedIds,
  };
}

function applyKitDiscount(value: number, discount: KitPricingInput['discount']): number {
  if (!discount) return value;
  if (discount.type === 'percent') {
    if (discount.value < 0 || discount.value > 10_000)
      throw new RangeError('percent discount must be 0..10000 bp');
    return value - percentOf(value, discount.value);
  }
  assertPaise(discount.value, 'flat discount');
  return Math.max(0, value - discount.value);
}
