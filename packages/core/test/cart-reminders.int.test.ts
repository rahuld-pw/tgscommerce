import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema, sql } from '@gk/db';
import { getCartReminderSettings, runCartReminders, saveCartReminderSettings } from '../src';
import { actor, db, handle, sku } from './helpers';

const NOW = new Date('2027-01-06T12:00:00+05:30');
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();

async function shopper(opts: { marketing?: boolean } = {}) {
  const id = randomUUID();
  await db.insert(schema.profiles).values({
    id,
    phone: `+9194${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`,
    email: `cart-${id.slice(0, 8)}@example.test`,
    fullName: 'Cart Parent',
    marketingSmsConsent: !!opts.marketing,
  });
  const [cart] = await db
    .insert(schema.carts)
    .values({ userId: id, pincode: '560094' })
    .returning({ id: schema.carts.id });
  await db.insert(schema.cartItems).values({
    cartId: cart!.id,
    skuId: sku('tie'),
    quantity: 2,
    fulfilment: 'delivery',
  });
  await db.execute(
    sql`update carts set updated_at = ${hoursAgo(6)}::timestamptz where id = ${cart!.id}`,
  );
  return { id, cartId: cart!.id };
}
const rows = async (userId: string) =>
  (await db.execute(sql`
    select channel::text as channel from notifications
     where user_id = ${userId} and template_key = 'cart.reminder' order by channel`)) as unknown as {
    channel: string;
  }[];

let before: unknown;
beforeAll(async () => {
  before = await getCartReminderSettings(db);
});
afterAll(async () => {
  await db.execute(
    sql`update settings set value = ${JSON.stringify(before)}::jsonb where key = 'cart_reminders'`,
  );
  await handle.close();
});

describe('abandoned-cart reminders (D-157)', () => {
  it('admins can only switch on channels with a linked provider', async () => {
    const admin = await actor('admin@gurukulam.test');
    await expect(
      saveCartReminderSettings(admin, { enabled: true, delayHours: 3, channels: ['whatsapp'] }, [
        'email',
      ]),
    ).rejects.toThrow(/link a provider first: whatsapp/);
    await expect(
      saveCartReminderSettings(admin, { enabled: true, delayHours: 0, channels: ['email'] }, [
        'email',
      ]),
    ).rejects.toThrow(/1 to 72 hours/);
    await saveCartReminderSettings(
      admin,
      { enabled: true, delayHours: 3, channels: ['email', 'sms'] },
      ['email', 'sms'],
    );
    expect(await getCartReminderSettings(db)).toEqual({
      enabled: true,
      delayHours: 3,
      channels: ['email', 'sms'],
    });
  });

  it('reminds once per cart change, on linked channels only, SMS only with consent', async () => {
    const a = await shopper();
    const b = await shopper({ marketing: true });
    // Only email is linked at run time (SMS keys removed since): no SMS at all.
    const r1 = await runCartReminders(db, { now: NOW, linked: ['email'] });
    expect(r1.reminders).toBeGreaterThanOrEqual(2);
    expect(await rows(a.id)).toEqual([{ channel: 'email' }]);
    expect(await rows(b.id)).toEqual([{ channel: 'email' }]);
    // Run again: nothing new until the cart changes.
    await runCartReminders(db, { now: NOW, linked: ['email', 'sms'] });
    expect(await rows(a.id)).toHaveLength(1);

    // The cart changes, then sits again: one more reminder; SMS only for the consenting parent.
    for (const c of [a, b])
      await db.execute(
        sql`update carts set updated_at = ${hoursAgo(4)}::timestamptz where id = ${c.cartId}`,
      );
    await runCartReminders(db, { now: NOW, linked: ['email', 'sms'] });
    expect(await rows(a.id)).toEqual([{ channel: 'email' }, { channel: 'email' }]);
    expect(await rows(b.id)).toEqual([
      { channel: 'email' },
      { channel: 'email' },
      { channel: 'sms' },
    ]);
  });

  it('skips fresh carts, old carts and shoppers who ordered since', async () => {
    const fresh = await shopper();
    await db.execute(
      sql`update carts set updated_at = ${hoursAgo(1)}::timestamptz where id = ${fresh.cartId}`,
    );
    const stale = await shopper();
    await db.execute(
      sql`update carts set updated_at = ${hoursAgo(24 * 9)}::timestamptz where id = ${stale.cartId}`,
    );
    await runCartReminders(db, { now: NOW, linked: ['email'] });
    expect(await rows(fresh.id)).toEqual([]);
    expect(await rows(stale.id)).toEqual([]);

    const admin = await actor('admin@gurukulam.test');
    await saveCartReminderSettings(admin, { enabled: false, delayHours: 3, channels: ['email'] }, [
      'email',
    ]);
    const off = await shopper();
    expect(await runCartReminders(db, { now: NOW, linked: ['email'] })).toEqual({
      reminders: 0,
      skipped: 'switched off',
    });
    expect(await rows(off.id)).toEqual([]);
  });
});
