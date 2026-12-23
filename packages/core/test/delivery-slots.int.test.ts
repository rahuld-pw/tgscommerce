import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from '@gk/db';
import {
  agentDrops,
  bookDeliverySlot,
  deliverySlots,
  deliveryWindowStarts,
  getDeliveryWindows,
  parseWindows,
  setDeliveryWindows,
} from '../src';
import { actor, db, handle, loc, setStock, sku } from './helpers';
import { placePaidOrder } from './order-helper';

const NORTH = loc('store-blr-north');
// A Monday morning; windows open from the next day.
const NOW = new Date('2027-05-10T09:00:00+05:30');

async function deliveryShipment() {
  const o = await placePaidOrder('Karnataka', '560094', {
    skuId: sku('pens-blue'),
    quantity: 1,
    fulfilment: 'delivery',
  });
  const [s] = (await db.execute(sql`
    select id, mode::text as mode from shipments where order_id = ${o.orderId}`)) as unknown as {
    id: string;
    mode: string;
  }[];
  expect(s!.mode).toBe('own_delivery');
  return { ...o, shipmentId: s!.id };
}

beforeAll(async () => {
  await setStock('pens-blue', { 'store-blr-north': 30 });
});
afterAll(async () => {
  const manager = await actor('manager.gk-blr-n@gurukulam.test');
  await setDeliveryWindows(manager, NORTH, { windows: [], days: [], capacity: null });
  await handle.close();
});

describe('delivery windows (D-165)', () => {
  it('parses and lists windows, skipping those closing soon', () => {
    expect(parseWindows('9:00-12:00, 14:00 - 17:00')).toEqual([
      { start: '09:00', end: '12:00' },
      { start: '14:00', end: '17:00' },
    ]);
    expect(() => parseWindows('09:00-12:00, 11:00-13:00')).toThrow(/overlap/);
    expect(() => parseWindows('nine to five')).toThrow(/09:00-12:00/);
    const w = {
      mon: [['09:00', '12:00'] as [string, string], ['14:00', '17:00'] as [string, string]],
    };
    // 10:30 on Monday: the 09:00 window has started, the 14:00 one is more than 3 hours away.
    const starts = deliveryWindowStarts(
      w,
      '2027-05-10',
      '2027-05-17',
      new Date('2027-05-10T10:30:00+05:30'),
    );
    expect(starts.map((s) => `${s.date} ${s.time}`)).toEqual([
      '2027-05-10 14:00–17:00',
      '2027-05-17 09:00–12:00',
      '2027-05-17 14:00–17:00',
    ]);
  });

  it('parents book a window within capacity; agents see drops by window', async () => {
    const manager = await actor('manager.gk-blr-n@gurukulam.test');
    const staff = await actor('staff.gk-blr-n@gurukulam.test');
    await expect(
      setDeliveryWindows(staff, NORTH, {
        windows: parseWindows('09:00-12:00'),
        days: ['tue'],
        capacity: 1,
      }),
    ).rejects.toThrow();
    await setDeliveryWindows(manager, NORTH, {
      windows: parseWindows('09:00-12:00, 16:00-19:00'),
      days: ['tue', 'wed'],
      capacity: 1,
    });
    expect(await getDeliveryWindows(staff, NORTH)).toMatchObject({
      days: ['tue', 'wed'],
      capacity: 1,
      windows: [
        { start: '09:00', end: '12:00' },
        { start: '16:00', end: '19:00' },
      ],
    });

    const a = await deliveryShipment();
    const b = await deliveryShipment();
    const plan = await deliverySlots(db, a.userId, a.shipmentId, NOW);
    expect(plan.enabled).toBe(true);
    // Tue and Wed, two windows each.
    expect(plan.slots.map((s) => `${s.date} ${s.time}`)).toEqual([
      '2027-05-11 09:00–12:00',
      '2027-05-11 16:00–19:00',
      '2027-05-12 09:00–12:00',
      '2027-05-12 16:00–19:00',
    ]);
    const first = plan.slots[0]!;
    const booked = await bookDeliverySlot(db, a.userId, a.shipmentId, first.startsAt, NOW);
    expect(booked.endsAt).toBe(first.endsAt);
    // Full for the next parent; another window works.
    const planB = await deliverySlots(db, b.userId, b.shipmentId, NOW);
    expect(planB.slots[0]!.remaining).toBe(0);
    await expect(bookDeliverySlot(db, b.userId, b.shipmentId, first.startsAt, NOW)).rejects.toThrow(
      /filled up/,
    );
    await bookDeliverySlot(db, b.userId, b.shipmentId, planB.slots[1]!.startsAt, NOW);
    // Moving keeps one booking per shipment.
    await bookDeliverySlot(db, a.userId, a.shipmentId, plan.slots[2]!.startsAt, NOW);
    expect((await deliverySlots(db, b.userId, b.shipmentId, NOW)).slots[0]!.remaining).toBe(1);
    // Someone else's shipment is not found.
    await expect(deliverySlots(db, b.userId, a.shipmentId, NOW)).rejects.toThrow();

    // The agent's list puts drops in window order: b (Tue 16:00) before a (Wed 09:00).
    const agent = await actor('agent.gk-blr-n@gurukulam.test');
    await db.execute(sql`
      update shipments set agent_id = ${agent.actor.userId}, status = 'packing'
       where id in (${a.shipmentId}, ${b.shipmentId})`);
    const drops = (await agentDrops(db, agent.actor)).filter((d) =>
      [a.shipmentId, b.shipmentId].includes(d.id),
    );
    expect(drops.map((d) => d.id)).toEqual([b.shipmentId, a.shipmentId]);
    expect(drops[0]!.deliverySlotStart).toBe(planB.slots[1]!.startsAt);
  });
});
