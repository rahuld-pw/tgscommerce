import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';
import { createAuthProvider } from '@gk/auth';
import { createDb, schema } from '@gk/db';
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
  // Optional: make a real address a super admin (it signs in with an email code, D-104).
  const adminEmail = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  if (adminEmail) {
    const { userId } = await auth.createUser({ email: adminEmail });
    await handle.db
      .insert(schema.userRoles)
      .values({ userId, role: 'super_admin', locationId: null })
      .onConflictDoNothing();
    console.warn(`super_admin granted to ${adminEmail.replace(/^(.).*@/, '$1…@')}`);
  }
  console.warn('\nSeed complete:', JSON.stringify(summary, null, 2));
} finally {
  await handle.close();
}
