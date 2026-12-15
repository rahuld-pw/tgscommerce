/** Who an offer or coupon applies to. Matching is pure; the caller supplies each line's targets. */
export type ScopeKind = 'all' | 'category' | 'product' | 'sku' | 'kit' | 'school' | 'grade';

export interface ScopeRule {
  scope: ScopeKind;
  /** category / product / sku / kit (the kit's SKU id) / school id. */
  refId: string | null;
  grade: number | null;
}

export interface LineTargets {
  skuId: string;
  productId: string;
  /** The product's category and all its ancestors (so a parent-category scope matches). */
  categoryIds: readonly string[];
  /** Schools the product is linked to (product_schools, a kit's school). */
  schoolIds: readonly string[];
  /** Grades the product is linked to (product_grades, a kit's grade). */
  grades: readonly number[];
  isKit: boolean;
}

/** A line matches when any rule matches. No rules = everything (DECISIONS D-046). */
export function matchesScopes(rules: readonly ScopeRule[], t: LineTargets): boolean {
  if (rules.length === 0) return true;
  return rules.some((r) => matchesScope(r, t));
}

export function matchesScope(r: ScopeRule, t: LineTargets): boolean {
  switch (r.scope) {
    case 'all':
      return true;
    case 'category':
      return r.refId !== null && t.categoryIds.includes(r.refId);
    case 'product':
      return r.refId === t.productId;
    case 'sku':
      return r.refId === t.skuId;
    case 'kit':
      return t.isKit && r.refId === t.skuId;
    case 'school':
      return r.refId !== null && t.schoolIds.includes(r.refId);
    case 'grade':
      return r.grade !== null && t.grades.includes(r.grade);
  }
}
