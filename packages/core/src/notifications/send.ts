import { type Database, schema, sql } from '@gk/db';
import { rupees } from '@gk/documents';
import { defaultTemplateRows, NOTIFICATION_BRAND } from '@gk/i18n';
import { logger } from '@gk/logger';
import {
  type Channel,
  type Notifier,
  type OutMessage,
  redact,
  render,
  renderEmailHtml,
  templateVars,
} from '@gk/notifications';
import { paymentLinkPath, paymentLinkTokenForNotice } from '../fulfilment/payment-links';
import { decryptCode } from '../checkout/codes';
import { codeQrToken } from '../fulfilment/code-qr';
import { emailLayout } from './email-layout';
import { textArray, uuidArray } from '../sql';

/** Delay before retry n (1-based): 1 min, 5 min, 30 min, 2 h, 6 h (DECISIONS D-093). */
export const RETRY_DELAYS_MIN = [1, 5, 30, 120, 360];
export const MAX_ATTEMPTS = RETRY_DELAYS_MIN.length + 1;
/** A claim older than this is treated as abandoned (the sender crashed mid-send). */
const STALE_CLAIM_MIN = 5;

export interface SendOptions {
  notifier: Notifier;
  /** CODE_PEPPER: decrypts pickup codes and delivery OTPs at send time only. */
  pepper: string;
  /** Public web origin for links in messages. */
  appUrl: string;
  now?: Date;
  limit?: number;
}

export interface SendSummary {
  claimed: number;
  sent: number;
  retrying: number;
  failed: number;
  skipped: number;
}

let templatesEnsured: Promise<void> | null = null;

/**
 * Add any built-in template this database lacks (once per process). The seed never runs in
 * production, so a message type added after go-live would otherwise be skipped there. Existing
 * rows, edited or switched off by an admin, are never touched.
 */
export function ensureDefaultTemplates(db: Database): Promise<void> {
  templatesEnsured ??= db
    .insert(schema.notificationTemplates)
    .values(defaultTemplateRows())
    .onConflictDoNothing()
    .then(() => undefined)
    .catch((e: unknown) => {
      templatesEnsured = null;
      throw e;
    });
  return templatesEnsured;
}

interface OutboxRow {
  id: string;
  user_id: string | null;
  channel: Channel;
  template_key: string;
  payload: Record<string, unknown>;
  to_address: string;
  attempts: number;
}

interface Template {
  key: string;
  channel: Channel;
  locale: string;
  subject: string | null;
  body: string;
  provider_template_id: string | null;
}

const CODE_KIND: Record<string, 'pickup_code' | 'delivery_otp'> = {
  'pickup.code': 'pickup_code',
  'delivery.otp': 'delivery_otp',
};

type Outcome =
  | { status: 'sent'; providerMessageId: string }
  | { status: 'skipped'; reason: string }
  | { status: 'error'; permanent: boolean; error: string };

/**
 * Job `notifications-send`: deliver due outbox rows (SPEC §9.3). Rows are claimed with
 * `FOR UPDATE SKIP LOCKED`, so several workers (or the worker plus the cron route) never send
 * the same row twice at once. Each row's variables, and any one-time code, are loaded at send
 * time; codes are decrypted only into the outgoing message and never logged or stored.
 */
export async function sendOutbox(db: Database, opts: SendOptions): Promise<SendSummary> {
  const now = opts.now ?? new Date();
  const nowIso = now.toISOString();
  const rows = (await db.execute(sql`
    update ${schema.notifications} n
       set claimed_at = ${nowIso}::timestamptz, attempts = n.attempts + 1, updated_at = ${nowIso}::timestamptz
     where n.id in (
       select id from ${schema.notifications}
        where status = 'queued' and next_attempt_at <= ${nowIso}::timestamptz
          and (claimed_at is null or claimed_at < ${nowIso}::timestamptz - make_interval(mins => ${STALE_CLAIM_MIN}))
        order by next_attempt_at, created_at
        limit ${opts.limit ?? 100}
        for update skip locked)
    returning n.id, n.user_id, n.channel::text as channel, n.template_key, n.payload, n.to_address,
              n.attempts`)) as unknown as OutboxRow[];
  const summary: SendSummary = {
    claimed: rows.length,
    sent: 0,
    retrying: 0,
    failed: 0,
    skipped: 0,
  };
  if (!rows.length) return summary;

  await ensureDefaultTemplates(db);
  const templates = (await db.execute(sql`
    select key, channel::text as channel, locale, subject, body, provider_template_id
      from ${schema.notificationTemplates} where active`)) as unknown as Template[];
  const userIds = [...new Set(rows.map((r) => r.user_id).filter((u): u is string => !!u))];
  const profiles = userIds.length
    ? ((await db.execute(sql`
        select id, full_name, locale from ${schema.profiles}
         where id = any(${uuidArray(userIds)})`)) as unknown as {
        id: string;
        full_name: string | null;
        locale: string | null;
      }[])
    : [];
  const profileOf = new Map(profiles.map((p) => [p.id, p]));

  for (const row of rows) {
    const secrets: string[] = [];
    let outcome: Outcome;
    try {
      outcome = await deliver(db, row, {
        ...opts,
        now,
        secrets,
        templates,
        profile: row.user_id ? profileOf.get(row.user_id) : undefined,
      });
    } catch (e) {
      outcome = {
        status: 'error',
        permanent: false,
        error: e instanceof Error ? e.message : 'error',
      };
    }
    if (outcome.status === 'sent') {
      summary.sent += 1;
      await db.execute(sql`
        update ${schema.notifications}
           set status = 'sent', provider_message_id = ${outcome.providerMessageId}, error = null,
               sent_at = ${nowIso}::timestamptz, claimed_at = null, updated_at = now()
         where id = ${row.id}`);
    } else if (outcome.status === 'skipped') {
      summary.skipped += 1;
      await db.execute(sql`
        update ${schema.notifications}
           set status = 'skipped', error = ${outcome.reason}, claimed_at = null, updated_at = now()
         where id = ${row.id}`);
    } else {
      const error = redact(outcome.error, [...secrets, row.to_address]);
      const final = outcome.permanent || row.attempts >= MAX_ATTEMPTS;
      if (final) summary.failed += 1;
      else summary.retrying += 1;
      const next = new Date(
        now.getTime() + (RETRY_DELAYS_MIN[row.attempts - 1] ?? RETRY_DELAYS_MIN.at(-1)!) * 60_000,
      );
      await db.execute(sql`
        update ${schema.notifications}
           set status = ${final ? 'failed' : 'queued'}::notification_status, error = ${error},
               next_attempt_at = ${next.toISOString()}::timestamptz, claimed_at = null, updated_at = now()
         where id = ${row.id}`);
      logger.warn(
        {
          notificationId: row.id,
          channel: row.channel,
          template: row.template_key,
          attempt: row.attempts,
          final,
          error,
        },
        'notification send failed',
      );
    }
  }
  return summary;
}

