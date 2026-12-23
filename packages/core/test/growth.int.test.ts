import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema, sql } from '@gk/db';
import { createFakeProvider } from '@gk/payments';
import {
  addBooklistToCart,
  bookPickupSlot,
  booklistDetail,
  cancelPreorder,
  confirmPickupHandover,
  createPreorder,
  decryptCode,
  deleteBooklist,
  demandForecast,
  type FulfilmentActor,
  type FulfilmentDeps,
  listChildren,
  listCompletion,
  loyaltySummary,
  markPacked,
  myPreorders,
  ownBrandMargin,
  partnerDashboard,
  pickupNoShows,
  pickupSlots,
  pointsBalance,
  quoteCart,
  recordReferral,
  pickupUpiUri,
  redeemPoints,
  reorderToCart,
  releasePreorders,
  removeChild,
  runRefillReminders,
  saveBooklist,
  saveChild,
  saveRefillReminder,
  slotStarts,
  startCheckout,
  startPacking,
  stockOuts,
  storeDay,
  verifyPickup,
  viewCart,
  importBooklistCsv,
  ensureReferralCode,
} from '../src';
import { actor, db, handle, loc, setStock, sku, WED_10AM } from './helpers';

const PEPPER = 'test-pepper-0123456789abcdef0123456789';
const NORTH = loc('store-blr-north');
const SCHOOL = loc('school-blr-north');
const deps: FulfilmentDeps = {
  db,
  payments: createFakeProvider({ secret: 'test-fake-payments-secret' }),
  pepper: PEPPER,
};
const range = { from: '2027-01-01', to: '2027-01-31' };
const created: string[] = [];

