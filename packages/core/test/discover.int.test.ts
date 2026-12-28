import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema, sql } from '@gk/db';
import { DEFAULT_FUN_SETTINGS, parsePrizeLines } from '@gk/validators';
import {
  dealOfTheDay,
  finderClasses,
  finderResult,
  finderSchool,
  getFunSettings,
  myPrizes,
  pickPrize,
  recentOrderCount,
  revealScratch,
  saveFunSettings,
  scratchStatus,
  searchSuggestions,
  spinStatus,
  spinWheel,
} from '../src';
import { actor, db, handle, loc, setStock, sku } from './helpers';
import { placePaidOrder } from './order-helper';

const NORTH = loc('store-blr-north');
let saved: unknown = null;

beforeAll(async () => {
  await setStock('pencils-hb', { 'store-blr-north': 40 });
  const [row] = await db
    .select({ value: schema.settings.value })
    .from(schema.settings)
    .where(sql`${schema.settings.key} = 'fun_settings'`);
  saved = row?.value ?? null;
});
afterAll(async () => {
  if (saved === null) await db.execute(sql`delete from settings where key = 'fun_settings'`);
  else
    await db.execute(
      sql`update settings set value = ${JSON.stringify(saved)}::jsonb where key = 'fun_settings'`,
    );
  await handle.close();
});

async function order() {
  const o = await placePaidOrder('Karnataka', '560094', {
    skuId: sku('pencils-hb'),
    quantity: 1,
    fulfilment: 'pickup',
    pickupLocationId: NORTH,
  });
  const [r] = (await db.execute(
    sql`select order_no from orders where id = ${o.orderId}`,
  )) as unknown as { order_no: string }[];
  return { ...o, orderNo: r!.order_no };
}

describe('discovery (D-187)', () => {
  it('suggests products, categories and popular words', async () => {
    const s = await searchSuggestions(db, 'pencil', { pincode: '560094' });
    expect(s.products.length).toBeGreaterThan(0);
    expect(s.products.length).toBeLessThanOrEqual(6);
    expect(s.products.some((p) => /pencil/i.test(p.name))).toBe(true);
    const short = await searchSuggestions(db, 'p', {});
    expect(short.products).toEqual([]);
    expect(Array.isArray(short.popular)).toBe(true);
  });

  it('counts recent orders for a product', async () => {
    const [p] = (await db.execute(
      sql`select product_id from skus where id = ${sku('pencils-hb')}`,
    )) as unknown as { product_id: string }[];
    const before = await recentOrderCount(db, p!.product_id);
    await order();
    expect(await recentOrderCount(db, p!.product_id)).toBe(before + 1);
  });

  it('kit finder lists classes and what a class needs', async () => {
    const school = await finderSchool(db, 'penpencil-bengaluru-north');
    expect(school).not.toBeNull();
    const classes = await finderClasses(db, school!.id);
    expect(classes.length).toBeGreaterThan(0);
    const one = classes.find((c) => c.grade === 1);
    expect(one && one.lists + one.kits).toBeGreaterThan(0);
    const r = await finderResult(db, { schoolSlug: school!.slug, grade: 1, pincode: '560094' });
    expect(r!.lists.length + r!.kits.length).toBeGreaterThan(0);
    expect(await finderResult(db, { schoolSlug: 'no-such-school', grade: 1 })).toBeNull();
  });
});

