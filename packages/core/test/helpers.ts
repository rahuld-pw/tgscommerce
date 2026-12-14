import { createDb } from '@gk/db';
import { testDatabaseUrl } from '@gk/db/testing';
import { sid } from '@gk/seed';

export const handle = createDb(testDatabaseUrl('core'), { max: 4 });
export const db = handle.db;

export const sku = (key: string) => sid(`sku:${key}`);
export const loc = (key: string) => sid(key);

/** A Wednesday, 10:00 IST: all seeded stores open. */
export const WED_10AM = new Date('2027-01-06T10:00:00+05:30');

import { schema, sql } from '@gk/db';
import { invalidateServiceable, invalidateStock } from '../src';

const LOCS = ['cwh-blr', 'store-blr-north', 'store-blr-south', 'store-mys'] as const;
export type LocKey = (typeof LOCS)[number];

/** Force exact stock for a SKU at every location (unlisted locations → 0) and drop caches. */
export async function setStock(skuKey: string, qty: Partial<Record<LocKey, number>>) {
  for (const l of LOCS) {
    const onHand = qty[l] ?? 0;
    await db
      .insert(schema.inventoryLevels)
      .values({ skuId: sku(skuKey), locationId: loc(l), onHand, reserved: 0 })
      .onConflictDoUpdate({
        target: [schema.inventoryLevels.skuId, schema.inventoryLevels.locationId],
        set: { onHand, reserved: 0 },
      });
  }
  invalidateStock();
  invalidateServiceable();
}

export async function allSkuIds(): Promise<string[]> {
  return (
    await db
      .select({ id: schema.skus.id })
      .from(schema.skus)
      .where(sql`true`)
  ).map((r) => r.id);
}

import type { Actor, AdminContext } from '../src';

/** Load a seeded staff user as an admin-service actor. */
export async function actor(email: string): Promise<AdminContext> {
  const [u] = (await db.execute(
    sql`select id from profiles where email = ${email}`,
  )) as unknown as { id: string }[];
  if (!u) throw new Error(`no user ${email}`);
  const roles = (await db.execute(
    sql`select role, location_id from user_roles where user_id = ${u.id}`,
  )) as unknown as {
    role: Actor['roles'][number]['role'];
    location_id: string | null;
  }[];
  return {
    db,
    actor: { userId: u.id, roles: roles.map((r) => ({ role: r.role, locationId: r.location_id })) },
  };
}
