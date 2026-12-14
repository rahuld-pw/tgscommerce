import { sql } from 'drizzle-orm';
import type { Database, Tx } from './client';

export interface UserContext {
  userId: string;
  /** Extra claims mirrored into request.jwt.claims (e.g. phone). */
  claims?: Record<string, unknown>;
}

/**
 * Run `fn` in a transaction as the `authenticated` role with JWT claims set, so Postgres RLS
 * applies to everything it does (DECISIONS D-006). Use for all user-initiated reads/writes.
 */
export async function withUserContext<T>(
  db: Database,
  ctx: UserContext,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  const claims = JSON.stringify({ ...ctx.claims, sub: ctx.userId, role: 'authenticated' });
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select set_config('request.jwt.claims', ${claims}, true), set_config('request.jwt.claim.sub', ${ctx.userId}, true)`,
    );
    await tx.execute(sql`set local role authenticated`);
    return fn(tx);
  });
}

/** Run `fn` as the anonymous role (public catalogue reads). */
export async function withAnonContext<T>(db: Database, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('request.jwt.claims', '{"role":"anon"}', true)`);
    await tx.execute(sql`set local role anon`);
    return fn(tx);
  });
}

/**
 * Privileged transaction as the owner role (bypasses RLS). Only call after an explicit
 * server-side authorisation check, and write an audit row for any stock/price/status change.
 */
export async function withServiceTx<T>(db: Database, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(fn);
}
