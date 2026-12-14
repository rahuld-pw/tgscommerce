import { resetTestDatabase, testDatabaseUrl } from '@gk/db/testing';

export default async function setup() {
  await resetTestDatabase(testDatabaseUrl('seed'));
}
