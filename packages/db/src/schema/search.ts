import { sql } from 'drizzle-orm';
import { check, date, index, integer, pgTable, primaryKey, text, uuid } from 'drizzle-orm/pg-core';
import { createdAt, id, timestamps } from './_helpers';
import { schools } from './locations';
import { profiles } from './identity';

/**
 * Search words (D-176): what parents type → what the catalogue calls it ("maths" →
 * "mathematics"). Built-in pairs live in code; admins add their own here.
 */
export const searchSynonyms = pgTable(
  'search_synonyms',
  {
    id: id(),
    term: text('term').notNull().unique(),
    synonyms: text('synonyms').array().notNull(),
    createdBy: uuid('created_by').references(() => profiles.id, { onDelete: 'set null' }),
    ...timestamps(),
  },
  (t) => [
    check('search_synonyms_term', sql`length(${t.term}) between 2 and 40`),
    check('search_synonyms_count', sql`cardinality(${t.synonyms}) between 1 and 10`),
  ],
);

/**
 * What people searched for, per IST day (D-176): the normalised words only, never who searched.
 * Used for the "searches that found nothing" report; purged by the retention job.
 */
export const searchQueries = pgTable(
  'search_queries',
  {
    query: text('query').notNull(),
    day: date('day').notNull(),
    searches: integer('searches').notNull().default(0),
    zeroResults: integer('zero_results').notNull().default(0),
    lastResults: integer('last_results').notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.query, t.day] }),
    check('search_queries_query', sql`length(${t.query}) between 1 and 100`),
  ],
);

/**
 * Shopping funnel (D-192): one row per anonymous session, IST day and step. The session id is a
 * random cookie/app value, never a user id; only the device kind and the shopper's school (from
 * their first child, when signed in) are kept.
 */
export const funnelEvents = pgTable(
  'funnel_events',
  {
    day: date('day').notNull(),
    sessionId: text('session_id').notNull(),
    step: text('step').notNull(),
    device: text('device').notNull(),
    schoolId: uuid('school_id').references(() => schools.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.day, t.sessionId, t.step] }),
    index('funnel_events_day_idx').on(t.day, t.step),
    check('funnel_events_step', sql`${t.step} in ('visit', 'product', 'cart', 'checkout', 'paid')`),
    check('funnel_events_device', sql`${t.device} in ('phone', 'tablet', 'desktop', 'app')`),
  ],
);
