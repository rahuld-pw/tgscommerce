import './env';
import postgres from 'postgres';

// Drops and recreates the public/app/drizzle schemas. Refuses to run against non-local databases.
const url = process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL || '';
if (
  !/@(localhost|127\.0\.0\.1|postgres)(:\d+)?\//.test(url) &&
  process.env.ALLOW_DB_RESET !== 'true'
) {
  throw new Error(
    'db:reset only runs against a local database (set ALLOW_DB_RESET=true to override)',
  );
}
const sql = postgres(url, { max: 1, onnotice: () => {} });
await sql.unsafe(
  'drop schema if exists public cascade; drop schema if exists app cascade; drop schema if exists drizzle cascade; create schema public;',
);
await sql.end();
console.warn('database reset');
