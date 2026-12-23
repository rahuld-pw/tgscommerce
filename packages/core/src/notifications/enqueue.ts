import { type Executor, schema, sql } from '@gk/db';
import { defaultTemplateRows } from '@gk/i18n';
import { textArray, uuidArray } from '../sql';

export type NoticeChannel = 'sms' | 'whatsapp' | 'email' | 'push';

export interface Notice {
  userId: string | null;
  templateKey: string;
  /** Ids and amounts only. Never put a plain pickup code or OTP here (rule 10). */
  payload: Record<string, unknown>;
  /** SMS / WhatsApp number when it differs from the profile (e.g. the delivery address phone). */
  phone?: string | null;
  /** Only these channels (e.g. the ones an admin switched on for cart reminders, D-157). */
  channels?: readonly NoticeChannel[];
  /**
   * A nudge rather than a service message (cart reminders, D-157): SMS then needs the customer's
   * `marketing_sms_consent`, and SMS is not sent without an active template.
   */
  nudge?: boolean;
}

interface ProfileRow {
  id: string;
  phone: string | null;
  email: string | null;
  whatsapp_consent: boolean;
  marketing_sms_consent: boolean;
  email_updates: boolean;
  push_updates: boolean;
  is_blocked: boolean;
  has_push: boolean;
}

/**
 * Put notices into the outbox (`notifications`), one row per channel, inside the caller's
 * transaction so a message exists exactly when the business change committed (DECISIONS D-092).
 *
 * Channel rules:
 * - SMS: transactional notices always go by SMS when there is a number (the baseline channel;
 *   a row is queued even if no template exists yet, and the sender then marks it skipped).
 * - WhatsApp: only with `whatsapp_consent` and an active WhatsApp template.
 * - Email: only when the profile has an email, `email_updates` is on and a template is active.
 * - Push: only when `push_updates` is on, the user has a device token and a template is active.
 * - Marketing templates additionally need `marketing_sms_consent` on every channel, and are never
 *   sent to blocked accounts.
 */
export async function enqueueNotices(tx: Executor, notices: Notice[]): Promise<number> {
  if (!notices.length) return 0;
  const keys = [...new Set(notices.map((n) => n.templateKey))];
  // A message type added after go-live has no rows yet (the seed never runs in production):
  // add the built-in defaults for it, leaving every existing row as it is.
  const known = (await tx.execute(sql`
    select distinct key from ${schema.notificationTemplates}
     where key = any(${textArray(keys)})`)) as unknown as { key: string }[];
  const missing = keys.filter((k) => !known.some((r) => r.key === k));
  const defaults = defaultTemplateRows().filter((r) => missing.includes(r.key));
  if (defaults.length)
    await tx.insert(schema.notificationTemplates).values(defaults).onConflictDoNothing();
  const templates = (await tx.execute(sql`
    select key, channel::text as channel, bool_or(marketing) as marketing
      from ${schema.notificationTemplates}
     where active and key = any(${textArray(keys)})
     group by key, channel`)) as unknown as {
    key: string;
    channel: NoticeChannel;
    marketing: boolean;
  }[];
  const active = new Map<string, Set<NoticeChannel>>();
  const marketing = new Set<string>();
  for (const t of templates) {
    if (!active.has(t.key)) active.set(t.key, new Set());
    active.get(t.key)!.add(t.channel);
    if (t.marketing) marketing.add(t.key);
  }

  const userIds = [...new Set(notices.map((n) => n.userId).filter((u): u is string => !!u))];
  const profiles = userIds.length
    ? ((await tx.execute(sql`
        select p.id, p.phone, p.email::text as email, p.whatsapp_consent, p.marketing_sms_consent,
               p.email_updates, p.push_updates, p.is_blocked,
               exists (select 1 from ${schema.pushTokens} t where t.user_id = p.id) as has_push
          from ${schema.profiles} p where p.id = any(${uuidArray(userIds)})`)) as unknown as ProfileRow[])
    : [];
  const byId = new Map(profiles.map((p) => [p.id, p]));

  const rows: (typeof schema.notifications.$inferInsert)[] = [];
  for (const n of notices) {
    const p = n.userId ? byId.get(n.userId) : undefined;
    const all = active.get(n.templateKey) ?? new Set<NoticeChannel>();
    const channels = n.channels ? new Set([...all].filter((c) => n.channels!.includes(c))) : all;
    const promo = marketing.has(n.templateKey);
    if (promo && (!p || !p.marketing_sms_consent || p.is_blocked)) continue;
    if (n.nudge && (!p || p.is_blocked)) continue;
    const phone = n.phone || p?.phone || null;
    const base = { userId: n.userId, templateKey: n.templateKey, payload: n.payload };
    const smsAllowed = n.nudge
      ? channels.has('sms') && !!p?.marketing_sms_consent
      : !n.channels || n.channels.includes('sms');
    if (phone && smsAllowed && (channels.has('sms') || (!promo && !n.nudge)))
      rows.push({ ...base, channel: 'sms', toAddress: phone });
    if (phone && p?.whatsapp_consent && channels.has('whatsapp'))
      rows.push({ ...base, channel: 'whatsapp', toAddress: phone });
    if (p?.email && p.email_updates && channels.has('email'))
      rows.push({ ...base, channel: 'email', toAddress: p.email });
    if (p && p.push_updates && p.has_push && channels.has('push'))
      rows.push({ ...base, channel: 'push', toAddress: `user:${p.id}` });
  }
  if (rows.length) await tx.insert(schema.notifications).values(rows);
  return rows.length;
}
