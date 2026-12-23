import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from '@gk/db';
import {
  callNextToken,
  issueQueueToken,
  myQueueToken,
  queueBoard,
  serveTokenForShipment,
  takeQueueToken,
  updateQueueToken,
} from '../src';
import { actor, db, handle, loc, setStock, sku } from './helpers';
import { placePaidOrder } from './order-helper';

// A day no other test uses, so the store's numbering starts at 1.
const DAY = new Date('2027-04-14T10:00:00+05:30');
const NORTH = loc('store-blr-north');

async function readyPickup() {
  const o = await placePaidOrder('Karnataka', '560094', {
    skuId: sku('pens-blue'),
    quantity: 1,
    fulfilment: 'pickup',
    pickupLocationId: NORTH,
  });
  // The test skips packing: only the pickup's status matters here.
  const [s] = (await db.execute(sql`
    update shipments set status = 'ready_for_pickup' where order_id = ${o.orderId}
    returning id, shipment_no`)) as unknown as { id: string; shipment_no: string }[];
  return { ...o, shipmentId: s!.id, shipmentNo: s!.shipment_no };
}

beforeAll(async () => {
  await setStock('pens-blue', { 'store-blr-north': 20 });
  await db.execute(sql`delete from queue_tokens where business_date = '2027-04-14'`);
});
afterAll(() => handle.close());

describe('pickup desk queue tokens (D-164)', () => {
  it('numbers tokens per day, calls them in order and serves on handover', async () => {
    const staff = await actor('staff.gk-blr-n@gurukulam.test');
    const a = await readyPickup();
    const b = await readyPickup();

    const ta = await takeQueueToken(db, { userId: a.userId, shipmentId: a.shipmentId, now: DAY });
    expect(ta).toMatchObject({ tokenNo: 1, status: 'waiting', ahead: 0 });
    // Taking it again returns the same token.
    expect(
      (await takeQueueToken(db, { userId: a.userId, shipmentId: a.shipmentId, now: DAY })).id,
    ).toBe(ta.id);
    const walkIn = await issueQueueToken(staff, { locationId: NORTH, name: 'Walk-in', now: DAY });
    expect(walkIn.tokenNo).toBe(2);
    // The desk links a token to an order number.
    const tb = await issueQueueToken(staff, { locationId: NORTH, ref: b.shipmentNo, now: DAY });
    expect(tb).toMatchObject({ tokenNo: 3, shipmentNo: b.shipmentNo, source: 'desk' });
    expect(
      await myQueueToken(db, { userId: b.userId, shipmentId: b.shipmentId, now: DAY }),
    ).toMatchObject({ tokenNo: 3, ahead: 2 });

    const first = await callNextToken(staff, { locationId: NORTH, counter: 'Desk 1', now: DAY });
    expect(first).toMatchObject({ tokenNo: 1, status: 'called', counter: 'Desk 1' });
    expect(
      await myQueueToken(db, { userId: b.userId, shipmentId: b.shipmentId, now: DAY }),
    ).toMatchObject({ ahead: 1, nowServing: 1 });
    await updateQueueToken(staff, { tokenId: walkIn.id, action: 'skipped', now: DAY });
    await expect(
      updateQueueToken(staff, { tokenId: walkIn.id, action: 'served', now: DAY }),
    ).rejects.toThrow(/skipped/);

    // Handing over pickup A serves its token.
    await serveTokenForShipment(db, a.shipmentId, DAY);
    const board = await queueBoard(staff, NORTH, { now: DAY });
    expect(board.serving).toHaveLength(0);
    expect(board.waiting.map((t) => t.tokenNo)).toEqual([3]);
    expect(board.servedCount).toBe(1);
    expect(board.done.map((t) => t.status).sort()).toEqual(['served', 'skipped']);
    expect(await callNextToken(staff, { locationId: NORTH, now: DAY })).toMatchObject({
      tokenNo: 3,
    });
    expect(await callNextToken(staff, { locationId: NORTH, now: DAY })).toBeNull();
  });

  it('only for ready pickups of your own, and only staff of the store', async () => {
    const a = await readyPickup();
    const other = await readyPickup();
    await expect(
      takeQueueToken(db, { userId: other.userId, shipmentId: a.shipmentId, now: DAY }),
    ).rejects.toThrow();
    await db.execute(sql`update shipments set status = 'packing' where id = ${a.shipmentId}`);
    await expect(
      takeQueueToken(db, { userId: a.userId, shipmentId: a.shipmentId, now: DAY }),
    ).rejects.toThrow(/not ready/);
    const south = await actor('staff.gk-blr-s@gurukulam.test');
    await expect(queueBoard(south, NORTH, { now: DAY })).rejects.toThrow();
    await expect(issueQueueToken(south, { locationId: NORTH, now: DAY })).rejects.toThrow();
  });
});
