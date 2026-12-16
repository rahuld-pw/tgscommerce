import { existsSync } from 'node:fs';
import { runMigrations } from '@gk/db/migrate';

/**
 * Apply pending migrations, from the worker image. The VPS deploy runs this before starting
 * the new web containers (deploy/vps/deploy.sh). Migrations are additive; never edit one that
 * was applied.
 */
const rootEnv = new URL('../../../.env', import.meta.url).pathname;
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const url = process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL;
if (!url) throw new Error('Set DATABASE_URL_DIRECT (or DATABASE_URL) to run migrations');
await runMigrations(url);
console.warn('migrations applied');
