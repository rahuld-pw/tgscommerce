import { createFakeAuthProvider } from '@gk/auth';
import { createDb } from '@gk/db';
import { resetTestDatabase, testDatabaseUrl } from '@gk/db/testing';
import { seed } from '@gk/seed';

/** Fresh, migrated and seeded database for the core suite. */
export default async function setup() {
  const url = testDatabaseUrl('core');
  await resetTestDatabase(url);
  const handle = createDb(url, { max: 2 });
  try {
    await seed({
      db: handle.db,
      auth: createFakeAuthProvider({ db: handle.db, pepper: 'p'.repeat(40) }),
      staffPassword: 'Test-password-1',
      log: false,
    });
  } finally {
    await handle.close();
  }
}
