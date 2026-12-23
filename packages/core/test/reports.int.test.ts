import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema, sql } from '@gk/db';
import { createFakeProvider, fakeCheckoutSignature } from '@gk/payments';
import {
  addToCart,
  type AdminContext,
  couponReport,
  dashboardStats,
  deadStock,
  type FulfilmentDeps,
  fulfilmentSla,
  getPreferences,
  istParts,
  listAudit,
  listOutbox,
  listTemplates,
  rangeBounds,
  type Report,
  reportCsv,
  retryNotification,
  salesReport,
  startCheckout,
  stockValuation,
  updatePreferences,
  updateTemplate,
  verifyCheckoutCallback,
  viewCart,
} from '../src';
import { actor, db, handle, loc, setStock, sku, WED_10AM } from './helpers';

const PAY_SECRET = 'test-fake-payments-secret';
const PEPPER = 'test-pepper-0123456789abcdef0123456789';
const CWH = loc('cwh-blr');
let deps: FulfilmentDeps;
let admin: AdminContext;
let staff: AdminContext;
const today = istParts(new Date()).date;
const range = { from: today, to: today };

const row = (r: Report, col: string, value: string) => r.rows.find((x) => x[col] === value);
const num = (r: Report, col: string, value: string, key: string) =>
  Number(row(r, col, value)?.[key] ?? 0);

