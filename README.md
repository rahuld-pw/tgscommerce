# Gurukulam Store

Education-focused e-commerce (books, stationery, uniforms, educational kits) for web, Android and iOS, with central warehouses plus school stores that act as local mini-warehouses (store pickup, own delivery, courier).

- Requirements: [`docs/SPEC.md`](docs/SPEC.md)
- Architecture, schema, RLS, state machines, phase plan: [`docs/PLAN.md`](docs/PLAN.md)
- Decisions and assumptions: [`docs/DECISIONS.md`](docs/DECISIONS.md)
- Working conventions (also for AI assistants): [`CLAUDE.md`](CLAUDE.md)

## Quick start

Requirements: Node 22, pnpm 10, Docker (or a local Postgres 16).

```bash
pnpm install
cp .env.example .env          # works as-is for local development (fake auth, no third-party keys)
pnpm db:up                    # Postgres 16 in Docker on :5432
pnpm db:migrate && pnpm db:seed
pnpm dev                      # web on http://localhost:3000
```

Demo logins (seeded, local only):

| Who                           | How                                                                                      |
| ----------------------------- | ---------------------------------------------------------------------------------------- |
| Customer                      | Mobile `99000 00001`, OTP `123456` (`FAKE_OTP_CODE`)                                     |
| Super admin                   | `admin@gurukulam.test`                                                                   |
| Central admin                 | `catalog@gurukulam.test`                                                                 |
| Store manager / staff / agent | `manager.gk-blr-n@…`, `staff.gk-blr-n@…`, `agent.gk-blr-n@…` (also `gk-blr-s`, `gk-mys`) |

Staff password: `SEED_STAFF_PASSWORD` (default `Gurukulam@2026`).

## Layout

| Path                                                   | What                                                                       |
| ------------------------------------------------------ | -------------------------------------------------------------------------- |
| `apps/web`                                             | Next.js 16: storefront, `/admin`, `/store`, `/agent`, REST API `/api/v1/*` |
| `apps/mobile`                                          | Expo app (customer + store mode + delivery-agent mode)                     |
| `apps/worker`                                          | pg-boss background worker for the VPS                                      |
| `packages/db`                                          | Drizzle schema, migrations (incl. RLS), DB context helpers                 |
| `packages/auth`                                        | Auth provider interface (Supabase / fake), sessions, role helpers          |
| `packages/seed`                                        | Idempotent demo data                                                       |
| `packages/jobs`                                        | Scheduled job definitions                                                  |
| `packages/validators`                                  | Shared Zod schemas and env validation                                      |
| `packages/ui`, `ui-tokens`, `i18n`, `logger`, `config` | Shared UI, design tokens, strings, logging, tooling config                 |

## Checks

```bash
pnpm typecheck && pnpm lint && pnpm test
pnpm --filter @gk/web build && pnpm --filter @gk/web e2e
```
