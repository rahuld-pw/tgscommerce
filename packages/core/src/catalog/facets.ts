import { type Executor, sql } from '@gk/db';
import type { CatalogTermKind } from '@gk/validators';
import { uuidArray } from '../sql';
import { postgresSearch, type SearchProvider } from './search';
import { KIND_ORDER, type TermFacet } from './terms';

/** Which filter values a listing can usefully offer (D-143). */
export interface ListingFacets {
  /** Board, subject, … values carried by at least one product in scope, with counts. */
  terms: TermFacet[];
  /** Slugs of schools that at least one product in scope is marked for. */
  schoolSlugs: string[];
  /** Classes (grades) that at least one product in scope is marked for. */
  grades: number[];
  hasKits: boolean;
  hasItems: boolean;
  hasOwnBrand: boolean;
}

/**
 * Filter values present among the active products (with an active SKU) of a listing's scope:
 * its category subtree and search text. Other chosen filters do not narrow the options, so
 * shoppers can switch between values without first clearing one.
 */
export async function listingFacets(
  db: Executor,
  scope: { categorySlug?: string; q?: string },
  opts: { search?: SearchProvider } = {},
): Promise<ListingFacets> {
  const empty: ListingFacets = {
    terms: [],
    schoolSlugs: [],
    grades: [],
    hasKits: false,
    hasItems: false,
    hasOwnBrand: false,
  };
  const conds = [
    sql`p.status = 'active'`,
    sql`not p.kit_only`,
    sql`exists (select 1 from skus s where s.product_id = p.id and s.active)`,
  ];
  if (scope.q?.trim()) {
    const hits = await (opts.search ?? postgresSearch).search(db, scope.q);
    if (!hits.length) return empty;
    conds.push(sql`p.id = any(${uuidArray(hits.map((h) => h.productId))})`);
  }
  if (scope.categorySlug) {
    conds.push(sql`exists (select 1 from categories c, categories root
      where c.id = p.category_id and root.slug = ${scope.categorySlug}
        and (c.path = root.path or c.path like root.path || '/%'))`);
  }
  const where = sql.join(conds, sql` and `);
  const scoped = sql`select p.id, p.type, p.private_label from products p where ${where}`;

  const [kinds, terms, schools, grades] = await Promise.all([
    db.execute(sql`with sp as (${scoped})
      select bool_or(type = 'kit') as kits, bool_or(type = 'standard') as items,
        bool_or(private_label) as own from sp`),
    db.execute(sql`with sp as (${scoped})
      select t.kind, t.name, t.slug, count(distinct sp.id)::int as count
      from sp join product_terms pt on pt.product_id = sp.id
      join catalog_terms t on t.id = pt.term_id and t.active
      group by t.id, t.kind, t.name, t.slug, t.sort
      order by ${KIND_ORDER}, t.sort, t.name`),
    db.execute(sql`with sp as (${scoped})
      select distinct s.slug from sp join product_schools ps on ps.product_id = sp.id
      join schools s on s.id = ps.school_id`),
    db.execute(sql`with sp as (${scoped})
      select distinct pg.grade::int as grade from sp join product_grades pg on pg.product_id = sp.id
      order by 1`),
  ]);
  const k = (
    kinds as unknown as { kits: boolean | null; items: boolean | null; own: boolean | null }[]
  )[0];
  const facets: TermFacet[] = [];
  for (const r of terms as unknown as {
    kind: CatalogTermKind;
    name: string;
    slug: string;
    count: number;
  }[]) {
    let f = facets.find((x) => x.kind === r.kind);
    if (!f) facets.push((f = { kind: r.kind, terms: [] }));
    f.terms.push({ name: r.name, slug: r.slug, count: r.count });
  }
  return {
    terms: facets,
    schoolSlugs: (schools as unknown as { slug: string }[]).map((r) => r.slug),
    grades: (grades as unknown as { grade: number }[]).map((r) => r.grade),
    hasKits: !!k?.kits,
    hasItems: !!k?.items,
    hasOwnBrand: !!k?.own,
  };
}
