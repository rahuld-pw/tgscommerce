import { schema, sql, withUserContext } from '@gk/db';
import { templateVars } from '@gk/notifications';
import { type AdminContext, adminTx } from '../admin/tx';
import { assertCan } from '../authz';
import { invalid, notFound } from '../errors';

/** Variables the sender can fill (see notifications/send.ts `loadVars`). */
export const TEMPLATE_VARIABLES = [
  'name',
  'orderNo',
  'shipmentNo',
  'amount',
  'storeName',
  'collectBy',
  'code',
  'link',
  'message',
  'title',
  'points',
  'items',
  'coupon',
] as const;

export const OUTBOX_STATUSES = ['queued', 'sent', 'failed', 'skipped'] as const;
export const OUTBOX_CHANNELS = ['sms', 'whatsapp', 'email', 'push'] as const;

export interface OutboxFilter {
  status?: (typeof OUTBOX_STATUSES)[number] | null;
  channel?: (typeof OUTBOX_CHANNELS)[number] | null;
  templateKey?: string | null;
  /** Recipient (phone / email) or order number. */
  q?: string | null;
  page?: number;
}

export interface OutboxRow {
  id: string;
  channel: string;
  templateKey: string;
  toAddress: string;
  status: string;
  attempts: number;
  error: string | null;
  orderNo: string | null;
  createdAt: Date;
  sentAt: Date | null;
  nextAttemptAt: Date;
}

export const OUTBOX_PAGE = 50;

/** The outbox, newest first, for /admin/notifications. Payloads never hold codes. */
export async function listOutbox(
  ctx: AdminContext,
  f: OutboxFilter = {},
): Promise<{ rows: OutboxRow[]; hasMore: boolean; counts: Record<string, number> }> {
  assertCan(ctx.actor, 'notifications.manage');
  const page = Math.max(1, Math.floor(f.page ?? 1));
  const q = f.q?.trim();
  const where = sql.join(
    [
      sql`true`,
      f.status ? sql`n.status = ${f.status}` : undefined,
      f.channel ? sql`n.channel = ${f.channel}` : undefined,
      f.templateKey ? sql`n.template_key = ${f.templateKey}` : undefined,
      q ? sql`(n.to_address ilike ${`%${q}%`} or n.payload->>'orderNo' = ${q})` : undefined,
    ].filter((x) => x !== undefined),
    sql` and `,
  );
  return withUserContext(ctx.db, { userId: ctx.actor.userId }, async (tx) => {
    const rows = (await tx.execute(sql`
      select n.id, n.channel::text as channel, n.template_key as "templateKey", n.to_address as "toAddress",
             n.status::text as status, n.attempts, n.error, n.payload->>'orderNo' as "orderNo",
             n.created_at as "createdAt", n.sent_at as "sentAt", n.next_attempt_at as "nextAttemptAt"
        from ${schema.notifications} n
       where ${where}
       order by n.created_at desc, n.id
       limit ${OUTBOX_PAGE + 1} offset ${(page - 1) * OUTBOX_PAGE}`)) as unknown as (OutboxRow & {
      createdAt: string | Date;
      sentAt: string | Date | null;
      nextAttemptAt: string | Date;
    })[];
    const counts = (await tx.execute(sql`
      select status::text as status, count(*)::int as n from ${schema.notifications}
       where created_at > now() - interval '7 days' group by 1`)) as unknown as {
      status: string;
      n: number;
    }[];
    return {
      rows: rows.slice(0, OUTBOX_PAGE).map((r) => ({
        ...r,
        createdAt: new Date(r.createdAt),
        sentAt: r.sentAt ? new Date(r.sentAt) : null,
        nextAttemptAt: new Date(r.nextAttemptAt),
      })),
      hasMore: rows.length > OUTBOX_PAGE,
      counts: Object.fromEntries(counts.map((c) => [c.status, c.n])),
    };
  });
}

