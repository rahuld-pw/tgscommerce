import { type Executor, schema, sql } from '@gk/db';
import { listProducts, type ProductCard } from './queries';
import { normaliseQuery } from './query-words';

/** Instant search (D-187): what the search box shows while a shopper types. */
export interface SearchSuggestions {
  query: string;
  products: ProductCard[];
  categories: { name: string; slug: string }[];
  schools: { name: string; slug: string; city: string }[];
  /** Searches other shoppers made lately that found something. */
  popular: string[];
}

const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** Searches people made in the last 30 days that found products, most frequent first. */
export async function popularSearches(db: Executor, limit = 8): Promise<string[]> {
  const rows = (await db.execute(sql`
    select query from ${schema.searchQueries}
    where day >= (now() at time zone 'Asia/Kolkata')::date - 30 and last_results > 0
    group by query order by sum(searches) desc, query limit ${limit}`)) as unknown as {
    query: string;
  }[];
  return rows.map((r) => r.query);
}

/**
 * Products (with server prices and availability for the pincode), categories and schools that
 * match `q`. Short queries return only the popular searches.
 */
export async function searchSuggestions(
  db: Executor,
  rawQuery: string,
  opts: { pincode?: string | null; limit?: number } = {},
): Promise<SearchSuggestions> {
  const query = normaliseQuery(rawQuery).slice(0, 100);
  if (query.length < 2)
    return { query, products: [], categories: [], schools: [], popular: await popularSearches(db) };
  const pattern = like(query);
  const [list, categories, schools, popular] = await Promise.all([
    listProducts(
      db,
      { q: query, pageSize: opts.limit ?? 6, sort: 'relevance' },
      { pincode: opts.pincode ?? null },
    ),
    db.execute(sql`
      select name, slug from ${schema.categories}
      where active and name ilike ${pattern} order by length(name), name limit 4`) as unknown as Promise<
      { name: string; slug: string }[]
    >,
    db.execute(sql`
      select name, slug, city from ${schema.schools}
      where active and (name ilike ${pattern} or city ilike ${pattern}) order by name limit 4`) as unknown as Promise<
      { name: string; slug: string; city: string }[]
    >,
    popularSearches(db, 5),
  ]);
  return {
    query,
    products: list.items,
    categories: [...categories],
    schools: [...schools],
    popular: popular.filter((p) => p !== query && p.includes(query.split(' ')[0]!)),
  };
}

/** Orders in the last `days` days that had this product (cancelled ones left out), for "N bought this week". */
export async function recentOrderCount(
  db: Executor,
  productId: string,
  opts: { days?: number; now?: Date } = {},
): Promise<number> {
  const since = new Date((opts.now ?? new Date()).getTime() - (opts.days ?? 7) * 86_400_000);
  const [row] = (await db.execute(sql`
    select count(distinct o.id)::int as n
    from ${schema.orderItems} oi
    join ${schema.orders} o on o.id = oi.order_id
    join ${schema.skus} s on s.id = oi.sku_id
    where s.product_id = ${productId} and o.placed_at >= ${since.toISOString()}::timestamptz
      and o.status not in ('cancelled')`)) as unknown as { n: number }[];
  return row?.n ?? 0;
}

/** Shown only from this many orders up, so a quiet product does not look unloved. */
export const SOCIAL_PROOF_MIN = 3;

export interface FeaturedReview {
  id: string;
  rating: number;
  title: string;
  body: string;
  authorName: string;
  productName: string;
  productSlug: string;
  productType: 'standard' | 'kit';
}

/** Recent approved 4–5 star reviews with some text, for the home page (D-187). */
export async function featuredReviews(db: Executor, limit = 8): Promise<FeaturedReview[]> {
  const rows = (await db.execute(sql`
    select r.id, r.rating, r.title, r.body, r.author_name, p.name as product_name, p.slug, p.type
    from ${schema.productReviews} r join ${schema.products} p on p.id = r.product_id
    where r.status = 'approved' and r.rating >= 4 and length(r.body) >= 20 and p.status = 'active'
      and not p.kit_only
    order by r.created_at desc limit ${limit}`)) as unknown as Record<string, unknown>[];
  return rows.map((r) => ({
    id: r.id as string,
    rating: Number(r.rating),
    title: r.title as string,
    body: r.body as string,
    authorName: r.author_name as string,
    productName: r.product_name as string,
    productSlug: r.slug as string,
    productType: r.type as 'standard' | 'kit',
  }));
}
