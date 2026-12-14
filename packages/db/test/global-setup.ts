import { resetTestDatabase, testDatabaseUrl } from '../src/testing';

export default async function setup() {
  await resetTestDatabase(testDatabaseUrl('db'));
}
