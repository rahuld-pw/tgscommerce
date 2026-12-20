import 'server-only';
import { attachDatabasePool } from '@vercel/functions';
import { getDbHandle } from '@gk/db';

let attached = false;

/**
 * The app's database. On Vercel the pool is attached to the function instance, so an instance
 * is kept alive until its idle connections have closed instead of being suspended while still
 * holding them. Suspended instances otherwise used up all of the Supabase session pooler's
 * client slots (DECISIONS D-111).
 */
export const db = () => {
  const handle = getDbHandle();
  if (!attached && process.env.VERCEL) {
    attached = true;
    attachDatabasePool(handle.sql);
  }
  return handle.db;
};
