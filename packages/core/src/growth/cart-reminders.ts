import { type Database, type Executor, schema, sql } from '@gk/db';
import { type AdminContext, adminTx } from '../admin/tx';
import { invalid } from '../errors';
import { enqueueNotices, type NoticeChannel } from '../notifications/enqueue';
import { readSetting } from '../settings';
import { uuidArray } from '../sql';

/**
 * Abandoned-cart reminders (D-157). A signed-in shopper whose cart has sat unchanged for the
 * chosen delay gets one gentle reminder on the channels an admin switched on, and only on those
 * backed by a linked provider account. A new reminder waits until the cart changes again. SMS
 * needs marketing consent; WhatsApp, email and push follow the usual preferences (D-092).
 */
export const REMINDER_CHANNELS = ['email', 'whatsapp', 'sms', 'push'] as const;

export interface CartReminderSettings {
  enabled: boolean;
  delayHours: number;
  channels: NoticeChannel[];
}

const KEY = 'cart_reminders';
const DEFAULTS: CartReminderSettings = { enabled: false, delayHours: 4, channels: ['email'] };

const isSettings = (v: unknown): v is CartReminderSettings => {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.enabled === 'boolean' &&
    Number.isInteger(o.delayHours) &&
    Array.isArray(o.channels) &&
    o.channels.every((c) => (REMINDER_CHANNELS as readonly unknown[]).includes(c))
  );
};

export async function getCartReminderSettings(db: Executor): Promise<CartReminderSettings> {
  return readSetting(db, KEY, DEFAULTS, isSettings);
}

/**
 * Save the switch, delay and channels. `linked` is what the deployment can actually send on:
 * a channel without a linked provider cannot be switched on.
 */
export async function saveCartReminderSettings(
  ctx: AdminContext,
  input: CartReminderSettings,
  linked: readonly NoticeChannel[],
): Promise<void> {
  if (!Number.isInteger(input.delayHours) || input.delayHours < 1 || input.delayHours > 72)
    throw invalid('send the reminder 1 to 72 hours after the cart was last changed');
  const channels = [...new Set(input.channels)].filter((c) =>
    (REMINDER_CHANNELS as readonly string[]).includes(c),
  );
  const unlinked = channels.filter((c) => !linked.includes(c));
  if (unlinked.length) throw invalid(`link a provider first: ${unlinked.join(', ')}`);
  if (input.enabled && !channels.length) throw invalid('choose at least one channel');
  const value: CartReminderSettings = {
    enabled: input.enabled,
    delayHours: input.delayHours,
    channels,
  };
  await adminTx(ctx, 'settings.write', async (tx, audit) => {
    const [old] = await tx
      .select({ value: schema.settings.value })
      .from(schema.settings)
      .where(sql`${schema.settings.key} = ${KEY}`);
    await tx.execute(sql`
      insert into ${schema.settings} (key, value, updated_at) values (${KEY}, ${JSON.stringify(value)}::jsonb, now())
      on conflict (key) do update set value = excluded.value, updated_at = now()`);
    await audit({
      action: 'settings.update',
      entityType: 'settings',
      entityId: null,
      before: { [KEY]: old?.value ?? null },
      after: { [KEY]: value },
    });
  });
}

const BATCH = 200;
/** Carts older than this are left alone: a reminder weeks later is noise. */
const MAX_AGE_DAYS = 7;

/**
 * Job `cart-reminders`: queue reminders for carts unchanged since `delayHours`, once per change.
 * Idempotent (the cart row is stamped in the same transaction as the notice).
 */
export async function runCartReminders(
  db: Database,
  opts: { now: Date; linked: readonly NoticeChannel[] },
): Promise<{ reminders: number; skipped?: string }> {
  const s = await getCartReminderSettings(db);
  if (!s.enabled) return { reminders: 0, skipped: 'switched off' };
  const channels = s.channels.filter((c) => opts.linked.includes(c));
  if (!channels.length) return { reminders: 0, skipped: 'no linked channel' };
  const cutoff = new Date(opts.now.getTime() - s.delayHours * 3_600_000).toISOString();
  const oldest = new Date(opts.now.getTime() - MAX_AGE_DAYS * 86_400_000).toISOString();
  return db.transaction(async (tx) => {
    const carts = (await tx.execute(sql`
      select c.id, c.user_id,
             (select count(*)::int from ${schema.cartItems} i where i.cart_id = c.id) as lines
        from ${schema.carts} c
       where c.status = 'active' and c.user_id is not null
         and c.updated_at <= ${cutoff}::timestamptz and c.updated_at > ${oldest}::timestamptz
         and (c.reminded_at is null or c.reminded_at < c.updated_at)
         and exists (select 1 from ${schema.cartItems} i where i.cart_id = c.id)
         -- They ordered since: the leftover lines are not a forgotten cart.
         and not exists (select 1 from ${schema.orders} o
                          where o.user_id = c.user_id and o.placed_at > c.updated_at)
       order by c.updated_at
       limit ${BATCH}
       for update of c skip locked`)) as unknown as {
      id: string;
      user_id: string;
      lines: number;
    }[];
    if (!carts.length) return { reminders: 0 };
    await enqueueNotices(
      tx,
      carts.map((c) => ({
        userId: c.user_id,
        templateKey: 'cart.reminder',
        payload: { path: '/cart', cartId: c.id, items: c.lines },
        channels,
        nudge: true,
      })),
    );
    // Stamp after updated_at so "changed since the reminder" stays correct.
    await tx.execute(sql`
      update ${schema.carts} set reminded_at = greatest(now(), updated_at + interval '1 millisecond')
       where id = any(${uuidArray(carts.map((c) => c.id))})`);
    return { reminders: carts.length };
  });
}
export { linkedChannels } from '@gk/notifications';
