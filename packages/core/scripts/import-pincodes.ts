/**
 * Load the India Post pincode directory into `pincodes`.
 *
 *   pnpm --filter @gk/core pincodes:import ./all_india_pincode.csv [--dry-run]
 *
 * Download the CSV from data.gov.in ("All India Pincode Directory"). Uses DATABASE_URL_DIRECT
 * (or DATABASE_URL) from the repo-root .env.
 */
/* eslint-disable no-console -- CLI output */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createDb } from '@gk/db';
import { parsePincodeDirectory, upsertPincodes } from '../src/locations/pincode-import';

const root = resolve(import.meta.dirname, '../../..');
if (existsSync(resolve(root, '.env'))) process.loadEnvFile(resolve(root, '.env'));

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const dryRun = args.includes('--dry-run');
if (!file) {
  console.error('usage: pincodes:import <file.csv> [--dry-run]');
  process.exit(1);
}

const { rows, skipped } = parsePincodeDirectory(readFileSync(resolve(process.cwd(), file), 'utf8'));
const withCoords = rows.filter((r) => r.lat !== null).length;
console.log(
  `parsed ${rows.length} pincodes (${withCoords} with coordinates), skipped ${skipped} rows`,
);
if (dryRun) process.exit(0);

const url = process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
const handle = createDb(url, { max: 1 });
try {
  const n = await upsertPincodes(handle.db, rows);
  console.log(`upserted ${n} pincodes`);
} finally {
  await handle.close();
}
