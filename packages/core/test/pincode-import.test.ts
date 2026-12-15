import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { schema, sql } from '@gk/db';
import {
  cityForDistrict,
  parsePincodeDirectory,
  upsertPincodes,
} from '../src/locations/pincode-import';
import { db, handle } from './helpers';

afterAll(() => handle.close());
const text = readFileSync(resolve(import.meta.dirname, 'fixtures/pincodes-sample.csv'), 'utf8');

describe('pincode directory import', () => {
  it('aggregates offices per pincode, maps districts to cities, drops bad coordinates', () => {
    const { rows, skipped } = parsePincodeDirectory(text);
    expect(skipped).toBe(1);
    expect(rows.map((r) => r.pincode)).toEqual(['560094', '570023', '571401', '600001']);
    const blr = rows[0]!;
    expect(blr).toMatchObject({
      city: 'Bengaluru',
      district: 'Bengaluru Urban',
      state: 'Karnataka',
      officeName: 'Sanjaynagar S.O',
    });
    expect(blr.lat).toBeCloseTo(13.0364, 3);
    expect(rows[1]).toMatchObject({ city: 'Mysuru', lat: null });
    expect(rows[3]).toMatchObject({ city: 'Chennai', state: 'Tamil Nadu', lat: 13.0878 }); // (0,0) ignored
    expect(cityForDistrict('NORTH 24 PARGANAS')).toBe('North 24 Parganas');
  });

  it('upserts and keeps existing coordinates when the file has none', async () => {
    const [before] = await db
      .select()
      .from(schema.pincodes)
      .where(sql`${schema.pincodes.pincode} = '570023'`);
    await upsertPincodes(db, parsePincodeDirectory(text).rows, 2);
    const [after] = await db
      .select()
      .from(schema.pincodes)
      .where(sql`${schema.pincodes.pincode} = '570023'`);
    expect(after!.lat).toBe(before!.lat);
    const [mandya] = await db
      .select()
      .from(schema.pincodes)
      .where(sql`${schema.pincodes.pincode} = '571401'`);
    expect(mandya).toMatchObject({ city: 'Mandya', lat: 12.5223 });
  });
});
