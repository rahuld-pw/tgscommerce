import { type Executor, schema, sql } from '@gk/db';
import { uuidArray } from '../sql';
import { getServiceContext } from './context';

export interface NearbyPickupStore {
  locationId: string;
  name: string;
  schoolName: string | null;
  addressLine: string;
  city: string;
  pincode: string;
  phone: string | null;
}

/** Stores a shopper at `pincode` can collect from (pickup service areas), nearest config first. */
export async function pickupStoresNear(
  db: Executor,
  pincode: string,
): Promise<NearbyPickupStore[]> {
  const ctx = await getServiceContext(db, pincode);
  const candidates = ctx.candidates.filter((c) => c.pickup);
  if (candidates.length === 0) return [];
  const rows = (await db.execute(sql`
    select id as "locationId", name, address_line as "addressLine", city, pincode, phone
    from ${schema.locations} where id = any(${uuidArray(candidates.map((c) => c.locationId))})`)) as unknown as Omit<
    NearbyPickupStore,
    'schoolName'
  >[];
  const byId = new Map(rows.map((r) => [r.locationId, r]));
  return candidates.flatMap((c) => {
    const r = byId.get(c.locationId);
    return r ? [{ ...r, schoolName: c.schoolName }] : [];
  });
}
