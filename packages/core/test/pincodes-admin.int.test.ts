import { afterAll, describe, expect, it } from 'vitest';
import { sql } from '@gk/db';
import type { GeoProvider } from '@gk/geo';
import {
  clearRadius,
  deleteServiceArea,
  importPincodes,
  listPincodes,
  materialiseRadius,
  savePincode,
} from '../src';
import { actor, db, handle, loc } from './helpers';

// Pincodes made up for this test (8xxxxx in Karnataka's range is unused by the seed).
const PINS = ['899001', '899002', '899003'];
afterAll(async () => {
  await db.execute(sql`delete from location_service_areas where pincode like '8990%'`);
  await db.execute(sql`delete from pincodes where pincode like '8990%'`);
  await handle.close();
});

const geo: GeoProvider = {
  name: 'test',
  reverseGeocode: async () => null,
  locatePincode: async (p) =>
    p === PINS[0] ? { lat: 13.04, lng: 77.59, city: 'Bengaluru', state: 'Karnataka' } : null,
};

describe('admin pincodes (D-199)', () => {
  it('adds a pincode, filling city, state and coordinates from the map', async () => {
    const ctx = await actor('admin@penpencil.test');
    const r = await savePincode(ctx, { pincode: PINS[0]! }, geo);
    expect(r).toMatchObject({ city: 'Bengaluru', state: 'Karnataka', lat: 13.04, lookedUp: true });
    await expect(savePincode(ctx, { pincode: PINS[1]! }, geo)).rejects.toThrow(/city and state/);
    await expect(savePincode(ctx, { pincode: '12' })).rejects.toThrow(/6-digit/);
  });

  it('imports a short CSV and a radius then covers the new pincodes', async () => {
    const ctx = await actor('admin@penpencil.test');
    const csv = `pincode,city,state,latitude,longitude\n${PINS[1]},Bengaluru,Karnataka,13.03,77.58\n${PINS[2]},Bengaluru,Karnataka,,\nbad,x,y,,\n`;
    expect(await importPincodes(ctx, csv)).toEqual({ saved: 2, skipped: 1, withCoords: 1 });
    const list = await listPincodes(ctx, { q: '8990' });
    expect(list.rows.map((x) => x.pincode)).toEqual(PINS);
    expect(list.noCoords).toBe(1);

    // GK-BLR-N sits at about 13.03, 77.58 in the seed.
    const store = loc('store-blr-north');
    const { pincodes } = await materialiseRadius(ctx, {
      locationId: store,
      radiusKm: 8,
      etaMinDays: 1,
      etaMaxDays: 2,
    });
    expect(pincodes).toEqual(expect.arrayContaining([PINS[0], PINS[1]]));
    expect(pincodes).not.toContain(PINS[2]);
  });

  it('removes one radius pincode, or all of them, and keeps manual rows', async () => {
    const ctx = await actor('admin@penpencil.test');
    const store = loc('store-blr-north');
    const radiusRows = async () =>
      (await db.execute(
        sql`select id::text, pincode from location_service_areas where location_id = ${store} and source = 'radius'`,
      )) as unknown as { id: string; pincode: string }[];
    const one = (await radiusRows()).find((r) => r.pincode === PINS[1])!;
    await deleteServiceArea(ctx, one.id);
    expect((await radiusRows()).map((r) => r.pincode)).not.toContain(PINS[1]);

    const manual = await db.execute(
      sql`select count(*)::int as n from location_service_areas where location_id = ${store} and source = 'manual'`,
    );
    expect(await clearRadius(ctx, store)).toBeGreaterThan(0);
    expect(await radiusRows()).toEqual([]);
    expect(
      await db.execute(
        sql`select count(*)::int as n from location_service_areas where location_id = ${store} and source = 'manual'`,
      ),
    ).toEqual(manual);

    // Put the radius back for the other tests.
    await materialiseRadius(ctx, { locationId: store, radiusKm: 8, etaMinDays: 1, etaMaxDays: 2 });
  });

  it('is for location admins only', async () => {
    const customer = { db, actor: { userId: '00000000-0000-4000-8000-000000000001', roles: [] } };
    await expect(savePincode(customer, { pincode: PINS[0]! })).rejects.toThrow();
  });
});
