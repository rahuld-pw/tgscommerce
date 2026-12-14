# @gk/db

Drizzle schema, SQL migrations (including RLS), the DB client and request-context helpers.

- `src/schema/*`: every table from `docs/PLAN.md` §B. After editing, run `pnpm db:generate` and commit the SQL.
- `migrations/0000_*`: extensions + portable `auth` shim (roles, `auth.uid()`) so the same RLS runs on Supabase and plain Postgres.
- `migrations/0002_*`: helper functions (`app.is_admin()`, `app.staff_locations()`, …), grants, RLS policies, append-only triggers, offer-tier exclusion constraint, `app.rebuild_inventory_levels()`.
- `withUserContext(db, { userId }, fn)`: transaction as `authenticated` with JWT claims → RLS applies.
- `withAnonContext(db, fn)`: public reads as `anon`.
- `withServiceTx(db, fn)`: owner role (bypasses RLS). Only after an explicit permission check; write `writeAudit()`.
- `rateLimit()` / `rateLimitStatus()`: Postgres fixed-window counters.
- `@gk/db/testing`: `resetTestDatabase()` / `testDatabaseUrl(suffix)` for integration tests.

Tests (`pnpm test`) need Postgres at `TEST_DATABASE_URL` and cover RLS per role, ledger immutability, constraints and rate limiting.
