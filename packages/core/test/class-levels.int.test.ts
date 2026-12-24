import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from '@gk/db';
import { DEFAULT_CLASS_LEVELS, gradeLabel, setClassLevels } from '@gk/validators';
import {
  type AdminContext,
  CLASS_LEVELS_KEY,
  DomainError,
  freeClassPositions,
  getClassLevels,
  saveClassLevels,
} from '../src';
import { actor, db } from './helpers';

let admin: AdminContext;
let manager: AdminContext;
let saved: unknown;
beforeAll(async () => {
  admin = await actor('catalog@gurukulam.test');
  manager = await actor('manager.gk-blr-n@gurukulam.test');
  const [row] = (await db.execute(
    sql`select value from settings where key = ${CLASS_LEVELS_KEY}`,
  )) as unknown as { value: unknown }[];
  saved = row?.value;
});
afterAll(async () => {
  if (saved === undefined)
    await db.execute(sql`delete from settings where key = ${CLASS_LEVELS_KEY}`);
  else
    await db.execute(
      sql`update settings set value = ${JSON.stringify(saved)}::jsonb where key = ${CLASS_LEVELS_KEY}`,
    );
  setClassLevels(DEFAULT_CLASS_LEVELS);
});

describe('class levels (D-186)', () => {
  it('renames, hides and adds levels; removes only unused ones', async () => {
    await db.execute(sql`delete from settings where key = ${CLASS_LEVELS_KEY}`);
    const base = await getClassLevels(db);
    expect(base.map((l) => l.label).slice(0, 3)).toEqual(['Nursery', 'LKG', 'UKG']);

    await expect(saveClassLevels(manager, base)).rejects.toThrow();
    const next = await saveClassLevels(admin, [
      ...base.map((l) =>
        l.grade === -2 ? { ...l, label: 'Pre-KG' } : l.grade === 12 ? { ...l, active: false } : l,
      ),
      { grade: -3, label: 'Playgroup', active: true },
      { grade: 13, label: 'Diploma', active: true },
    ]);
    expect(next[0]).toEqual({ grade: -3, label: 'Playgroup', active: true });
    expect((await getClassLevels(db)).find((l) => l.grade === -2)?.label).toBe('Pre-KG');
    setClassLevels(next);
    expect(gradeLabel(-3)).toBe('Playgroup');
    expect(gradeLabel(13)).toBe('Diploma');

    // A grade in use (seeded products are tagged Class 1) cannot be removed.
    const err = await saveClassLevels(
      admin,
      next.filter((l) => l.grade !== 1),
    ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DomainError);
    expect((err as DomainError).code).toBe('class_in_use');
    // An unused one can.
    const fewer = await saveClassLevels(
      admin,
      next.filter((l) => l.grade !== 13),
    );
    expect(fewer.some((l) => l.grade === 13)).toBe(false);

    // Duplicate names and out-of-range positions are refused; one class must stay shown.
    await expect(
      saveClassLevels(admin, [...fewer, { grade: 14, label: 'pre-kg', active: true }]),
    ).rejects.toThrow(/not valid/);
    await expect(
      saveClassLevels(admin, [...fewer, { grade: 99, label: 'Far', active: true }]),
    ).rejects.toThrow(/not valid/);
    await expect(
      saveClassLevels(
        admin,
        fewer.map((l) => ({ ...l, active: false })),
      ),
    ).rejects.toThrow(/at least one/);

    // One choice per gap, not one per free number.
    expect(freeClassPositions(fewer, -5, 20)).toEqual([
      { grade: -4, before: 'Playgroup', after: null },
      { grade: 13, before: null, after: 'Class 12' },
    ]);
    expect(
      freeClassPositions(
        fewer.filter((l) => l.grade !== 5),
        -5,
        20,
      ).map((f) => f.grade),
    ).toEqual([-4, 5, 13]);
  });
});
