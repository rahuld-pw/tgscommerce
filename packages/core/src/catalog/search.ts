import { type Executor, sql } from '@gk/db';
import { BUILTIN_SYNONYMS, planQuery, planTsQuery, type QueryPlan } from './query-words';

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

export interface SearchNote {
  /** The query with typos fixed, when any were ("mathematics"). */
  corrected: string | null;
  /** A class found in the query ("class 5", "5th std", "LKG"). */
  grade: number | null;
  /** True when no product matched every word and close matches are shown instead. */
  loose: boolean;
}

const SYN_TTL = 30_000;
const LEX_TTL = 5 * 60_000;
let synCache: { at: number; map: Record<string, string[]> } | null = null;
let lexCache: { at: number; words: Set<string> } | null = null;

/** Drop the cached search words (after an admin edit). */
export function searchWordsChanged() {
  synCache = null;
}

/** Built-in synonyms with the admin's own on top (cached 30 s in-process). */
export async function searchSynonymMap(db: Executor): Promise<Record<string, string[]>> {
  if (synCache && Date.now() - synCache.at < SYN_TTL) return synCache.map;
  const rows = (await db.execute(sql`select term, synonyms from search_synonyms`)) as unknown as {
    term: string;
    synonyms: string[];
  }[];
  const map: Record<string, string[]> = { ...BUILTIN_SYNONYMS };
  for (const r of rows) map[r.term] = [...new Set([...(map[r.term] ?? []), ...r.synonyms])];
  synCache = { at: Date.now(), map };
  return map;
}

/** The catalogue's own words (names, brands, subjects, authors), for typo fixes (cached 5 min). */
async function lexicon(db: Executor): Promise<Set<string>> {
  if (lexCache && Date.now() - lexCache.at < LEX_TTL) return lexCache.words;
  const rows = (await db.execute(sql`
    select word from ts_stat($$select search_vector from products where status = 'active'$$, 'ab')
     where length(word) >= 3 and word !~ '^[0-9]+$'`)) as unknown as { word: string }[];
  const words = new Set(rows.map((r) => r.word));
  lexCache = { at: Date.now(), words };
  return words;
}

/** How the query was read: class, typo fixes. Cheap (cached words), so pages can show it. */
export async function understandQuery(db: Executor, query: string): Promise<QueryPlan> {
  return planQuery(query, await searchSynonymMap(db), await lexicon(db));
}

async function runPlan(
  db: Executor,
  plan: QueryPlan,
  raw: string,
  mode: 'all' | 'any',
  limit: number,
): Promise<{ id: string; rank: number }[]> {
  const ts = planTsQuery(plan, mode);
  const text = plan.corrected ?? plan.groups.map((g) => g.word).join(' ');
  const g = plan.grade;
  const gradeOk =
    g === null
      ? sql`true`
      : sql`(not exists (select 1 from product_grades pg where pg.product_id = p.id)
           or exists (select 1 from product_grades pg where pg.product_id = p.id and pg.grade = ${g}))`;
  const gradeBoost =
    g === null
      ? sql`0`
      : sql`(case when exists (select 1 from product_grades pg where pg.product_id = p.id and pg.grade = ${g}) then 0.5 else 0 end)`;
  // A SKU code, barcode or ISBN typed in full goes first.
  const code = raw.trim().toUpperCase();
  const digits = raw.replace(/[^0-9Xx]/g, '').toUpperCase();
  const exact = sql`(case when exists (select 1 from skus s where s.product_id = p.id
                       and (upper(s.sku_code) = ${code} or s.barcode = ${raw.trim()}))
                     or (length(${digits}) in (10, 13) and upper(replace(coalesce(p.isbn, ''), '-', '')) = ${digits})
                     then 10 else 0 end)`;
  const match = ts
    ? sql`(p.search_vector @@ to_tsquery('simple', ${ts})
           or (${mode === 'all' && plan.groups.length === 1} and word_similarity(${text}, p.name) > 0.45))`
    : g !== null
      ? sql`exists (select 1 from product_grades pg where pg.product_id = p.id and pg.grade = ${g})`
      : sql`false`;
  const rank = ts
    ? sql`ts_rank(p.search_vector, to_tsquery('simple', ${ts})) + word_similarity(${text}, p.name)`
    : sql`1`;
  // Well-reviewed products rank a little higher (D-182): ±0.1 at most, from 3 reviews up.
  const ratingBoost = sql`(case when p.rating_count >= 3
                           then (p.rating_sum::float / p.rating_count - 3) * 0.05 else 0 end)`;
  return (await db.execute<{ id: string; rank: number }>(sql`
    select p.id, (${rank} + ${gradeBoost} + ${exact} + ${ratingBoost})::float as rank
      from products p
     where p.status = 'active' and not p.kit_only and ${gradeOk} and (${match} or ${exact} > 0)
     order by rank desc, p.name asc
     limit ${limit}`)) as unknown as { id: string; rank: number }[];
}

/**
 * Smart search (D-176) on Postgres: class words become a class filter, synonyms and typo fixes
 * widen each word, every word must match; when nothing does, close matches (any word) instead.
 * `explain` says how the query was read, for the results page.
 */
export async function smartSearch(
  db: Executor,
  query: string,
  limit = 500,
): Promise<{ hits: SearchHit[]; note: SearchNote }> {
  const q = query.trim().slice(0, 100);
  const plan = await understandQuery(db, q);
  if (!plan.groups.length && plan.grade === null && !q) {
    return { hits: [], note: { corrected: null, grade: null, loose: false } };
  }
  let rows = await runPlan(db, plan, q, 'all', limit);
  let loose = false;
  if (!rows.length && plan.groups.length > 1) {
    rows = await runPlan(db, plan, q, 'any', limit);
    loose = rows.length > 0;
  }
  return {
    hits: rows.map((r) => ({ productId: r.id, rank: Number(r.rank) })),
    note: { corrected: plan.corrected, grade: plan.grade, loose },
  };
}

/** The default provider (D-176): smart search on Postgres. */
export const postgresSearch: SearchProvider = {
  async search(db, query, limit = 500) {
    return (await smartSearch(db, query, limit)).hits;
  },
};
