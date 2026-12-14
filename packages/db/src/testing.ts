import postgres from 'postgres';
import { runMigrations } from './migrate';

/** Base test DB URL. NEVER point this at real data: test databases are dropped and recreated. */
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://gk:gk@localhost:5432/gurukulam_test';

/**
 * Per-package test database (`<base>_<suffix>`), so Turborepo can run package test suites in
 * parallel without them resetting each other's data.
 */
export function testDatabaseUrl(suffix?: string): string {
  if (!suffix) return TEST_DATABASE_URL;
  const u = new URL(TEST_DATABASE_URL);
  u.pathname = `${u.pathname}_${suffix.replace(/[^a-z0-9_]/gi, '_')}`;
  return u.toString();
}

/** Create the database if missing, drop everything in it, and apply all migrations. */
export async function resetTestDatabase(url: string = TEST_DATABASE_URL): Promise<void> {
  const u = new URL(url);
  const name = decodeURIComponent(u.pathname.slice(1));
  if (!/test/i.test(name))
    throw new Error(`Refusing to reset a database whose name does not contain "test": ${name}`);

  const admin = new URL(url);
  admin.pathname = '/postgres';
  const adminSql = postgres(admin.toString(), { max: 1, onnotice: () => {} });
  try {
    const exists = await adminSql`select 1 from pg_database where datname = ${name}`;
    if (exists.length === 0) await adminSql.unsafe(`create database "${name.replace(/"/g, '')}"`);
  } finally {
    await adminSql.end();
  }

  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql.unsafe(
      'drop schema if exists public cascade; drop schema if exists app cascade; drop schema if exists drizzle cascade; create schema public;',
    );
  } finally {
    await sql.end();
  }
  await runMigrations(url);
}