describe('deals and prizes (D-187)', () => {
  it('parses prize lines and picks by weight', () => {
    expect(parsePrizeLines('₹50 off | flat | 50 | 3\nTry again | none | 0 | 1')).toEqual([
      { label: '₹50 off', kind: 'flat', value: 5000, weight: 3 },
      { label: 'Try again', kind: 'none', value: 0, weight: 1 },
    ]);
    expect(parsePrizeLines('bad line')).toBeNull();
    const prizes = DEFAULT_FUN_SETTINGS.prizes;
    expect(pickPrize(prizes, 0)).toBe(0);
    expect(pickPrize(prizes, 39)).toBe(0);
    expect(pickPrize(prizes, 40)).toBe(1);
    expect(pickPrize(prizes, 99)).toBe(prizes.length - 1);
  });

  it('only admins save the settings; off by default', async () => {
    await db.execute(sql`delete from settings where key = 'fun_settings'`);
    const s = await getFunSettings(db);
    expect(s.scratchEnabled).toBe(false);
    expect(s.spinEnabled).toBe(false);
    const staff = await actor('staff.gk-blr-n@penpencil.test');
    await expect(saveFunSettings(staff, { ...s, spinEnabled: true })).rejects.toThrow();
    const admin = await actor('admin@penpencil.test');
    await expect(
      saveFunSettings(admin, {
        ...s,
        prizes: [{ label: 'x', kind: 'percent', value: 9000, weight: 1 }, s.prizes[0]],
      }),
    ).rejects.toThrow();
  });

  it('refuses a spin or scratch while switched off', async () => {
    const o = await order();
    expect((await scratchStatus(db, o.userId, o.orderNo)).eligible).toBe(false);
    await expect(spinWheel(db, o.userId)).rejects.toThrow();
    await expect(revealScratch(db, o.userId, o.orderNo)).rejects.toThrow();
  });

  it('one spin and one scratch per customer, each with a personal one-use coupon', async () => {
    const admin = await actor('admin@penpencil.test');
    await saveFunSettings(admin, {
      ...DEFAULT_FUN_SETTINGS,
      scratchEnabled: true,
      spinEnabled: true,
      // Nearly always ₹40, so the checks below run; the code path is the same either way.
      prizes: [
        { label: '₹40 off', kind: 'flat', value: 4000, weight: 1000 },
        { label: 'Rare', kind: 'flat', value: 100, weight: 1 },
      ],
    });
    const o = await order();
    expect((await spinStatus(db, o.userId)).played).toBeNull();
    const [a, b] = await Promise.all([spinWheel(db, o.userId), spinWheel(db, o.userId)]);
    expect(a.prize.code).toBe(b.prize.code);
    const spun = a.prize;
    if (spun.label === '₹40 off') {
      expect(spun.code).toMatch(/^WIN-[0-9A-F]{8}$/);
      const [c] = (await db.execute(sql`
        select owner_user_id, usage_limit, per_user_limit, value, min_order_paise
        from coupons where code = ${spun.code}`)) as unknown as Record<string, unknown>[];
      expect(c).toMatchObject({
        owner_user_id: o.userId,
        usage_limit: 1,
        per_user_limit: 1,
        value: 4000,
      });
      expect(Number(c!.min_order_paise)).toBe(DEFAULT_FUN_SETTINGS.minOrderPaise);
    }
    expect((await spinStatus(db, o.userId)).played?.code).toBe(spun.code);

    // Scratch: only the first order.
    const st = await scratchStatus(db, o.userId, o.orderNo);
    expect(st).toEqual({ eligible: true, prize: null });
    const prize = await revealScratch(db, o.userId, o.orderNo);
    expect(await revealScratch(db, o.userId, o.orderNo)).toEqual(prize);
    const mine = await myPrizes(db, o.userId);
    expect(mine.length).toBe([spun, prize].filter((p) => p.kind !== 'none').length);
    expect(mine.every((p) => !p.used)).toBe(true);
    const draws = (await db.execute(
      sql`select kind from prize_draws where user_id = ${o.userId} order by kind`,
    )) as unknown as { kind: string }[];
    expect(draws.map((d) => d.kind)).toEqual(['scratch', 'spin']);
  });

  it('picks a deal of the day that ends by IST midnight', async () => {
    const now = new Date('2027-01-10T12:00:00+05:30');
    const d = await dealOfTheDay(db, { pincode: '560094', now });
    if (d) {
      expect(new Date(d.endsAt).getTime()).toBeLessThanOrEqual(
        new Date('2027-01-11T00:00:00+05:30').getTime(),
      );
      expect(d.product.mrpPaise).toBeGreaterThan(
        d.product.offer?.pricePaise ?? d.product.pricePaise,
      );
    }
    const admin = await actor('admin@penpencil.test');
    const [p] = (await db.execute(
      sql`select product_id from skus where id = ${sku('pencils-hb')}`,
    )) as unknown as { product_id: string }[];
    await saveFunSettings(admin, { ...(await getFunSettings(db)), dealProductId: p!.product_id });
    const picked = await dealOfTheDay(db, { pincode: '560094', now });
    expect(picked?.product.id).toBe(p!.product_id);
  });
});
