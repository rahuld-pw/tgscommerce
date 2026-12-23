import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from '@gk/db';
import { agentPerformance, defaultRange, storePerformance } from '../src';
import { actor, db, handle, loc, setStock, sku } from './helpers';
import { placePaidOrder } from './order-helper';

const NORTH = loc('store-blr-north');
const range = defaultRange();

beforeAll(async () => {
  await setStock('shirt-24', { 'store-blr-north': 10 });
});
afterAll(() => handle.close());

describe('store and agent performance (D-171)', () => {
  it('measures packing time and agent drops, scoped to the manager’s store', async () => {
    // A shipment confirmed 3 hours ago, ready 1 hour ago, delivered by the agent just now.
    const o = await placePaidOrder('Karnataka', '560094', {
      skuId: sku('shirt-24'),
      quantity: 1,
      fulfilment: 'pickup',
      pickupLocationId: NORTH,
    });
    const [agent] = (await db.execute(
      sql`select id from profiles where email = 'agent.gk-blr-n@gurukulam.test'`,
    )) as unknown as { id: string }[];
    const [sh] = (await db.execute(sql`
      update shipments set mode = 'own_delivery', agent_id = ${agent!.id}, status = 'delivered',
             delivered_at = now()
       where order_id = ${o.orderId} returning id`)) as unknown as { id: string }[];
    await db.execute(sql`
      insert into shipment_events (shipment_id, from_status, to_status, actor_type, created_at) values
        (${sh!.id}, null, 'confirmed', 'system', now() - interval '3 hours'),
        (${sh!.id}, 'packing', 'ready_to_ship', 'system', now() - interval '1 hour'),
        (${sh!.id}, 'ready_to_ship', 'out_for_delivery', 'system', now() - interval '30 minutes')`);

    const admin = await actor('admin@gurukulam.test');
    const all = await storePerformance(admin, range);
    expect(all.columns.map((c) => c.key)).toContain('hoursToPack');
    expect(all.rows.length).toBeGreaterThanOrEqual(1);

    const manager = await actor('manager.gk-blr-n@gurukulam.test');
    const mine = await storePerformance(manager, range, { locationId: NORTH });
    expect(mine.rows).toHaveLength(1);
    expect(mine.rows[0]!.location).toContain('North');
    expect(Number(mine.rows[0]!.shipments)).toBeGreaterThanOrEqual(1);
    expect(mine.rows[0]!.hoursToPack).not.toBeNull();

    const agents = await agentPerformance(manager, range, { locationId: NORTH });
    const row = agents.rows.find((r) => Number(r.drops) >= 1)!;
    expect(Number(row.delivered)).toBeGreaterThanOrEqual(1);
    expect(Number(row.firstAttempt)).toBeGreaterThanOrEqual(1);
    expect(row.hoursToDeliver).not.toBeNull();

    // Store staff (not managers), and managers of other stores, are refused.
    const staff = await actor('staff.gk-blr-n@gurukulam.test');
    await expect(storePerformance(staff, range, { locationId: NORTH })).rejects.toMatchObject({
      code: 'forbidden',
    });
    const south = await actor('manager.gk-blr-s@gurukulam.test');
    await expect(agentPerformance(south, range, { locationId: NORTH })).rejects.toMatchObject({
      code: 'forbidden',
    });
    await expect(storePerformance(manager, range)).rejects.toMatchObject({ code: 'forbidden' });
  });
});
