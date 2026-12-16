# @gk/seed

Demo/seed data. Idempotent: every row has a deterministic id, so re-running updates in place. Edit `src/data/geography.ts` to change cities, stores and pincodes.

## Granting staff roles (production-safe)

`pnpm --filter @gk/seed staff:grant <email|+91phone> <role> [locationCode] [--name "Full Name"]`
creates the account if needed and adds one role; it never touches catalogue or demo data, so it is
the way to create the first admin in production. Store roles (`store_manager`, `store_staff`,
`delivery_agent`) need a location code. A new email account takes its password from
`STAFF_INITIAL_PASSWORD` in the environment (never an argument). Each grant writes a
`staff.role_granted` audit row.
