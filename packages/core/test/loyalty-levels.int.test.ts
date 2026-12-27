import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { schema, sql } from '@gk/db';
import {
  birthdayKeys,
  levelFor,
  levelStatus,
  myBirthdayTreats,
  runBirthdayTreats,
  saveChild,
  withBonus,
} from '../src';
import { db, handle } from './helpers';

afterAll(() => handle.close());

const S = { silverPoints: 500, goldPoints: 1500, silverBonusBp: 2500, goldBonusBp: 5000 };

async function parent() {
  const id = randomUUID();
  await db.insert(schema.profiles).values({
    id,
    phone: `+9196${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`,
    email: `bday-${id.slice(0, 8)}@example.test`,
    fullName: 'Birthday Parent',
  });
  return id;
}

describe('loyalty levels and birthday treats (D-190)', () => {
  it('works out levels and bonuses', () => {
    expect(levelFor(0, S)).toMatchObject({
      level: 'member',
      bonusBp: 0,
      next: { level: 'silver', pointsToGo: 500 },
    });
    expect(levelFor(700, S)).toMatchObject({
      level: 'silver',
      bonusBp: 2500,
      next: { level: 'gold', pointsToGo: 800 },
    });
    expect(levelFor(1500, S)).toMatchObject({ level: 'gold', next: null });
    expect(withBonus(100, 2500)).toBe(125);
    expect(withBonus(7, 5000)).toBe(10);
  });

  it('counts only order points from the last 12 months', async () => {
    const u = await parent();
    await db.insert(schema.loyaltyLedger).values([
      { userId: u, points: 600, kind: 'earn', note: 'recent' },
      { userId: u, points: -300, kind: 'redeem', note: 'used' },
    ]);
    await db.execute(sql`insert into loyalty_ledger (user_id, points, kind, note, created_at)
      values (${u}, 5000, 'earn', 'old', now() - interval '400 days')`);
    const s = await levelStatus(db, u);
    expect(s.earned12m).toBe(600);
    expect(s.level).toBe('silver');
  });

  it('celebrates leap-day birthdays on 28 February', () => {
    expect(birthdayKeys('2027-02-28')).toEqual(['02-28', '02-29']);
    expect(birthdayKeys('2028-02-28')).toEqual(['02-28']);
    expect(birthdayKeys('2027-07-04')).toEqual(['07-04']);
  });

  it('gives one treat per child per year on the birthday', async () => {
    const u = await parent();
    await saveChild(db, u, { name: 'Ira', birthDate: '2018-03-15' });
    await expect(saveChild(db, u, { name: 'Future', birthDate: '2099-01-01' })).rejects.toThrow(
      /birth date/,
    );
    const day = new Date('2027-03-15T09:00:00+05:30');
    const r1 = await runBirthdayTreats(db, { now: day });
    expect(r1.treats).toBeGreaterThanOrEqual(1);
    const again = await runBirthdayTreats(db, { now: day });
    const mine = await myBirthdayTreats(db, u);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ childName: 'Ira', year: 2027, used: false });
    expect(mine[0]!.code).toMatch(/^BDAY-/);
    expect(again.treats).toBe(0);
    const [n] = (await db.execute(sql`
      select count(*)::int as n from notifications where user_id = ${u} and template_key = 'birthday.treat'`)) as unknown as {
      n: number;
    }[];
    expect(n!.n).toBeGreaterThan(0);
    // Not on another day.
    expect(
      (await runBirthdayTreats(db, { now: new Date('2027-03-16T09:00:00+05:30') })).treats,
    ).toBe(0);
  });
});
