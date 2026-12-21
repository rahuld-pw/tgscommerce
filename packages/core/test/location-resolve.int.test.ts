import { afterAll, describe, expect, it } from 'vitest';
import { sql } from '@gk/db';
import type { GeoProvider } from '@gk/geo';
import { resolveLocationFromPoint } from '../src';
import { db } from './helpers';

// A Noida-like position. The local seed knows 110001 (New Delhi, ~15 km away) but not 2013xx.
const NOIDA = { lat: 28.5355, lng: 77.391 };
const PIN = '201399';
const geo = (pincode: string | null): GeoProvider => ({
  name: 'test',
  reverseGeocode: async () => ({
    pincode,
    city: 'Noida',
    state: 'Uttar Pradesh',
    provider: 'test',
  }),
});

afterAll(async () => {
  await db.execute(sql`delete from pincodes where pincode = ${PIN}`);
});

describe('resolveLocationFromPoint', () => {
  it('uses the geocoded pincode, adding it when it is not known yet', async () => {
    await db.execute(sql`delete from pincodes where pincode = ${PIN}`);
    const r = await resolveLocationFromPoint(db, geo(PIN), NOIDA);
    expect(r).toMatchObject({
      pincode: PIN,
      city: 'Noida',
      state: 'Uttar Pradesh',
      source: 'geolocation',
    });
    const [row] = await db.execute<{ lat: number; lng: number }>(
      sql`select lat, lng from pincodes where pincode = ${PIN}`,
    );
    // Rounded to ~1 km: the exact position is not stored.
    expect(row).toEqual({ lat: 28.54, lng: 77.39 });
    // A second lookup finds the stored row.
    expect((await resolveLocationFromPoint(db, geo(PIN), NOIDA))?.pincode).toBe(PIN);
  });

  it('does not jump to a pincode in another town when there is no geocoder answer', async () => {
    await db.execute(sql`delete from pincodes where pincode = ${PIN}`);
    expect(await resolveLocationFromPoint(db, geo(null), NOIDA)).toBeNull();
    // Close to a known pincode, the nearest one is still used.
    const r = await resolveLocationFromPoint(db, geo(null), { lat: 28.633, lng: 77.22 });
    expect(r).toMatchObject({ pincode: '110001', source: 'nearest' });
  });
});
