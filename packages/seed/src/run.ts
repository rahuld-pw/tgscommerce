import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';
import { createAuthProvider } from '@gk/auth';
import { createDb } from '@gk/db';
import { parseServerEnv } from '@gk/validators';
import { seed } from './seed';

const here = path.dirname(fileURLToPath(import.meta.url));
config({ path: [path.resolve(here, '../../../.env')], quiet: true });

const env = parseServerEnv();
const handle = createDb(env.DATABASE_URL_DIRECT || env.DATABASE_URL, { max: 2 });
try {
  const auth = createAuthProvider(env, handle.db);
  const summary = await seed({
    db: handle.db,
    auth,
    staffPassword: process.env.SEED_STAFF_PASSWORD ?? 'Gurukulam@2026',
  });
  console.warn('\nSeed complete:', JSON.stringify(summary, null, 2));
} finally {
  await handle.close();
}
