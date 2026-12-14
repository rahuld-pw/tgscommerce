import './env';
import { runMigrations } from '../src/migrate';

const url = process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL;
if (!url) throw new Error('Set DATABASE_URL (or DATABASE_URL_DIRECT) to run migrations');
await runMigrations(url);
console.warn('migrations applied');
