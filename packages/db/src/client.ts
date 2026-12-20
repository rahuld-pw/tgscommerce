import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

export type Schema = typeof schema;
export type Database = PostgresJsDatabase<Schema>;
export type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
/** Anything that can run queries: the root db or a transaction. */
export type Executor = Database | Tx;

export interface DbHandle {
  db: Database;
  sql: postgres.Sql;
  close: () => Promise<void>;
}

/**
 * Create a connection pool. `prepare: false` keeps it compatible with transaction-mode poolers
 * (Supabase Supavisor / PgBouncer) as well as direct connections, so the same code runs on
 * Vercel and on the VPS.
 */
export function createDb(url: string, opts: { max?: number; idleTimeout?: number } = {}): DbHandle {
  const client = postgres(url, {
    max: opts.max ?? 10,
    prepare: false,
    idle_timeout: opts.idleTimeout ?? 20,
    connect_timeout: 10,
    onnotice: () => {},
  });
  const db = drizzle(client, { schema, casing: 'snake_case' });
  return { db, sql: client, close: () => client.end({ timeout: 5 }) };
}

/**
 * The URL the app connects with at runtime. With `DATABASE_POOL_MODE=session`, a Supabase
 * transaction-pooler URL (port 6543) is switched to the session pooler on the same host
 * (port 5432): same credentials, but each client connection keeps its own server session, so
 * pipelined queries are safe (DECISIONS D-106). Any other URL is returned unchanged.
 */
export function runtimeDatabaseUrl(url: string, mode: string | undefined): string {
  if (mode !== 'session') return url;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  if (parsed.port !== '6543' || !parsed.hostname.endsWith('.pooler.supabase.com')) return url;
  parsed.port = '5432';
  return parsed.toString();
}

const globalForDb = globalThis as unknown as { __gkDb?: DbHandle };

/** Process-wide singleton handle (survives Next.js dev hot reloads). */
export function getDbHandle(): DbHandle {
  if (!globalForDb.__gkDb) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL is not set');
    const mode = process.env.DATABASE_POOL_MODE;
    // The session pooler has a small fixed number of client slots shared by every serverless
    // instance, so idle connections are handed back quickly there (D-106).
    globalForDb.__gkDb = createDb(runtimeDatabaseUrl(url, mode), {
      max: Number(process.env.DATABASE_POOL_MAX ?? 10),
      idleTimeout: mode === 'session' ? 5 : 20,
    });
  }
  return globalForDb.__gkDb;
}

/** Process-wide database (see `getDbHandle`). */
export function getDb(): Database {
  return getDbHandle().db;
}
