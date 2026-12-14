import { afterAll, describe, expect, it } from 'vitest';
import { schema, sql } from '@gk/db';
import {
  getServiceContext,
  invalidateServiceContexts,
  invalidateStock,
  resolveAvailability,
  serviceableSkus,
} from '../src';
import { allSkuIds, db, handle, loc, setStock, sku, WED_10AM } from './helpers';

afterAll(() => handle.close());
const opts = { now: WED_10AM };

describe('service context from seeded service areas', () => {
  it('Bengaluru 560094: both city stores offer pickup; BLR North delivers itself; central by courier', async () => {
    const ctx = await getServiceContext(db, '560094');
    const by = Object.fromEntries(ctx.candidates.map((c) => [c.code, c]));
    expect(by['GK-BLR-N']?.pickup).toBeDefined();
    expect(by['GK-BLR-N']?.ownDelivery).toEqual({ etaMinDays: 1, etaMaxDays: 2 });
    expect(by['GK-BLR-S']?.pickup).toBeDefined();
    expect(by['GK-BLR-S']?.ownDelivery).toBeUndefined(); // 560094 is not in BLR South's own-delivery list
    expect(by['CWH-BLR']?.courier).toEqual({ etaMinDays: 2, etaMaxDays: 4 }); // state row beats all-India row
    expect(by['GK-MYS']?.pickup).toBeUndefined();
    expect(by['GK-MYS']?.courier).toBeDefined();
  });

  it('Chennai 600001: only the central warehouse, by courier', async () => {
    const ctx = await getServiceContext(db, '600001');
    expect(ctx.candidates.map((c) => [c.code, !!c.courier, !!c.pickup])).toEqual([
      ['CWH-BLR', true, false],
    ]);
    expect(ctx.candidates[0]!.courier).toEqual({ etaMinDays: 3, etaMaxDays: 6 });
  });

  it('unknown pincode', async () => {
    const r = await resolveAvailability(db, [{ skuId: sku('tie') }], '999999', opts);
    expect(r.known).toBe(false);
    expect(r.items[0]!.reason).toBe('unknown_pincode');
  });
});

