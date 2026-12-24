import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from '@gk/db';
import {
  answerHelpRequest,
  helpDetail,
  helpQueue,
  myHelpRequests,
  openHelpCount,
  openHelpRequest,
  replyToHelpRequest,
  resolveMyHelpRequest,
} from '../src';
import { actor, db, handle, loc, setStock, sku } from './helpers';
import { placePaidOrder } from './order-helper';

const NORTH = loc('store-blr-north');

beforeAll(async () => {
  await setStock('pencils-hb', { 'store-blr-north': 30 });
});
afterAll(() => handle.close());

async function order() {
  const o = await placePaidOrder('Karnataka', '560094', {
    skuId: sku('pencils-hb'),
    quantity: 2,
    fulfilment: 'pickup',
    pickupLocationId: NORTH,
  });
  const [r] = (await db.execute(
    sql`select order_no from orders where id = ${o.orderId}`,
  )) as unknown as { order_no: string }[];
  return { ...o, orderNo: r!.order_no };
}

describe('help requests on orders (D-174)', () => {
  it('a customer asks, the store answers and the customer marks it solved', async () => {
    const o = await order();
    const { id, requestNo } = await openHelpRequest(db, o.userId, {
      orderNo: o.orderNo,
      topic: 'missing_item',
      message: 'One pencil box was missing from the bag.',
    });
    expect(requestNo).toMatch(/^HR-[A-Z2-9]{6}$/);

    const staff = await actor('staff.gk-blr-n@gurukulam.test');
    expect(await openHelpCount(staff, NORTH)).toBeGreaterThanOrEqual(1);
    const queue = await helpQueue(staff, { locationId: NORTH });
    expect(queue.find((q) => q.id === id)).toMatchObject({ status: 'open', topic: 'missing_item' });
    const detail = await helpDetail(staff, id);
    expect(detail.items[0]!.quantity).toBe(2);
    expect(detail.messages[0]).toMatchObject({ fromStaff: false, author: 'Customer' });

    await answerHelpRequest(staff, id, { message: 'Sorry! Please collect it at the desk today.' });
    const [n] = (await db.execute(sql`
      select count(*)::int as n from notifications
       where user_id = ${o.userId} and template_key = 'help.reply'`)) as unknown as { n: number }[];
    expect(n!.n).toBeGreaterThanOrEqual(1);
    let mine = await myHelpRequests(db, o.userId, o.orderNo);
    expect(mine[0]!.status).toBe('answered');
    expect(mine[0]!.messages[1]).toMatchObject({
      fromStaff: true,
      author: expect.stringContaining('North'),
    });

    await replyToHelpRequest(db, o.userId, id, 'Thanks, I will come at 5.');
    expect((await myHelpRequests(db, o.userId, o.orderNo))[0]!.status).toBe('open');
    await resolveMyHelpRequest(db, o.userId, id);
    mine = await myHelpRequests(db, o.userId, o.orderNo);
    expect(mine[0]!.status).toBe('resolved');
    expect(mine[0]!.messages).toHaveLength(3);
  });

  it('only the owner, the store and admins reach a request; open requests per order are capped', async () => {
    const o = await order();
    const other = await order();
    await expect(
      openHelpRequest(db, other.userId, { orderNo: o.orderNo, topic: 'late', message: 'Hello' }),
    ).rejects.toMatchObject({ code: 'not_found' });
    await expect(
      openHelpRequest(db, o.userId, { orderNo: o.orderNo, topic: 'nonsense', message: 'Hi' }),
    ).rejects.toMatchObject({ code: 'invalid' });
    const ids: string[] = [];
    for (let i = 0; i < 3; i += 1)
      ids.push(
        (
          await openHelpRequest(db, o.userId, {
            orderNo: o.orderNo,
            topic: 'other',
            message: `q${i}`,
          })
        ).id,
      );
    await expect(
      openHelpRequest(db, o.userId, { orderNo: o.orderNo, topic: 'other', message: 'again' }),
    ).rejects.toMatchObject({ code: 'too_many_open' });
    await expect(replyToHelpRequest(db, other.userId, ids[0]!, 'me too')).rejects.toMatchObject({
      code: 'not_found',
    });

    const south = await actor('staff.gk-blr-s@gurukulam.test');
    await expect(helpDetail(south, ids[0]!)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(helpQueue(south)).rejects.toMatchObject({ code: 'forbidden' });
    const admin = await actor('admin@gurukulam.test');
    const all = await helpQueue(admin, { status: 'open' });
    expect(all.some((q) => q.id === ids[0])).toBe(true);
    await answerHelpRequest(admin, ids[0]!, { resolve: true });
    expect((await helpDetail(admin, ids[0]!)).status).toBe('resolved');
  });
});