async function placeOrder(quantity: number) {
  const userId = randomUUID();
  const phone = `+9195${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  await db.insert(schema.profiles).values({ id: userId, phone, fullName: 'Report Parent' });
  const [a] = await db
    .insert(schema.addresses)
    .values({
      userId,
      name: 'Report Parent',
      phone,
      line1: '1 Marine Drive',
      city: 'Mumbai',
      state: 'Maharashtra',
      pincode: '400001',
    })
    .returning();
  await addToCart(db, { userId }, { skuId: sku('crayons-24'), quantity });
  expect((await viewCart(db, { userId }, { pincode: '400001', now: WED_10AM })).ready).toBe(true);
  const s = await startCheckout(deps, {
    userId,
    addressId: a!.id,
    idempotencyKey: randomUUID(),
    now: WED_10AM,
  });
  const pid = `pay_${randomUUID().slice(0, 14)}`;
  const r = await verifyCheckoutCallback(deps, userId, {
    sessionId: s.sessionId,
    providerOrderId: s.payment!.providerOrderId,
    providerPaymentId: pid,
    signature: fakeCheckoutSignature(PAY_SECRET, s.payment!.providerOrderId, pid),
  });
  expect(r.outcome).toBe('placed');
  const [o] = await db
    .select()
    .from(schema.orders)
    .where(sql`${schema.orders.id} = ${r.orderId!}`);
  return { userId, order: o! };
}

beforeAll(async () => {
  deps = { db, payments: createFakeProvider({ secret: PAY_SECRET }), pepper: PEPPER };
  admin = await actor('admin@gurukulam.test');
  staff = await actor('staff.cwh-blr@gurukulam.test');
  await setStock('crayons-24', { 'cwh-blr': 60 });
});
afterAll(() => handle.close());

describe('ranges', () => {
  it('turns IST dates into a half-open UTC interval and checks limits', () => {
    expect(rangeBounds({ from: '2027-01-06', to: '2027-01-06' })).toEqual({
      start: '2027-01-05T18:30:00.000Z',
      end: '2027-01-06T18:30:00.000Z',
      days: 1,
    });
    expect(() => rangeBounds({ from: '2027-01-07', to: '2027-01-06' })).toThrow(/after/);
    expect(() => rangeBounds({ from: '2026-01-01', to: '2027-06-01' })).toThrow(/at most/);
    expect(() => rangeBounds({ from: '6/1/2027', to: '2027-01-06' })).toThrow(/YYYY-MM-DD/);
  });
});

describe('reports', () => {
  it('are for admins only', async () => {
    await expect(salesReport(staff, range, 'day')).rejects.toMatchObject({ code: 'forbidden' });
    await expect(listAudit(staff)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(listOutbox(staff)).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('sales by day, location, category and school move by exactly one order', async () => {
    const [category] = (await db.execute(sql`
      select c.name from products p join categories c on c.id = p.category_id
        join skus s on s.product_id = p.id where s.id = ${sku('crayons-24')}`)) as unknown as {
      name: string;
    }[];
    const [cwh] = await db
      .select({ name: schema.locations.name })
      .from(schema.locations)
      .where(sql`${schema.locations.id} = ${CWH}`);
    const before = {
      day: await salesReport(admin, range, 'day'),
      location: await salesReport(admin, range, 'location'),
      category: await salesReport(admin, range, 'category'),
      school: await salesReport(admin, range, 'school'),
      north: await salesReport(admin, range, 'day', { locationId: loc('blr-north') }),
    };
    const { order } = await placeOrder(3);
    const day = await salesReport(admin, range, 'day');
    expect(num(day, 'group', today, 'orders') - num(before.day, 'group', today, 'orders')).toBe(1);
    expect(num(day, 'group', today, 'units') - num(before.day, 'group', today, 'units')).toBe(3);
    // Net sales are after offers and coupon (D-094); crayons can carry a booklist early bird.
    expect(num(day, 'group', today, 'netSales') - num(before.day, 'group', today, 'netSales')).toBe(
      order.subtotalPaise - order.offerDiscountPaise - order.couponDiscountPaise,
    );
    expect(day.totals.orderValue! - before.day.totals.orderValue!).toBe(order.totalPaise);

    const byLoc = await salesReport(admin, range, 'location');
    expect(
      num(byLoc, 'group', cwh!.name, 'orderValue') -
        num(before.location, 'group', cwh!.name, 'orderValue'),
    ).toBe(order.totalPaise);
    const byCat = await salesReport(admin, range, 'category');
    expect(
      num(byCat, 'group', category!.name, 'units') -
        num(before.category, 'group', category!.name, 'units'),
    ).toBe(3);
    const bySchool = await salesReport(admin, range, 'school');
    expect(bySchool.totals.units! - before.school.totals.units!).toBe(3);

    // Filtered to another location, the order does not show.
    const north = await salesReport(admin, range, 'day', { locationId: loc('blr-north') });
    expect(north.totals.units).toBe(before.north.totals.units);
  });

  it('coupon report lists only orders with a coupon', async () => {
    const r = await couponReport(admin, range);
    expect(r.columns.map((c) => c.key)).toEqual([
      'code',
      'orders',
      'customers',
      'discount',
      'orderValue',
      'discountPct',
    ]);
    for (const x of r.rows) expect(x.orders).toBeGreaterThan(0);
  });

  it('values stock at average cost and at price', async () => {
    await db.execute(sql`
      insert into sku_location_costs (sku_id, location_id, avg_cost_paise)
      values (${sku('crayons-24')}, ${CWH}, 5000)
      on conflict (sku_id, location_id) do update set avg_cost_paise = 5000`);
    const detail = await stockValuation(admin, { locationId: CWH });
    const crayons = detail.rows.find((r) => r.skuCode && r.title === '24 shades')!;
    expect(crayons.unitCost).toBe(5000);
    expect(crayons.costValue).toBe(Number(crayons.onHand) * 5000);
    expect(crayons.retailValue).toBe(Number(crayons.onHand) * 8500);
    const summary = await stockValuation(admin);
    const cwhRow = summary.rows.find((r) => r.locationId === CWH)!;
    expect(cwhRow.costValue).toBe(detail.totals.costValue);
  });

  it('dead stock: stocked long ago with no recent sale', async () => {
    const soon = await deadStock(admin, { days: 30, locationId: CWH });
    // Crayons sold today, so they are not dead.
    expect(soon.rows.some((r) => r.title === '24 shades')).toBe(false);
    // A year from now nothing has sold in the last 30 days.
    const later = await deadStock(admin, {
      days: 30,
      locationId: CWH,
      now: new Date(Date.now() + 365 * 86_400_000),
    });
    expect(later.rows.some((r) => r.title === '24 shades')).toBe(true);
    await expect(deadStock(admin, { days: 0 })).rejects.toMatchObject({ code: 'invalid' });
  });

  it('fulfilment SLA counts shipments per location and mode', async () => {
    const r = await fulfilmentSla(admin, range);
    const courier = r.rows.find((x) => x.mode === 'courier' && x.shipments)!;
    expect(courier).toBeTruthy();
    expect(Number(courier.shipments)).toBeGreaterThanOrEqual(1);
  });

  it('exports CSV in rupees and defuses formula cells', () => {
    const csv = reportCsv(
      {
        columns: [
          { key: 'group', kind: 'text' },
          { key: 'netSales', kind: 'paise' },
        ],
        rows: [
          { group: '=HYPERLINK("x")', netSales: 123456 },
          { group: 'Books', netSales: -50 },
        ],
        totals: {},
      },
      { group: 'Group', netSales: 'Net sales (Rs)' },
    );
    expect(csv.split(/\r?\n/)).toEqual([
      'Group,Net sales (Rs)',
      `"'=HYPERLINK(""x"")",1234.56`,
      'Books,-0.50',
    ]);
  });

  it('dashboard counts today and the last 7 days', async () => {
    const before = await dashboardStats(admin);
    const { order } = await placeOrder(1);
    const after = await dashboardStats(admin);
    expect(after.week).toHaveLength(7);
    expect(after.week.at(-1)!.date).toBe(today);
    expect(after.today.orders - before.today.orders).toBe(1);
    expect(after.today.revenuePaise - before.today.revenuePaise).toBe(order.totalPaise);
    expect(after.openShipments.find((s) => s.status === 'confirmed')?.count).toBeGreaterThan(0);
  });
});

describe('audit log', () => {
  it('filters by action and paginates by id', async () => {
    const all = await listAudit(admin, { action: 'order.' });
    expect(all.rows.length).toBeGreaterThan(0);
    expect(all.rows.every((r) => r.action.startsWith('order.'))).toBe(true);
    expect(all.entityTypes).toContain('order');
    const ids = all.rows.map((r) => r.id);
    expect([...ids].sort((a, b) => b - a)).toEqual(ids);
    if (all.rows.length > 1) {
      const next = await listAudit(admin, { action: 'order.', before: ids[0] });
      expect(next.rows[0]!.id).toBeLessThan(ids[0]!);
    }
    // LIKE wildcards in the filter are literal.
    expect((await listAudit(admin, { action: '%' })).rows).toHaveLength(0);
  });
});

describe('notification admin', () => {
  it('validates template edits and audits them', async () => {
    const t = (await listTemplates(admin)).find(
      (x) => x.key === 'order.placed' && x.channel === 'sms',
    )!;
    await expect(
      updateTemplate(admin, { id: t.id, body: 'Order {{orderNo}} {{bogus}}', active: true }),
    ).rejects.toMatchObject({ code: 'invalid' });
    const push = (await listTemplates(admin)).find(
      (x) => x.key === 'order.placed' && x.channel === 'push',
    )!;
    await expect(
      updateTemplate(admin, { id: push.id, body: 'Code {{code}}', active: true }),
    ).rejects.toMatchObject({ code: 'invalid' });
    await updateTemplate(admin, {
      id: t.id,
      body: `${t.body} `,
      providerTemplateId: 'DLT-123',
      active: true,
    });
    const audit = await listAudit(admin, { entityType: 'notification_template', entityId: t.id });
    expect(audit.rows[0]!.action).toBe('notification_template.update');
    expect((await listTemplates(admin)).find((x) => x.id === t.id)!.providerTemplateId).toBe(
      'DLT-123',
    );
    await updateTemplate(admin, {
      id: t.id,
      body: t.body,
      providerTemplateId: t.providerTemplateId,
      active: true,
    });
  });

  it('retries a failed message', async () => {
    const [n] = await db
      .insert(schema.notifications)
      .values({
        channel: 'sms',
        templateKey: 'order.placed',
        payload: { orderNo: 'GK-RETRY' },
        toAddress: '+919800000000',
        status: 'failed',
        attempts: 6,
        error: 'gateway down',
      })
      .returning();
    const list = await listOutbox(admin, { status: 'failed', q: 'GK-RETRY' });
    expect(list.rows.map((r) => r.id)).toEqual([n!.id]);
    await retryNotification(admin, n!.id);
    const [after] = await db
      .select()
      .from(schema.notifications)
      .where(sql`${schema.notifications.id} = ${n!.id}`);
    expect(after).toMatchObject({ status: 'queued', attempts: 0 });
    await expect(retryNotification(admin, n!.id)).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('preferences', () => {
  it('updates consent, stamps the time and audits the change', async () => {
    const { userId } = await placeOrder(1);
    expect(await getPreferences(db, userId)).toEqual({
      sms: true,
      whatsapp: false,
      email: true,
      push: true,
      marketing: false,
      hasEmail: false,
    });
    const p = await updatePreferences(db, userId, { whatsapp: true, push: false });
    expect(p).toMatchObject({ whatsapp: true, push: false, marketing: false });
    const [prof] = await db
      .select({ at: schema.profiles.consentUpdatedAt })
      .from(schema.profiles)
      .where(sql`${schema.profiles.id} = ${userId}`);
    expect(prof!.at).toBeInstanceOf(Date);
    const audit = await listAudit(admin, { entityType: 'profile', entityId: userId });
    expect(audit.rows[0]!.after).toMatchObject({ whatsapp: true, push: false });
  });
});
