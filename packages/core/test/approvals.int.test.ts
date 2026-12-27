import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema, sql } from '@gk/db';
import { fromIst } from '@gk/pricing';
import {
  APPROVAL_DEFAULTS,
  cancelApproval,
  decideApproval,
  listApprovals,
  offerNeedsApproval,
  overLimit,
  requestApproval,
  requestWriteOff,
  saveCampaign,
} from '../src';
import type { AdminContext } from '../src';
import { actor, db, handle, loc, setStock, sku } from './helpers';
import { payments, PEPPER, placePaidOrder } from './order-helper';

let admin: AdminContext;
let second: AdminContext;
let manager: AdminContext;
const NORTH = () => loc('store-blr-north');

beforeAll(async () => {
  admin = await actor('admin@gurukulam.test');
  manager = await actor('manager.gk-blr-n@gurukulam.test');
  const id = randomUUID();
  await db.insert(schema.profiles).values({
    id,
    phone: `+9192${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`,
    email: `second-${id.slice(0, 8)}@gurukulam.test`,
    fullName: 'Second Admin',
  });
  await db.insert(schema.userRoles).values({ userId: id, role: 'central_admin' });
  second = await actor(`second-${id.slice(0, 8)}@gurukulam.test`);
  await setStock('notebook-unruled-96', { 'store-blr-north': 5_000 });
});
afterAll(() => handle.close());

const offer = (value: number) => ({
  name: `Approval test ${randomUUID().slice(0, 6)}`,
  priority: 0,
  stackableWithCoupons: true,
  combinable: false,
  active: false,
  tiers: [
    { startsAt: fromIst('2031-01-01'), endsAt: null, discountType: 'percent' as const, value },
  ],
  scopes: [{ scope: 'all' as const }],
});

describe('second-admin approvals (D-193)', () => {
  it('knows which changes are big', () => {
    expect(overLimit(500_001, 500_000)).toBe(true);
    expect(overLimit(500_000, 500_000)).toBe(false);
    expect(overLimit(10 ** 9, 0)).toBe(false);
    const l = APPROVAL_DEFAULTS;
    expect(offerNeedsApproval([{ discountType: 'percent', value: 2_500 }], l)).toBe(false);
    expect(offerNeedsApproval([{ discountType: 'percent', value: 4_000 }], l)).toBe(true);
    expect(offerNeedsApproval([{ discountType: 'flat', value: 60_000 }], l)).toBe(true);
  });

  it('holds a deep offer until another admin approves it', async () => {
    const raw = offer(5_000);
    const r = await saveCampaign(admin, raw);
    expect(r.id).toBeNull();
    expect(r.approvalId).toBeTruthy();
    const [none] = (await db.execute(
      sql`select count(*)::int as n from offer_campaigns where name = ${raw.name}`,
    )) as unknown as { n: number }[];
    expect(none!.n).toBe(0);
    expect((await listApprovals(second)).some((a) => a.id === r.approvalId)).toBe(true);
    await expect(decideApproval(admin, r.approvalId!, { approve: true })).rejects.toThrow(
      /different admin/,
    );
    const d = await decideApproval(second, r.approvalId!, { approve: true });
    expect(d.status).toBe('approved');
    expect(d.resultId).toBeTruthy();
    const [made] = (await db.execute(
      sql`select count(*)::int as n from offer_campaigns where id = ${d.resultId}`,
    )) as unknown as { n: number }[];
    expect(made!.n).toBe(1);
    // A second request can be withdrawn by whoever asked, not by others.
    const again = await saveCampaign(admin, { ...raw, name: `${raw.name} b` });
    await expect(cancelApproval(second, again.approvalId!)).rejects.toThrow();
    await cancelApproval(admin, again.approvalId!);
  });

  it('sends a big write-off to the admins instead of applying it', async () => {
    const [lvl0] = (await db.execute(sql`
      select on_hand from inventory_levels where sku_id = ${sku('notebook-unruled-96')} and location_id = ${NORTH()}`)) as unknown as {
      on_hand: number;
    }[];
    const w = await requestWriteOff(manager, {
      locationId: NORTH(),
      skuId: sku('notebook-unruled-96'),
      quantity: 2_000,
      reason: 'damaged',
      note: 'flooded store room',
    });
    expect(w.status).toBe('pending');
    expect(w.approvalId).toBeTruthy();
    const level = async () =>
      Number(
        (
          (await db.execute(sql`
            select on_hand from inventory_levels where sku_id = ${sku('notebook-unruled-96')} and location_id = ${NORTH()}`)) as unknown as {
            on_hand: number;
          }[]
        )[0]!.on_hand,
      );
    expect(await level()).toBe(Number(lvl0!.on_hand));
    const d = await decideApproval(admin, w.approvalId!, { approve: true });
    expect(d.status).toBe('approved');
    expect(await level()).toBe(Number(lvl0!.on_hand) - 2_000);
  });

  it('releases a held refund on approval and drops it on rejection', async () => {
    await setStock('pencils-hb', { 'store-blr-north': 50 });
    const line = {
      skuId: sku('pencils-hb'),
      quantity: 1,
      fulfilment: 'pickup' as const,
      pickupLocationId: NORTH(),
    };
    const held = async () => {
      const { orderId } = await placePaidOrder('Karnataka', '560094', line);
      const [p] = (await db.execute(
        sql`select id from payments where order_id = ${orderId} limit 1`,
      )) as unknown as { id: string }[];
      const id = randomUUID();
      await db.insert(schema.refunds).values({
        id,
        paymentId: p!.id,
        orderId,
        amountPaise: 100,
        reason: 'test',
        method: 'provider',
        status: 'pending',
        heldForApproval: true,
        idempotencyKey: `rf-${id}`.slice(0, 40),
      });
      const approvalId = await requestApproval(db, {
        kind: 'refund',
        entityId: id,
        summary: 'Refund test',
        amountPaise: 100,
        requestedBy: admin.actor.userId,
      });
      return { id, approvalId };
    };
    const deps = () => ({ db, payments, pepper: PEPPER });
    const a = await held();
    await decideApproval(second, a.approvalId, { approve: true }, { fulfilment: deps });
    const [ra] = (await db.execute(
      sql`select status::text, held_for_approval from refunds where id = ${a.id}`,
    )) as unknown as { status: string; held_for_approval: boolean }[];
    expect(ra).toMatchObject({ held_for_approval: false });
    expect(['processed', 'processing']).toContain(ra!.status);

    const b = await held();
    await decideApproval(second, b.approvalId, { approve: false, note: 'not justified' });
    const [rb] = (await db.execute(
      sql`select status::text, last_error from refunds where id = ${b.id}`,
    )) as unknown as { status: string; last_error: string }[];
    expect(rb).toMatchObject({ status: 'failed' });
    expect(rb!.last_error).toMatch(/Not approved/);
  });
});