/**
 * Emails with a pickup or delivery code also show it as a QR (D-183). The image comes from a
 * signed link to our site that names the shipment, never the code: email apps do not show
 * inline SVG or data images, and the route returns nothing once the code is used or expired.
 */
function codeQrImage(row: OutboxRow, ctx: SendOptions & { now: Date }) {
  const kind = CODE_KIND[row.template_key];
  const shipmentId = row.payload?.shipmentId;
  if (!kind || typeof shipmentId !== 'string') return undefined;
  const token = codeQrToken(ctx.pepper, shipmentId, kind, new Date(ctx.now.getTime() + QR_LINK_MS));
  return {
    token,
    src: `${ctx.appUrl.replace(/\/$/, '')}/api/v1/codes/qr?t=${token}`,
    alt: kind === 'pickup_code' ? 'Pickup QR code' : 'Delivery QR code',
  };
}
/** The QR link outlives the code's own window; the route still checks the code is live. */
const QR_LINK_MS = 15 * 24 * 3600 * 1000;

async function deliver(
  db: Database,
  row: OutboxRow,
  ctx: SendOptions & {
    now: Date;
    secrets: string[];
    templates: Template[];
    profile: { full_name: string | null; locale: string | null } | undefined;
  },
): Promise<Outcome> {
  const locale = ctx.profile?.locale || 'en';
  const candidates = ctx.templates.filter(
    (t) => t.key === row.template_key && t.channel === row.channel,
  );
  const template =
    candidates.find((t) => t.locale === locale) ?? candidates.find((t) => t.locale === 'en');
  if (!template) return { status: 'skipped', reason: 'no active template' };
  const sender = ctx.notifier.sender(row.channel);
  if (!sender) return { status: 'skipped', reason: 'channel not configured' };

  const loaded = await loadVars(db, row, ctx);
  if ('skip' in loaded) return { status: 'skipped', reason: loaded.skip };
  const { vars, data } = loaded;
  if (vars.code) ctx.secrets.push(vars.code);
  // The QR link opens the code, so it is kept out of logs like the code itself.
  const qrImage = row.channel === 'email' && vars.code ? codeQrImage(row, ctx) : undefined;
  if (qrImage) ctx.secrets.push(qrImage.token);

  let pushTokens: string[] | undefined;
  if (row.channel === 'push') {
    if (!row.user_id) return { status: 'skipped', reason: 'no user' };
    pushTokens = (
      await db
        .select({ token: schema.pushTokens.token })
        .from(schema.pushTokens)
        .where(sql`${schema.pushTokens.userId} = ${row.user_id}`)
    ).map((t) => t.token);
    if (!pushTokens.length) return { status: 'skipped', reason: 'no device' };
  }

  const subject = render(template.subject ?? NOTIFICATION_BRAND, vars);
  const html =
    row.channel === 'email'
      ? renderEmailHtml(
          template.body,
          vars,
          subject,
          await emailLayout(db, {
            templateKey: row.template_key,
            payload: row.payload ?? {},
            vars,
            appUrl: ctx.appUrl,
            image: qrImage,
          }),
        )
      : undefined;
  const msg: OutMessage = {
    id: row.id,
    channel: row.channel,
    to: row.to_address,
    pushTokens,
    subject,
    body: render(template.body, vars),
    html,
    templateId: template.provider_template_id ?? undefined,
    vars: templateVars(template.body).map((k) => [k, vars[k] ?? ''] as [string, string]),
    data,
    locale,
  };
  const r = await sender.send(msg);
  if (r.invalidTokens?.length)
    await db.execute(sql`
      delete from ${schema.pushTokens} where token = any(${textArray(r.invalidTokens)})`);
  if (r.ok) return { status: 'sent', providerMessageId: r.providerMessageId ?? '' };
  return { status: 'error', permanent: r.permanent, error: r.error };
}

