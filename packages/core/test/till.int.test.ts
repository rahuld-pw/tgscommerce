import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema, sql } from '@gk/db';
import {
  closeTill,
  reviewTillClose,
  tillDay,
  tillOverview,
  tillStatus,
  unreviewedTillShortfalls,
} from '../src';
import { actor, db, handle, loc } from './helpers';

const NORTH = loc('store-blr-north');
// A day no other test touches; `now` is that evening in IST.
const DAY = '2027-02-10';
const NOW = new Date('2027-02-10T20:00:00+05:30');
let sessionId: string;

async function deskPayment(
  method: 'cash' | 'upi',
  paise: number,
  at = '2027-02-10T11:00:00+05:30',
) {
  await db.insert(schema.payments).values({
    checkoutSessionId: sessionId,
    provider: 'store',
    providerOrderId: `S-${randomUUID().slice(0, 8)}`,
    providerPaymentId: method === 'upi' ? `store-upi-${randomUUID().slice(0, 10)}` : null,
    status: 'captured',
    amountPaise: paise,
    method,
    capturedAt: new Date(at),
    raw: { locationId: NORTH },
  });
}

beforeAll(async () => {
  const userId = randomUUID();
  await db.insert(schema.profiles).values({
    id: userId,
    phone: `+9194${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`,
    fullName: 'Till Parent',
  });
  const [cart] = await db
    .insert(schema.carts)
    .values({ userId })
    .returning({ id: schema.carts.id });
  const [s] = await db
    .insert(schema.checkoutSessions)
    .values({
      cartId: cart!.id,
      userId,
      pricingSnapshot: {},
      allocationPlan: {},
      totalPaise: 100000,
      expiresAt: new Date(),
      idempotencyKey: randomUUID(),
    })
    .returning({ id: schema.checkoutSessions.id });
  sessionId = s!.id;
  await deskPayment('cash', 50000);
  await deskPayment('cash', 12500);
  await deskPayment('upi', 30000);
  // The day before and another store's takings do not count.
  await deskPayment('cash', 99900, '2027-02-09T22:00:00+05:30');
});
afterAll(() => handle.close());

describe('till close (D-162)', () => {
  it('works out the status from the differences', () => {
    expect(tillStatus(0, 0)).toBe('balanced');
    expect(tillStatus(100, 0)).toBe('over');
    expect(tillStatus(100, -1)).toBe('short');
  });

  it('staff close the day; a shortfall needs a note, a recount needs the manager', async () => {
    const staff = await actor('staff.gk-blr-n@gurukulam.test');
    const manager = await actor('manager.gk-blr-n@gurukulam.test');
    const admin = await actor('admin@gurukulam.test');

    const day = await tillDay(staff, NORTH, { date: DAY, now: NOW });
    expect(day.expected).toMatchObject({ cashPaise: 62500, upiPaise: 30000, codPaise: 0 });
    expect(day.close).toBeNull();
    expect(day.canRedo).toBe(false);

    // ₹100 short in cash and no note: refused.
    await expect(
      closeTill(staff, {
        locationId: NORTH,
        date: DAY,
        countedCashPaise: 52500,
        countedUpiPaise: 30000,
        now: NOW,
      }),
    ).rejects.toThrow(/note/);
    const short = await closeTill(staff, {
      locationId: NORTH,
      date: DAY,
      countedCashPaise: 52500,
      countedUpiPaise: 30000,
      note: 'Gave change twice',
      now: NOW,
    });
    expect(short).toMatchObject({ status: 'short', cashDiffPaise: -10000, upiDiffPaise: 0 });

    // Staff cannot close the same day again; the manager can recount.
    await expect(
      closeTill(staff, {
        locationId: NORTH,
        date: DAY,
        countedCashPaise: 62500,
        countedUpiPaise: 30000,
        now: NOW,
      }),
    ).rejects.toThrow(/already closed/);

    // Admins see the shortfall until it is checked.
    const before = await unreviewedTillShortfalls(admin, NOW);
    expect(before).toBeGreaterThan(0);
    const rows = await tillOverview(admin, { now: NOW, onlyProblems: true });
    const row = rows.find((r) => r.locationId === NORTH && r.date === DAY);
    expect(row?.close?.status).toBe('short');
    await reviewTillClose(admin, short.id, { note: 'Spoke to the store', now: NOW });
    expect(await unreviewedTillShortfalls(admin, NOW)).toBe(before - 1);

    const fixed = await closeTill(manager, {
      locationId: NORTH,
      date: DAY,
      countedCashPaise: 62500,
      countedUpiPaise: 30000,
      now: NOW,
    });
    expect(fixed).toMatchObject({ id: short.id, status: 'balanced', reviewedAt: null });
    const audit = (await db.execute(sql`
      select action from audit_logs where entity_id = ${NORTH} and action like 'till.%'
       order by created_at`)) as unknown as { action: string }[];
    expect(audit.map((a) => a.action)).toEqual(['till.close', 'till.review', 'till.recount']);
  });

  it('refuses future days, old days and other stores', async () => {
    const staff = await actor('staff.gk-blr-n@gurukulam.test');
    const close = (locationId: string, date: string) =>
      closeTill(staff, { locationId, date, countedCashPaise: 0, countedUpiPaise: 0, now: NOW });
    await expect(close(NORTH, '2027-02-11')).rejects.toThrow(/not happened/);
    await expect(close(NORTH, '2027-01-01')).rejects.toThrow(/last 7 days/);
    await expect(close(loc('store-blr-south'), DAY)).rejects.toThrow(/do not work/);
    await expect(tillOverview(staff)).rejects.toThrow();
  });
});
