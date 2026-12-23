import { PricingError } from './errors';
import { assertPaise } from './money';

export type ServiceMode = 'pickup' | 'own_delivery' | 'courier';

export interface ShippingRule {
  id: string;
  mode: ServiceMode;
  weightFromG: number;
  /** Exclusive upper bound; null = no limit. */
  weightToG: number | null;
  feePaise: number;
  /** The fee covers the first `stepG` above weightFromG; each further started step adds stepFeePaise. */
  stepG: number | null;
  stepFeePaise: number | null;
  /** Shipment merchandise value (after discounts) at or above which delivery is free. */
  freeAbovePaise: number | null;
  priority: number;
}

export interface ShippingFee {
  ruleId: string | null;
  /** Fee before any free-shipping coupon. */
  feePaise: number;
  /** True when the rule's free-above threshold waived the fee. */
  freeByThreshold: boolean;
  /** The matched rule's free-above threshold while it still charges a fee (D-153), else null. */
  freeAbovePaise: number | null;
}

/**
 * Fee for one shipment. Picks the matching rule (mode, weightFromG ≤ weight < weightToG) with the
 * highest priority, then the narrowest band. Pickup with no rule is free; any other mode with no
 * rule is a configuration error.
 */
export function shippingFee(
  rules: readonly ShippingRule[],
  mode: ServiceMode,
  weightG: number,
  merchandisePaise: number,
): ShippingFee {
  if (!Number.isInteger(weightG) || weightG < 0) throw new RangeError('weight must be ≥ 0 g');
  assertPaise(merchandisePaise, 'merchandisePaise');
  const rule = rules
    .filter(
      (r) =>
        r.mode === mode &&
        weightG >= r.weightFromG &&
        (r.weightToG === null || weightG < r.weightToG),
    )
    .sort((a, b) => b.priority - a.priority || b.weightFromG - a.weightFromG || cmp(a.id, b.id))[0];
  if (!rule) {
    if (mode === 'pickup')
      return { ruleId: null, feePaise: 0, freeByThreshold: false, freeAbovePaise: null };
    throw new PricingError('no_shipping_rule', `${mode} ${weightG}g`);
  }
  let fee = rule.feePaise;
  if (rule.stepG && rule.stepG > 0 && rule.stepFeePaise) {
    const extraSteps = Math.max(0, Math.ceil((weightG - rule.weightFromG) / rule.stepG) - 1);
    fee += extraSteps * rule.stepFeePaise;
  }
  if (fee > 0 && rule.freeAbovePaise !== null && merchandisePaise >= rule.freeAbovePaise)
    return { ruleId: rule.id, feePaise: 0, freeByThreshold: true, freeAbovePaise: null };
  return {
    ruleId: rule.id,
    feePaise: fee,
    freeByThreshold: false,
    freeAbovePaise: fee > 0 ? rule.freeAbovePaise : null,
  };
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