describe('resolveAvailability (seeded DB)', () => {
  it('city store stock → pickup today + own delivery; other-city/central → delivery only', async () => {
    await setStock('tie', { 'store-blr-north': 4, 'store-mys': 2, 'cwh-blr': 100 });
    const blr = (await resolveAvailability(db, [{ skuId: sku('tie') }], '560094', opts)).items[0]!;
    expect(blr.pickupLocations.map((p) => [p.code, p.ready.when])).toEqual([['GK-BLR-N', 'today']]);
    expect(blr.deliveryOptions.map((d) => [d.code, d.mode])).toEqual([
      ['GK-BLR-N', 'own_delivery'],
      ['CWH-BLR', 'courier'],
      ['GK-MYS', 'courier'],
    ]);

    const chennai = (await resolveAvailability(db, [{ skuId: sku('tie') }], '600001', opts))
      .items[0]!;
    expect(chennai.pickupLocations).toEqual([]);
    expect(chennai.deliveryOptions.map((d) => d.code)).toEqual(['CWH-BLR']);

    const mysuru = (await resolveAvailability(db, [{ skuId: sku('tie') }], '570017', opts))
      .items[0]!;
    expect(mysuru.pickupLocations.map((p) => p.code)).toEqual(['GK-MYS']);
    expect(mysuru.bestDelivery?.mode).toBe('own_delivery');
  });

  it('only another city has stock → no pickup option', async () => {
    await setStock('ruler-30', { 'store-mys': 5 });
    const r = (await resolveAvailability(db, [{ skuId: sku('ruler-30') }], '560094', opts))
      .items[0]!;
    expect(r.pickupLocations).toEqual([]);
    expect(r.deliveryOptions.map((d) => [d.code, d.mode])).toEqual([['GK-MYS', 'courier']]);
    // ...and Chennai can't be reached from Mysuru (Karnataka-only courier) → not serviceable there
    const c = (await resolveAvailability(db, [{ skuId: sku('ruler-30') }], '600001', opts))
      .items[0]!;
    expect(c.serviceable).toBe(false);
  });

  it('virtual kit availability honours deselected optional components', async () => {
    // Class 5 kit (BLR South): atlas is optional
    for (const k of [
      'book-mathematics-5',
      'book-english-5',
      'book-science-5',
      'book-hindi-5',
      'geometry-box',
      'pens-blue',
    ]) {
      await setStock(k, { 'store-blr-south': 10 });
    }
    await setStock('notebook-ruled-172', { 'store-blr-south': 12 }); // 12 / 6 = 2 kits
    await setStock('atlas', {});
    const kitId = sku('kit-blr-south-5');
    const atlasId = sku('atlas');
    const full = (await resolveAvailability(db, [{ skuId: kitId }], '560078', opts)).items[0]!;
    expect(full.serviceable).toBe(false);
    const noAtlas = (
      await resolveAvailability(
        db,
        [{ skuId: kitId, deselectedComponentIds: [atlasId] }],
        '560078',
        opts,
      )
    ).items[0]!;
    expect(noAtlas.serviceable).toBe(true);
    expect(noAtlas.pickupLocations[0]?.available).toBe(2);
    const mandatory = (
      await resolveAvailability(
        db,
        [{ skuId: kitId, deselectedComponentIds: [sku('geometry-box')] }],
        '560078',
        opts,
      )
    ).items[0]!;
    expect(mandatory.reason).toBe('invalid_configuration');
  });

  it('pre-assembled kit uses its own stock, not components', async () => {
    const r = (await resolveAvailability(db, [{ skuId: sku('kit-mys-8') }], '570017', opts))
      .items[0]!;
    const [level] = await db
      .select()
      .from(schema.inventoryLevels)
      .where(
        sql`${schema.inventoryLevels.skuId} = ${sku('kit-mys-8')} and ${schema.inventoryLevels.locationId} = ${loc('store-mys')}`,
      );
    expect(r.serviceable).toBe((level?.onHand ?? 0) > 0);
  });

  it('stock is cached for up to 60 s; invalidateStock and fresh bypass it', async () => {
    await setStock('eraser', { 'store-blr-north': 3 });
    expect(
      (await resolveAvailability(db, [{ skuId: sku('eraser') }], '560094', opts)).items[0]!
        .serviceable,
    ).toBe(true);
    await db
      .update(schema.inventoryLevels)
      .set({ onHand: 0 })
      .where(sql`${schema.inventoryLevels.skuId} = ${sku('eraser')}`);
    expect(
      (await resolveAvailability(db, [{ skuId: sku('eraser') }], '560094', opts)).items[0]!
        .serviceable,
    ).toBe(true); // cached
    expect(
      (
        await resolveAvailability(db, [{ skuId: sku('eraser') }], '560094', {
          ...opts,
          fresh: true,
        })
      ).items[0]!.serviceable,
    ).toBe(false);
    invalidateStock([sku('eraser')]);
    expect(
      (await resolveAvailability(db, [{ skuId: sku('eraser') }], '560094', opts)).items[0]!
        .serviceable,
    ).toBe(false);
  });

  it('respects deactivated service areas after context invalidation', async () => {
    await setStock('belt-s', { 'cwh-blr': 10 });
    await db
      .update(schema.locationServiceAreas)
      .set({ active: false })
      .where(
        sql`${schema.locationServiceAreas.locationId} = ${loc('cwh-blr')} and ${schema.locationServiceAreas.allIndia}`,
      );
    invalidateServiceContexts();
    expect(
      (await resolveAvailability(db, [{ skuId: sku('belt-s') }], '600001', opts)).items[0]!.reason,
    ).toBe('not_serviceable');
    await db
      .update(schema.locationServiceAreas)
      .set({ active: true })
      .where(sql`${schema.locationServiceAreas.locationId} = ${loc('cwh-blr')}`);
    invalidateServiceContexts();
    expect(
      (await resolveAvailability(db, [{ skuId: sku('belt-s') }], '600001', opts)).items[0]!
        .serviceable,
    ).toBe(true);
  });
});

describe('serviceableSkus agrees with resolveAvailability', () => {
  it.each(['560094', '560078', '570017', '600001', '110001'])('pincode %s', async (pin) => {
    const ids = await allSkuIds();
    const one = await resolveAvailability(
      db,
      ids.map((skuId) => ({ skuId })),
      pin,
      { ...opts, fresh: true },
    );
    const expected = new Map(
      one.items
        .filter((i) => i.serviceable)
        .map((i) => [
          i.skuId,
          { pickup: i.pickupLocations.length > 0, delivery: i.deliveryOptions.length > 0 },
        ]),
    );
    const set = await serviceableSkus(db, pin, { ...opts, fresh: true });
    expect(new Map(set)).toEqual(expected);
  });
});