async function customer() {
  const userId = randomUUID();
  const phone = `+9196${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  await db
    .insert(schema.profiles)
    .values({ id: userId, phone, fullName: 'Growth Parent', marketingSmsConsent: true });
  created.push(userId);
  return userId;
}
async function setting(key: string, value: unknown) {
  await db.execute(sql`
    insert into settings (key, value) values (${key}, ${JSON.stringify(value)}::jsonb)
    on conflict (key) do update set value = excluded.value`);
}
async function notices(userId: string, key: string) {
  const [r] = (await db.execute(sql`
    select count(*)::int as n from notifications where user_id = ${userId} and template_key = ${key}`)) as unknown as {
    n: number;
  }[];
  return r!.n;
}
async function staff(): Promise<FulfilmentActor & { kind: 'user' }> {
  const [r] = (await db.execute(sql`
    select p.email from user_roles ur join profiles p on p.id = ur.user_id
     where ur.role = 'store_staff' and ur.location_id = ${NORTH} limit 1`)) as unknown as {
    email: string;
  }[];
  return { kind: 'user', user: (await actor(r!.email)).actor };
}

let booklistId = '';

beforeAll(async () => {
  await setStock('tie', { 'store-blr-north': 40 });
  await setStock('belt-m', { 'store-blr-north': 40 });
  await setStock('belt-s', {});
  for (const [k, v] of [
    ['pickup_hours_dummy', 0],
    ['loyalty_enabled', true],
  ] as const)
    await setting(k, v);
});

afterAll(async () => {
  if (booklistId)
    await deleteBooklist(await actor('catalog@gurukulam.test'), booklistId).catch(() => {});
  await setting('pay_at_store_enabled', false);
  await db.execute(sql`delete from settings where key = 'pickup_hours_dummy'`);
  await db.execute(sql`
    update locations set pickup_slot_minutes = null, pickup_slot_capacity = null where id = ${NORTH}`);
  await handle.close();
});

describe('booklists and pre-orders', () => {
  it('admin builds a list with an early-bird offer; shoppers add it to the cart', async () => {
    const admin = await actor('catalog@gurukulam.test');
    booklistId = await saveBooklist(admin, {
      schoolId: SCHOOL,
      grade: 5,
      academicYear: '2099-00',
      title: 'Test list Class 5',
      status: 'published',
      preorderOpen: true,
      earlyBirdBp: 1000,
      earlyBirdUntil: new Date('2099-01-01T00:00:00Z'),
    });
    await expect(
      importBooklistCsv(admin, booklistId, 'sku_code,quantity\nNOPE-1,2'),
    ).rejects.toThrow(/problems/);
    const codes = (await db.execute(sql`
      select sku_code from skus where id in (${sku('tie')}, ${sku('belt-m')}, ${sku('belt-s')})
      order by sku_code`)) as unknown as { sku_code: string }[];
    expect(codes).toHaveLength(3);
    const n = await importBooklistCsv(
      admin,
      booklistId,
      `sku_code,quantity,optional\n${codes.map((c, i) => `${c.sku_code},${i + 1},${i === 2 ? 'yes' : ''}`).join('\n')}`,
    );
    expect(n).toBe(3);
    const d = await booklistDetail(db, booklistId, { pincode: '560094', now: WED_10AM });
    expect(d!.lines).toHaveLength(3);
    const tie = d!.lines.find((l) => l.skuId === sku('tie'))!;
    // 10% early bird off Rs 120.
    expect(tie.pricePaise).toBe(10800);
    expect(tie.offerLabel).toMatch(/Early bird/);

    const owner = { guestToken: `bl-${randomUUID()}` };
    const r = await addBooklistToCart(db, owner, {
      booklistId,
      pincode: '560094',
      prefer: 'pickup',
      skuIds: [sku('tie'), sku('belt-s')],
    });
    expect(r.added).toBe(1);
    expect(r.missing).toEqual([sku('belt-s')]);
    const view = await viewCart(db, owner, { pincode: '560094', now: WED_10AM });
    expect(view.lines[0]!.fulfilment).toBe('pickup');
    await db.execute(sql`delete from carts where guest_token = ${owner.guestToken}`);
  });

  it('pre-orders capture demand, and releasing them tells each family once', async () => {
    const u = await customer();
    const kid = await saveChild(db, u, { name: 'Aarav', schoolId: SCHOOL, grade: 5, section: 'b' });
    expect((await listChildren(db, u))[0]).toMatchObject({ name: 'Aarav', section: 'B', grade: 5 });
    const id = await createPreorder(db, u, { booklistId, studentId: kid });
    const again = await createPreorder(db, u, { booklistId, studentId: kid });
    expect(again).toBe(id);
    const mine = await myPreorders(db, u);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.items.length).toBe(2); // required lines only
    expect(await notices(u, 'preorder.placed')).toBeGreaterThan(0);

    const admin = await actor('catalog@gurukulam.test');
    expect(await releasePreorders(admin, booklistId)).toBeGreaterThanOrEqual(1);
    expect(await releasePreorders(admin, booklistId)).toBe(0);
    expect(await notices(u, 'preorder.ready')).toBeGreaterThan(0);
    const f = await demandForecast(admin, { from: '2028-01-06', days: 30 });
    expect(f.rows.some((r) => r.preorders && Number(r.preorders) > 0)).toBe(true);
    await cancelPreorder(db, u, id);
    await removeChild(db, u, kid);
  });
});

describe('pay at store, pickup slots, points', () => {
  it('is refused while switched off, then collected at handover and earns points', async () => {
    const u = await customer();
    await setting('pay_at_store_enabled', false);
    await db.insert(schema.cartItems).values({
      cartId: (
        await db
          .insert(schema.carts)
          .values({ userId: u, pincode: '560094' })
          .returning({ id: schema.carts.id })
      )[0]!.id,
      skuId: sku('belt-m'),
      quantity: 2,
      fulfilment: 'pickup',
      pickupLocationId: NORTH,
    });
    const start = () =>
      startCheckout(deps, {
        userId: u,
        paymentMode: 'pay_at_store',
        idempotencyKey: randomUUID(),
        now: WED_10AM,
      });
    await expect(start()).rejects.toThrow(/not available/);
    await setting('pay_at_store_enabled', true);
    const s = await start();
    expect(s.orderNo).toBeTruthy();

    // Buy it again (D-154): back in a fresh cart at today's prices; a stranger can't.
    const again = await reorderToCart(
      db,
      { userId: u },
      {
        userId: u,
        orderNo: s.orderNo!,
        pincode: '560094',
        prefer: 'pickup',
        now: WED_10AM,
      },
    );
    expect(again).toEqual({ added: 1, missing: [] });
    const view = await viewCart(db, { userId: u }, { pincode: '560094', now: WED_10AM });
    expect(view.lines.map((l) => [l.skuId, l.quantity])).toEqual([[sku('belt-m'), 2]]);
    await expect(
      reorderToCart(
        db,
        { userId: u },
        {
          userId: randomUUID(),
          orderNo: s.orderNo!,
          pincode: '560094',
        },
      ),
    ).rejects.toThrow(/not found/);
    await db.execute(
      sql`delete from cart_items where cart_id in (select id from carts where user_id = ${u} and status = 'active')`,
    );
    const [ship] = await db
      .select()
      .from(schema.shipments)
      .where(sql`${schema.shipments.orderId} = ${s.orderId!}`);

    // Slots: two 60-minute slots of one pickup each.
    await db.execute(sql`
      update locations set pickup_slot_minutes = 60, pickup_slot_capacity = 1 where id = ${NORTH}`);
    const plan = await pickupSlots(db, u, ship!.id, WED_10AM);
    expect(plan.enabled).toBe(true);
    expect(plan.slots.length).toBeGreaterThan(1);
    const first = plan.slots[0]!;
    await bookPickupSlot(db, u, ship!.id, first.startsAt, WED_10AM);
    expect((await pickupSlots(db, u, ship!.id, WED_10AM)).bookedAt).toBe(first.startsAt);
    const other = await customer();
    await expect(bookPickupSlot(db, other, ship!.id, first.startsAt, WED_10AM)).rejects.toThrow();

    const st = await staff();
    await startPacking(deps, st, { shipmentId: ship!.id }, { now: WED_10AM });
    await markPacked(deps, st, { shipmentId: ship!.id }, { now: WED_10AM });
    const day = await storeDay(db, NORTH, WED_10AM);
    expect(day.ready).toBeGreaterThan(0);
    const [c] = await db
      .select()
      .from(schema.verificationCodes)
      .where(sql`${schema.verificationCodes.shipmentId} = ${ship!.id}`);
    const code = decryptCode(PEPPER, c!.codeCipher!)!;
    const v = await verifyPickup(deps, st, {
      locationId: NORTH,
      code,
      shipmentRef: ship!.shipmentNo,
    });
    // Rs 150 less the 10% early bird of the test list above, two of them.
    expect(v.ok && v.collectPaise).toBe(27000);
    // UPI QR at the desk (D-155): only once the shop has a UPI id, for exactly what is due.
    const upi = {
      amountPaise: 27000,
      shipmentNo: ship!.shipmentNo,
      orderNo: s.orderNo!,
      fallbackName: 'Shop',
    };
    await setting('upi_vpa', '');
    expect(await pickupUpiUri(db, upi)).toBeNull();
    await setting('upi_vpa', 'gk.test@okicici');
    const uri = await pickupUpiUri(db, upi);
    expect(uri).toMatch(/^upi:\/\/pay\?pa=gk\.test%40okicici&pn=Shop&am=270\.00&cu=INR/);
    expect(await pickupUpiUri(db, { ...upi, amountPaise: 0 })).toBeNull();
    await setting('upi_vpa', '');
    await expect(confirmPickupHandover(deps, st, { shipmentId: ship!.id, code })).rejects.toThrow(
      /collect the payment/,
    );
    const done = await confirmPickupHandover(deps, st, {
      shipmentId: ship!.id,
      code,
      payment: { method: 'cash' },
    });
    expect(done.ok).toBe(true);
    // 1% of Rs 270 = Rs 2.70 = 2 points.
    expect(await pointsBalance(db, u)).toBe(2);
  });

  it('points become a personal coupon only its owner can use; referrals pay both sides', async () => {
    const u = await customer();
    await db
      .insert(schema.loyaltyLedger)
      .values({ userId: u, points: 150, kind: 'adjust', note: 't' });
    await expect(redeemPoints(db, u, 50)).rejects.toThrow(/at least/);
    await expect(redeemPoints(db, u, 500)).rejects.toThrow(/that many/);
    const { code, valuePaise } = await redeemPoints(db, u, 120);
    expect(valuePaise).toBe(12000);
    expect(await pointsBalance(db, u)).toBe(30);
    const line = [{ lineId: 'a', skuId: sku('tie'), quantity: 2, shipmentKey: 'k' }];
    const mine = await quoteCart(db, { lines: line, couponCode: code, userId: u, now: WED_10AM });
    expect(mine.couponProblem).toBeNull();
    const someone = await customer();
    const theirs = await quoteCart(db, {
      lines: line,
      couponCode: code,
      userId: someone,
      now: WED_10AM,
    });
    expect(theirs.couponProblem?.code).toBe('not_found');

    const ref = await ensureReferralCode(db, u);
    expect(await ensureReferralCode(db, u)).toBe(ref);
    const friend = await customer();
    expect(await recordReferral(db, friend, ref)).toBe(true);
    expect(await recordReferral(db, friend, ref)).toBe(false);
    expect(await recordReferral(db, u, ref)).toBe(false);
    const sum = await loyaltySummary(db, u);
    expect(sum.referrals.joined).toBe(1);
    expect(sum.coupons.map((c) => c.code)).toContain(code);
  });
});

describe('refill reminders and reports', () => {
  it('sends a due reminder once to parents with a matching child', async () => {
    const admin = await actor('catalog@gurukulam.test');
    const u = await customer();
    await saveChild(db, u, { name: 'Diya', schoolId: SCHOOL, grade: 3 });
    const quiet = await customer();
    await db.execute(sql`update profiles set marketing_sms_consent = false where id = ${quiet}`);
    await saveChild(db, quiet, { name: 'Ira', schoolId: SCHOOL, grade: 3 });
    const id = await saveRefillReminder(admin, {
      title: 'Term 2 refill',
      message: 'Notebooks and pens for term two are in. Stock up now.',
      link: '/c/notebooks',
      schoolId: SCHOOL,
      gradeMin: 3,
      gradeMax: 3,
      sendOn: '2000-01-01',
    });
    const r = await runRefillReminders(db, { now: WED_10AM });
    expect(r.reminders).toBeGreaterThanOrEqual(1);
    expect(await notices(u, 'refill.reminder')).toBeGreaterThan(0);
    expect(await notices(quiet, 'refill.reminder')).toBe(0); // no marketing consent
    expect((await runRefillReminders(db, { now: WED_10AM })).reminders).toBe(0);
    const [row] = await db
      .select()
      .from(schema.refillReminders)
      .where(sql`${schema.refillReminders.id} = ${id}`);
    expect(row!.status).toBe('sent');
    expect(row!.sentCount).toBeGreaterThanOrEqual(1);
  });

  it('reports run', async () => {
    const admin = await actor('catalog@gurukulam.test');
    for (const rep of [
      await listCompletion(admin, range),
      await pickupNoShows(admin, range),
      await stockOuts(admin, range),
      await ownBrandMargin(admin, range),
    ])
      expect(Array.isArray(rep.rows)).toBe(true);
    const p = await partnerDashboard(db, SCHOOL, range);
    expect(p!.school.id).toBe(SCHOOL);
  });

  it('slot starts skip the past and follow pickup hours', () => {
    const s = slotStarts({ wed: [['09:00', '12:00']] }, 60, '2027-01-06', '2027-01-06', WED_10AM);
    // 10:00 is now, 10:30 cut-off: only 11:00 is left.
    expect(s.map((x) => x.time)).toEqual(['11:00']);
  });
});