const DATE_FMT = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'Asia/Kolkata',
});

/** "2026-12-18" → "18 Dec 2026". */
function formatDate(d: string): string {
  const at = /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T12:00:00+05:30`) : new Date(d);
  return Number.isNaN(at.getTime()) ? d : DATE_FMT.format(at);
}

async function loadVars(
  db: Database,
  row: OutboxRow,
  ctx: SendOptions & { now: Date; profile: { full_name: string | null } | undefined },
): Promise<{ vars: Record<string, string>; data: Record<string, string> } | { skip: string }> {
  const p = row.payload ?? {};
  const vars: Record<string, string> = {};
  // Plain payload values (ids, numbers, an admin's promo text) are available as variables.
  for (const [k, v] of Object.entries(p))
    if (typeof v === 'string' || typeof v === 'number') vars[k] = String(v);

  const orderNo = typeof p.orderNo === 'string' ? p.orderNo : null;
  const base = ctx.appUrl.replace(/\/$/, '');
  // A site path in the payload (pre-orders, reminders) wins over the order page.
  const path = typeof p.path === 'string' && /^\/(?!\/)/.test(p.path) ? p.path : null;
  vars.link = path ? `${base}${path}` : orderNo ? `${base}/orders/${orderNo}` : base;
  // Payment link (D-156): the token is decrypted here, never stored in the payload.
  if (typeof p.paymentLinkId === 'string') {
    const token = await paymentLinkTokenForNotice(db, ctx.pepper, p.paymentLinkId);
    if (!token) return { skip: 'payment link closed' };
    vars.link = `${base}${paymentLinkPath(token)}`;
  }
  // Cart reminder (D-157): not if the cart was emptied or checked out since it was queued.
  if (typeof p.cartId === 'string') {
    const [cart] = (await db.execute(sql`
      select count(i.id)::int as lines from ${schema.carts} c
        left join ${schema.cartItems} i on i.cart_id = c.id
       where c.id = ${p.cartId} and c.status = 'active'
       group by c.id`)) as unknown as { lines: number }[];
    if (!cart?.lines) return { skip: 'cart no longer open' };
    vars.items = String(cart.lines);
  }
  vars.name = ctx.profile?.full_name?.trim().split(/\s+/)[0] || 'there';
  const paise =
    typeof p.amountPaise === 'number'
      ? p.amountPaise
      : typeof p.totalPaise === 'number'
        ? p.totalPaise
        : null;
  if (paise !== null) vars.amount = rupees(paise);

  const shipmentId = typeof p.shipmentId === 'string' ? p.shipmentId : null;
  if (shipmentId) {
    const [s] = (await db.execute(sql`
      select s.shipment_no, l.name as store_name, s.pickup_window->>'collectBy' as collect_by
        from ${schema.shipments} s join ${schema.locations} l on l.id = s.location_id
       where s.id = ${shipmentId}`)) as unknown as {
      shipment_no: string;
      store_name: string;
      collect_by: string | null;
    }[];
    if (s) {
      vars.shipmentNo = s.shipment_no;
      vars.storeName = s.store_name;
      const collectBy = (typeof p.collectBy === 'string' && p.collectBy) || s.collect_by;
      if (collectBy) vars.collectBy = formatDate(collectBy);
    }
    const kind = CODE_KIND[row.template_key];
    if (kind) {
      const [c] = await db
        .select({ cipher: schema.verificationCodes.codeCipher })
        .from(schema.verificationCodes)
        .where(
          sql`${schema.verificationCodes.shipmentId} = ${shipmentId} and ${schema.verificationCodes.kind} = ${kind}
              and ${schema.verificationCodes.consumedAt} is null
              and (${schema.verificationCodes.expiresAt} is null or ${schema.verificationCodes.expiresAt} > ${ctx.now.toISOString()}::timestamptz)`,
        );
      if (!c?.cipher) return { skip: 'code no longer valid' };
      const code = decryptCode(ctx.pepper, c.cipher);
      if (!code) return { skip: 'code no longer valid' };
      vars.code = code;
    }
  } else if (CODE_KIND[row.template_key]) {
    return { skip: 'code no longer valid' };
  }
  return {
    vars,
    // `url` opens the mobile app; `link` is the web page browsers open (Web Push, D-107).
    data: {
      url: orderNo
        ? `gurukulam://orders/${orderNo}`
        : path === '/cart'
          ? 'gurukulam://cart'
          : path?.startsWith('/p/')
            ? `gurukulam://product/${path.slice(3).split('?')[0]}`
            : 'gurukulam://',
      link: vars.link,
    },
  };
}
