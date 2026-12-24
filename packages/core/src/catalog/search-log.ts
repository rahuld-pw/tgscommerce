import { type Executor, schema, sql, withServiceTx, writeAudit } from '@gk/db';
import type { AdminContext } from '../admin/tx';
import { assertCan } from '../authz';
import { invalid, notFound } from '../errors';
import { istParts } from '../time';
import { BUILTIN_SYNONYMS, normaliseQuery } from './query-words';
import { searchWordsChanged } from './search';

/**
 * Search log and search words (D-176). The log keeps only the normalised words per IST day:
 * no user, no IP. Queries that look like contact details are not kept at all.
 */

const looksPersonal = (q: string) => /@/.test(q) || /\d{6,}/.test(q.replace(/[\s-]/g, ''));

/** Count one search (page 1 of a storefront or app search). Never throws. */
export async function logSearch(db: Executor, query: string, results: number): Promise<void> {
  const q = normaliseQuery(query);
  if (!q || looksPersonal(q)) return;
  const day = istParts(new Date()).date;
  try {
    await db.execute(sql`
      insert into ${schema.searchQueries} (query, day, searches, zero_results, last_results)
      values (${q}, ${day}::date, 1, ${results === 0 ? 1 : 0}, ${results})
      on conflict (query, day) do update set
        searches = ${schema.searchQueries.searches} + 1,
        zero_results = ${schema.searchQueries.zeroResults} + excluded.zero_results,
        last_results = excluded.last_results`);
  } catch {
    // The log is a nice-to-have; a search must never fail because of it.
  }
}

export interface SearchReportRow {
  query: string;
  searches: number;
  zeroResults: number;
  lastResults: number;
  lastDay: string;
}

/** Top searches and searches that found nothing, over the last `days` days (admins). */
export async function searchReport(
  ctx: AdminContext,
  opts: { days?: number } = {},
): Promise<{ top: SearchReportRow[]; nothing: SearchReportRow[] }> {
  assertCan(ctx.actor, 'catalog.write');
  const days = opts.days ?? 30;
  if (!Number.isInteger(days) || days < 1 || days > 180) throw invalid('days must be 1 to 180');
  const rows = (await ctx.db.execute(sql`
    select query, sum(searches)::int as searches, sum(zero_results)::int as "zeroResults",
           (array_agg(last_results order by day desc))[1]::int as "lastResults",
           max(day)::text as "lastDay"
      from ${schema.searchQueries}
     where day > (now() at time zone 'Asia/Kolkata')::date - ${days}::int
     group by query`)) as unknown as SearchReportRow[];
  const n = (r: SearchReportRow) => ({
    ...r,
    searches: Number(r.searches),
    zeroResults: Number(r.zeroResults),
    lastResults: Number(r.lastResults),
  });
  const all = rows.map(n);
  return {
    top: [...all]
      .sort((a, b) => b.searches - a.searches || a.query.localeCompare(b.query))
      .slice(0, 50),
    nothing: all
      .filter((r) => r.lastResults === 0)
      .sort((a, b) => b.zeroResults - a.zeroResults || a.query.localeCompare(b.query))
      .slice(0, 50),
  };
}

export interface SearchSynonym {
  id: string;
  term: string;
  synonyms: string[];
  updatedAt: string;
}

/** The admin's own search words, and the built-in ones for reference. */
export async function listSearchSynonyms(
  ctx: AdminContext,
): Promise<{ own: SearchSynonym[]; builtin: { term: string; synonyms: string[] }[] }> {
  assertCan(ctx.actor, 'catalog.write');
  const own = (await ctx.db.execute(sql`
    select id, term, synonyms, updated_at::text as "updatedAt"
      from ${schema.searchSynonyms} order by term`)) as unknown as SearchSynonym[];
  return {
    own,
    builtin: Object.entries(BUILTIN_SYNONYMS).map(([term, synonyms]) => ({ term, synonyms })),
  };
}

const word = (s: string) => normaliseQuery(s);

/** Add or replace "when someone types X, also look for Y, Z" (audited). */
export async function saveSearchSynonym(
  ctx: AdminContext,
  input: { term: string; synonyms: string[] | string },
): Promise<{ id: string }> {
  assertCan(ctx.actor, 'catalog.write');
  const term = word(input.term);
  if (term.length < 2 || term.length > 40 || term.includes(' '))
    throw invalid('the search word is one word of 2 to 40 letters');
  const list = (Array.isArray(input.synonyms) ? input.synonyms : input.synonyms.split(/[,\n]/))
    .map(word)
    .filter((s) => s.length >= 2 && s.length <= 60 && s !== term);
  const synonyms = [...new Set(list)];
  if (!synonyms.length) throw invalid('add at least one word to look for');
  if (synonyms.length > 10) throw invalid('at most 10 words');
  const id = await withServiceTx(ctx.db, async (tx) => {
    const [before] = await tx
      .select()
      .from(schema.searchSynonyms)
      .where(sql`${schema.searchSynonyms.term} = ${term}`);
    const [row] = await tx
      .insert(schema.searchSynonyms)
      .values({ term, synonyms, createdBy: ctx.actor.userId })
      .onConflictDoUpdate({
        target: schema.searchSynonyms.term,
        set: { synonyms, updatedAt: sql`now()` },
      })
      .returning({ id: schema.searchSynonyms.id });
    await writeAudit(tx, {
      actorType: 'user',
      actorId: ctx.actor.userId,
      ip: ctx.ip ?? null,
      userAgent: ctx.userAgent ?? null,
      action: 'search.synonym.save',
      entityType: 'search_synonym',
      entityId: row!.id,
      before: before ? { term, synonyms: before.synonyms } : null,
      after: { term, synonyms },
    });
    return row!.id;
  });
  searchWordsChanged();
  return { id };
}

export async function deleteSearchSynonym(ctx: AdminContext, id: string): Promise<void> {
  assertCan(ctx.actor, 'catalog.write');
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw notFound('search word');
  await withServiceTx(ctx.db, async (tx) => {
    const [row] = await tx
      .delete(schema.searchSynonyms)
      .where(sql`${schema.searchSynonyms.id} = ${id}`)
      .returning();
    if (!row) throw notFound('search word');
    await writeAudit(tx, {
      actorType: 'user',
      actorId: ctx.actor.userId,
      ip: ctx.ip ?? null,
      userAgent: ctx.userAgent ?? null,
      action: 'search.synonym.delete',
      entityType: 'search_synonym',
      entityId: id,
      before: { term: row.term, synonyms: row.synonyms },
      after: null,
    });
  });
  searchWordsChanged();
}

/**
 * Dashboard notice (D-176): searches in the last `days` days that still find nothing and were
 * tried at least `minSearches` times. Returns how many, and the most-searched few.
 */
export async function searchGaps(
  ctx: AdminContext,
  opts: { days?: number; minSearches?: number; examples?: number } = {},
): Promise<{ count: number; examples: string[] }> {
  assertCan(ctx.actor, 'catalog.write');
  const days = opts.days ?? 7;
  const min = opts.minSearches ?? 2;
  const rows = (await ctx.db.execute(sql`
    select query from (
      select query, sum(searches)::int as searches,
             (array_agg(last_results order by day desc))[1] as last
        from ${schema.searchQueries}
       where day > (now() at time zone 'Asia/Kolkata')::date - ${days}::int
       group by query) q
     where last = 0 and searches >= ${min}
     order by searches desc, query`)) as unknown as { query: string }[];
  return { count: rows.length, examples: rows.slice(0, opts.examples ?? 3).map((r) => r.query) };
}
