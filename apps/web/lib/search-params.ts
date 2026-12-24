import type { ListFilters } from '@gk/core';
import { productListQuerySchema, type ProductListQuery } from '@gk/validators';

type Raw = Record<string, string | string[] | undefined>;

/** Parse listing filters from page searchParams; invalid values are dropped, not errors. */
export function listingQuery(
  raw: Raw,
  /** The shopper's shop-wide choice: "pickup" filters to items they can collect, unless the URL says `mode=any`. */
  shopMode?: 'delivery' | 'pickup',
): Omit<ProductListQuery, 'pincode'> {
  const flat: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    const s = Array.isArray(v) ? v[0] : v;
    if (s !== undefined && s !== '') flat[k] = s;
  }
  // Price filters are entered in rupees.
  for (const k of ['minPrice', 'maxPrice'] as const)
    if (flat[k]) flat[k] = String(Math.round(Number(flat[k]) * 100));
  const out: Record<string, unknown> = { page: 1, pageSize: 24 };
  const shape = productListQuerySchema.shape;
  for (const [k, v] of Object.entries(flat)) {
    if (k === 'pincode' || !(k in shape)) continue;
    const r = shape[k as keyof typeof shape].safeParse(v);
    if (r.success) out[k] = r.data;
  }
  if (shopMode === 'pickup' && !out.mode && flat.mode !== 'any') out.mode = 'pickup';
  return out as Omit<ProductListQuery, 'pincode'>;
}

export function withParams(
  base: string,
  params: Record<string, string | number | undefined>,
): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params))
    if (v !== undefined && v !== '') sp.set(k, String(v));
  const qs = sp.toString();
  return qs ? `${base}?${qs}` : base;
}

/** API/page query names → core listProducts filters (prices in paise). */
export function toListFilters(q: Omit<ProductListQuery, 'pincode'>): ListFilters {
  return {
    q: q.q,
    categorySlug: q.category,
    schoolSlug: q.school,
    grade: q.grade,
    terms: {
      board: q.board,
      stream: q.stream,
      subject: q.subject,
      medium: q.medium,
      publisher: q.publisher,
      section: q.section,
    },
    minPricePaise: q.minPrice,
    maxPricePaise: q.maxPrice,
    mode: q.mode,
    type: q.type,
    ownBrand: q.own === '1',
    brand: q.brand,
    sort: q.sort,
    page: q.page,
    pageSize: q.pageSize,
  };
}
