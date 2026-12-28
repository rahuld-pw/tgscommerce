import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema, sql } from '@gk/db';
import { DEFAULT_SEASON, getSeason, saveSeason, seasonProgress, seasonView } from '../src';
import type { AdminContext } from '../src';
import { actor, db, handle, loc, setStock, sku } from './helpers';
import { placePaidOrder } from './order-helper';

let admin: AdminContext;
let saved: unknown;
const schoolId = randomUUID();

beforeAll(async () => {
  admin = await actor('admin@penpencil.test');
  await setStock('pencils-hb', { 'store-blr-north': 20 });
  saved = await getSeason(db);
  await db.insert(schema.schools).values({
    id: schoolId,
    name: `Season School ${schoolId.slice(0, 6)}`,
    slug: `season-${schoolId.slice(0, 8)}`,
    city: 'Bengaluru',
  });
});
afterAll(async () => {
  await db.execute(
    sql`update settings set value = ${JSON.stringify(saved)}::jsonb where key = 'school_season'`,
  );
  await handle.close();
});

async function family(grade: number, ordered: boolean) {
  let id: string;
  if (ordered) {
    id = (
      await placePaidOrder('Karnataka', '560094', {
        skuId: sku('pencils-hb'),
        quantity: 1,
        fulfilment: 'pickup',
        pickupLocationId: loc('store-blr-north'),
      })
    ).userId;
  } else {
    id = randomUUID();
    await db.insert(schema.profiles).values({
      id,
      phone: `+9197${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`,
      fullName: 'Season Parent',
    });
  }
  await db.insert(schema.studentProfiles).values({ userId: id, name: 'Kid', schoolId, grade });
  return id;
}

describe('back-to-school season (D-191)', () => {
  it('counts down in IST days and hides once schools reopen', () => {
    const s = { ...DEFAULT_SEASON, enabled: true, startsOn: '2027-06-01' };
    expect(seasonView(s, new Date('2027-05-30T23:00:00+05:30'))!.daysLeft).toBe(2);
    expect(seasonView(s, new Date('2027-06-01T08:00:00+05:30'))!.daysLeft).toBe(0);
    expect(seasonView(s, new Date('2027-06-02T08:00:00+05:30'))).toBeNull();
    expect(seasonView({ ...s, enabled: false }, new Date('2027-05-01T08:00:00+05:30'))).toBeNull();
  });

  it('saves the season (audited) and rejects odd dates', async () => {
    await expect(
      saveSeason(admin, { ...DEFAULT_SEASON, ordersFrom: '2027-07-01', startsOn: '2027-06-01' }),
    ).rejects.toThrow(/before schools reopen/);
    await saveSeason(admin, { ...DEFAULT_SEASON, enabled: true, ordersFrom: '2026-01-01' });
    expect((await getSeason(db)).enabled).toBe(true);
  });

  it('shows per class who ordered and who still needs a nudge', async () => {
    await family(5, true);
    await family(5, false);
    await family(6, false);
    const p = await seasonProgress(db, schoolId, { ordersFrom: '2026-01-01' });
    const five = p.rows.find((r) => r.grade === 5)!;
    expect(five).toMatchObject({ families: 2, ordered: 1, waiting: 1 });
    expect(p.totals).toMatchObject({ families: 3, ordered: 1, waiting: 2 });
    // Orders before the season start do not count.
    const later = await seasonProgress(db, schoolId, { ordersFrom: '2099-01-01' });
    expect(later.totals.ordered).toBe(0);
  });
});
