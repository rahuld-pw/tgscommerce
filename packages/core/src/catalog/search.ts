import { type Executor, sql } from '@gk/db';

export interface SearchHit {
  productId: string;
  rank: number;
}

/** Search behind an interface so it can move to a dedicated engine later (SPEC §5). */
export interface SearchProvider {
  search(db: Executor, query: string, limit?: number): Promise<SearchHit[]>;
}

/** Split user input into safe prefix tokens for to_tsquery ("geom box" → "geom:* & box:*"). */
export function toPrefixTsQuery(input: string): string | null {
  const tokens = input
    .toLowerCase()
    .normalize('NFKC')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length > 0)
    .slice(0, 8);
  return tokens.length ? tokens.map((t) => `${t}:*`).join(' & ') : null;
}

/**
 * Postgres full-text search on products.search_vector (name A, brand/subject B, description C)
 * with prefix matching, plus trigram similarity on the name for typos ("mathmatics").
 */
export const postgresSearch: SearchProvider = {
  async search(db, query, limit = 500) {
    const q = query.trim().slice(0, 100);
    const ts = toPrefixTsQuery(q);
    if (!ts) return [];
    const rows = (await db.execute<{ id: string; rank: number }>(sql`
      select p.id,
        (ts_rank(p.search_vector, to_tsquery('simple', ${ts})) + word_similarity(${q}, p.name))::float as rank
      from products p
      where p.status = 'active'
        and (p.search_vector @@ to_tsquery('simple', ${ts}) or word_similarity(${q}, p.name) > 0.45)
      order by rank desc, p.name asc
      limit ${limit}`)) as unknown as { id: string; rank: number }[];
    return rows.map((r) => ({ productId: r.id, rank: Number(r.rank) }));
  },
};