/** Put a failed or skipped message back in the queue, due now, with a fresh attempt budget. */
export async function retryNotification(ctx: AdminContext, id: string): Promise<void> {
  await adminTx(ctx, 'notifications.manage', async (tx, audit) => {
    const [row] = await tx
      .update(schema.notifications)
      .set({
        status: 'queued',
        attempts: 0,
        nextAttemptAt: sql`now()`,
        claimedAt: null,
        updatedAt: sql`now()`,
      })
      .where(
        sql`${schema.notifications.id} = ${id} and ${schema.notifications.status} in ('failed', 'skipped')`,
      )
      .returning({ id: schema.notifications.id, key: schema.notifications.templateKey });
    if (!row) throw notFound('failed or skipped notification');
    await audit({
      action: 'notification.retry',
      entityType: 'notification',
      entityId: id,
      before: null,
      after: { templateKey: row.key },
    });
  });
}

export interface TemplateRow {
  id: string;
  key: string;
  channel: string;
  locale: string;
  subject: string | null;
  body: string;
  providerTemplateId: string | null;
  marketing: boolean;
  active: boolean;
  updatedAt: Date;
}

export async function listTemplates(ctx: AdminContext): Promise<TemplateRow[]> {
  assertCan(ctx.actor, 'notifications.manage');
  return withUserContext(ctx.db, { userId: ctx.actor.userId }, (tx) =>
    tx
      .select({
        id: schema.notificationTemplates.id,
        key: schema.notificationTemplates.key,
        channel: schema.notificationTemplates.channel,
        locale: schema.notificationTemplates.locale,
        subject: schema.notificationTemplates.subject,
        body: schema.notificationTemplates.body,
        providerTemplateId: schema.notificationTemplates.providerTemplateId,
        marketing: schema.notificationTemplates.marketing,
        active: schema.notificationTemplates.active,
        updatedAt: schema.notificationTemplates.updatedAt,
      })
      .from(schema.notificationTemplates)
      .orderBy(
        schema.notificationTemplates.key,
        schema.notificationTemplates.channel,
        schema.notificationTemplates.locale,
      ),
  );
}

export interface TemplateUpdate {
  id: string;
  subject?: string | null;
  body: string;
  providerTemplateId?: string | null;
  active: boolean;
}

const BODY_MAX: Record<string, number> = { sms: 1000, whatsapp: 1024, email: 5000, push: 500 };

/**
 * Edit a template. Unknown `{{variables}}` are refused (they would render empty), and one-time
 * codes may not go to push (lock screens would show them).
 */
export async function updateTemplate(ctx: AdminContext, input: TemplateUpdate): Promise<void> {
  await adminTx(ctx, 'notifications.manage', async (tx, audit) => {
    const [before] = await tx
      .select()
      .from(schema.notificationTemplates)
      .where(sql`${schema.notificationTemplates.id} = ${input.id}`);
    if (!before) throw notFound('template');
    const body = input.body.trim();
    const subject = input.subject?.trim() || null;
    if (!body) throw invalid('the message text is required');
    if (body.length > (BODY_MAX[before.channel] ?? 1000))
      throw invalid(`at most ${BODY_MAX[before.channel]} characters for ${before.channel}`);
    const used = [...templateVars(body), ...(subject ? templateVars(subject) : [])];
    const unknown = used.filter((v) => !(TEMPLATE_VARIABLES as readonly string[]).includes(v));
    if (unknown.length) throw invalid(`unknown variables: ${unknown.join(', ')}`);
    if (before.channel === 'push' && used.includes('code'))
      throw invalid('push messages may not contain one-time codes');
    const after = {
      subject,
      body,
      providerTemplateId: input.providerTemplateId?.trim() || null,
      active: input.active,
    };
    await tx
      .update(schema.notificationTemplates)
      .set({ ...after, updatedAt: sql`now()` })
      .where(sql`${schema.notificationTemplates.id} = ${input.id}`);
    await audit({
      action: 'notification_template.update',
      entityType: 'notification_template',
      entityId: input.id,
      before: {
        subject: before.subject,
        body: before.body,
        providerTemplateId: before.providerTemplateId,
        active: before.active,
      },
      after,
    });
  });
}
