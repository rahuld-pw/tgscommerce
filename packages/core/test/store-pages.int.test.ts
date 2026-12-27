import { afterAll, describe, expect, it } from 'vitest';
import { openState, publicStores, storePage } from '../src';
import { db, handle, setStock } from './helpers';

afterAll(() => handle.close());

const HOURS = { mon: [['09:00', '17:00']], sat: [['09:00', '13:00']] } as Parameters<
  typeof openState
>[0];

describe('store pages (D-188)', () => {
  it('works out open and closed in IST', () => {
    // Monday 2027-01-04 10:00 IST
    expect(openState(HOURS, new Date('2027-01-04T10:00:00+05:30'))).toMatchObject({
      open: true,
      until: '17:00',
    });
    expect(openState(HOURS, new Date('2027-01-04T08:00:00+05:30'))).toMatchObject({
      open: false,
      until: '09:00',
    });
    // After closing on Monday: next open day is Saturday.
    expect(openState(HOURS, new Date('2027-01-04T18:00:00+05:30'))).toMatchObject({
      open: false,
      until: null,
      nextDay: 'sat',
    });
    expect(openState({}, new Date()).nextDay).toBeNull();
  });

  it('lists visitable stores and shows one with stock', async () => {
    const stores = await publicStores(db);
    expect(stores.map((s) => s.code)).toContain('GK-BLR-N');
    expect(stores.map((s) => s.code)).not.toContain('CWH-BLR');
    await setStock('pencils-hb', { 'store-blr-north': 25 });
    const page = await storePage(db, 'gk-blr-n', { limit: 500 });
    expect(page!.store.name).toBeTruthy();
    expect(page!.store.hours).toHaveLength(7);
    expect(page!.inStock.some((p) => p.slug === 'pencils-hb')).toBe(true);
    expect(page!.queueWaiting).toBeGreaterThanOrEqual(0);
    expect(await storePage(db, 'cwh-blr')).toBeNull();
    expect(await storePage(db, 'nope')).toBeNull();
  });
});
