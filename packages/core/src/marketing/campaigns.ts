import { type Database, type Executor, schema, sql } from '@gk/db';
import {
  messageCampaignInputSchema,
  campaignSegmentSchema,
  type CampaignChannel,
  type MessageCampaignInput,
  type CampaignSegment,
} from '@gk/validators';
import { type AdminContext, adminTx } from '../admin/tx';
import { conflict, invalid, notFound } from '../errors';
import { enqueueNotices, type NoticeChannel } from '../notifications/enqueue';
import { uuidArray } from '../sql';

/**
 * Campaigns to groups of customers (D-189). The group is worked out when the campaign is sent,
 * and only includes customers who agreed to marketing (`marketing_sms_consent`) and are not
 * blocked; `enqueueNotices` applies the same rule per channel. Each customer gets a campaign at
 * most once (`campaign_recipients`).
 */

export type MessageCampaignStatus = 'draft' | 'scheduled' | 'sending' | 'sent' | 'cancelled';

export interface MessageCampaign {
  id: string;
  name: string;
  title: string;
  message: string;
  path: string;
  channels: CampaignChannel[];
  segment: CampaignSegment;
  status: MessageCampaignStatus;
  scheduledAt: Date | null;
  sentAt: Date | null;
  recipients: number;
  createdAt: Date;
}

const ist = (d: string) => sql`(${d} || 'T00:00:00+05:30')::timestamptz`;

/** WHERE clause on `p` (profiles) for a segment. Everyone it matches agreed to marketing. */
function audienceWhere(seg: CampaignSegment) {
  const parts = [sql`p.marketing_sms_consent and not p.is_blocked`];
  if (seg.schoolId || seg.grade != null) {
    parts.push(sql`exists (select 1 from ${schema.studentProfiles} c
      where c.user_id = p.id
        ${seg.schoolId ? sql`and c.school_id = ${seg.schoolId}` : sql``}
        ${seg.grade != null ? sql`and c.grade = ${seg.grade}` : sql``})`);
  }
  if (seg.city) {
    parts.push(sql`(exists (select 1 from ${schema.addresses} a
        where a.user_id = p.id and a.is_default and lower(a.city) = lower(${seg.city}))
      or exists (select 1 from ${schema.studentProfiles} c join ${schema.schools} s on s.id = c.school_id
        where c.user_id = p.id and lower(s.city) = lower(${seg.city})))`);
  }
  const ordered = (d: string) => sql`exists (select 1 from ${schema.orders} o
    where o.user_id = p.id and o.status <> 'cancelled' and o.placed_at >= ${ist(d)})`;
  if (seg.orderedSince) parts.push(ordered(seg.orderedSince));
  if (seg.notOrderedSince) parts.push(sql`not ${ordered(seg.notOrderedSince)}`);
  if (seg.hasChildren != null) {
    const has = sql`exists (select 1 from ${schema.studentProfiles} c where c.user_id = p.id)`;
    parts.push(seg.hasChildren ? has : sql`not ${has}`);
  }
  return sql.join(parts, sql` and `);
}

/** How many customers a segment reaches right now (consented, not blocked). */
export async function messageAudienceCount(
  ctx: AdminContext,
  segment: CampaignSegment,
): Promise<number> {
  const seg = campaignSegmentSchema.parse(segment);
  return adminTx(ctx, 'marketing.write', async (tx) => {
    const [r] = (await tx.execute(sql`
      select count(*)::int as n from ${schema.profiles} p where ${audienceWhere(seg)}`)) as unknown as {
      n: number;
    }[];
    return r?.n ?? 0;
  });
}

const toRow = (r: typeof schema.campaigns.$inferSelect): MessageCampaign => ({
  id: r.id,
  name: r.name,
  title: r.title,
  message: r.message,
  path: r.path,
  channels: r.channels as CampaignChannel[],
  segment: r.segment as CampaignSegment,
  status: r.status as MessageCampaignStatus,
  scheduledAt: r.scheduledAt,
  sentAt: r.sentAt,
  recipients: r.recipients,
  createdAt: r.createdAt,
});

export async function listMessageCampaigns(ctx: AdminContext): Promise<MessageCampaign[]> {
  return adminTx(ctx, 'marketing.write', async (tx) =>
    (
      await tx
        .select()
        .from(schema.campaigns)
        .orderBy(sql`${schema.campaigns.createdAt} desc`)
        .limit(200)
    ).map(toRow),
  );
}

export async function getMessageCampaign(ctx: AdminContext, id: string): Promise<MessageCampaign> {
  const [r] = await adminTx(ctx, 'marketing.write', (tx) =>
    tx
      .select()
      .from(schema.campaigns)
      .where(sql`${schema.campaigns.id} = ${id}`),
  );
  if (!r) throw notFound('campaign');
  return toRow(r);
}

/** Create a draft, or edit one that has not been sent. */
export async function saveMessageCampaign(
  ctx: AdminContext,
  input: MessageCampaignInput & { id?: string | null },
): Promise<{ id: string }> {
  const v = messageCampaignInputSchema.parse(input);
  const values = {
    name: v.name,
    title: v.title,
    message: v.message,
    path: v.path,
    channels: [...new Set(v.channels)],
    segment: v.segment,
  };
  return adminTx(ctx, 'marketing.write', async (tx, audit) => {
    if (input.id) {
      const [before] = await tx
        .select()
        .from(schema.campaigns)
        .where(sql`${schema.campaigns.id} = ${input.id}`)
        .for('update');
      if (!before) throw notFound('campaign');
      if (before.status !== 'draft' && before.status !== 'scheduled')
        throw conflict('this campaign has already been sent');
      const [after] = await tx
        .update(schema.campaigns)
        .set({ ...values, updatedAt: new Date() })
        .where(sql`${schema.campaigns.id} = ${input.id}`)
        .returning();
      await audit({
        action: 'campaign.update',
        entityType: 'campaign',
        entityId: input.id,
        before,
        after,
      });
      return { id: input.id };
    }
    const [row] = await tx
      .insert(schema.campaigns)
      .values({ ...values, createdBy: ctx.actor.userId })
      .returning();
    await audit({
      action: 'campaign.create',
      entityType: 'campaign',
      entityId: row!.id,
      after: row,
    });
    return { id: row!.id };
  });
}

/** Send now (`at` = null) or at a later time. The job sends it once it is due. */
export async function scheduleMessageCampaign(
  ctx: AdminContext,
  id: string,
  at: Date | null,
  now: Date = new Date(),
): Promise<void> {
  if (at && at.getTime() < now.getTime() - 60_000) throw invalid('choose a time in the future');
  await setStatus(ctx, id, ['draft', 'scheduled'], 'scheduled', at ?? now, 'campaign.schedule');
}

export async function cancelMessageCampaign(ctx: AdminContext, id: string): Promise<void> {
  await setStatus(ctx, id, ['draft', 'scheduled'], 'cancelled', null, 'campaign.cancel');
}

async function setStatus(
  ctx: AdminContext,
  id: string,
  from: MessageCampaignStatus[],
  to: MessageCampaignStatus,
  scheduledAt: Date | null,
  action: string,
) {
  await adminTx(ctx, 'marketing.write', async (tx, audit) => {
    const [before] = await tx
      .select()
      .from(schema.campaigns)
      .where(sql`${schema.campaigns.id} = ${id}`)
      .for('update');
    if (!before) throw notFound('campaign');
    if (!from.includes(before.status as MessageCampaignStatus))
      throw conflict(`a ${before.status} campaign cannot be changed`);
    await tx
      .update(schema.campaigns)
      .set({ status: to, scheduledAt, updatedAt: new Date() })
      .where(sql`${schema.campaigns.id} = ${id}`);
    await audit({
      action,
      entityType: 'campaign',
      entityId: id,
      before: { status: before.status, scheduledAt: before.scheduledAt },
      after: { status: to, scheduledAt },
    });
  });
}

const payloadOf = (c: { id: string; title: string; message: string; path: string }) => ({
  campaignId: c.id,
  title: c.title,
  message: c.message,
  path: c.path,
});

/**
 * Test send to the admin themselves (template `campaign.test`, a service message, so it does
 * not need their marketing consent). Returns how many outbox rows were queued.
 */
export async function testMessageCampaign(
  ctx: AdminContext,
  id: string,
  linked: readonly NoticeChannel[],
): Promise<number> {
  const c = await getMessageCampaign(ctx, id);
  const channels = c.channels.filter((x) => linked.includes(x));
  if (!channels.length) throw invalid('none of the chosen channels has a linked provider');
  return adminTx(ctx, 'marketing.write', async (tx, audit) => {
    const n = await enqueueNotices(tx, [
      { userId: ctx.actor.userId, templateKey: 'campaign.test', payload: payloadOf(c), channels },
    ]);
    await audit({
      action: 'campaign.test',
      entityType: 'campaign',
      entityId: id,
      after: { queued: n },
    });
    return n;
  });
}

const BATCH = 500;

/**
 * Job `campaign-send`: send every scheduled campaign that is due. Each batch commits on its own
 * with its `campaign_recipients` rows, so a crash part-way resumes without double sends.
 */
export async function runMessageCampaigns(
  db: Database,
  opts: { now: Date; linked: readonly NoticeChannel[] },
): Promise<{ campaigns: number; queued: number }> {
  const due = (await db.execute(sql`
    update ${schema.campaigns} set status = 'sending', updated_at = now()
     where status = 'scheduled' and scheduled_at <= ${opts.now.toISOString()}::timestamptz
     returning id`)) as unknown as { id: string }[];
  // Also pick up campaigns left in 'sending' by a crash.
  const stuck = (await db.execute(sql`
    select id from ${schema.campaigns} where status = 'sending'`)) as unknown as { id: string }[];
  const ids = [...new Set([...due, ...stuck].map((r) => r.id))];
  let queued = 0;
  for (const id of ids) queued += await sendMessageCampaign(db, id, opts.linked);
  return { campaigns: ids.length, queued };
}

async function sendMessageCampaign(
  db: Database,
  id: string,
  linked: readonly NoticeChannel[],
): Promise<number> {
  let total = 0;
  for (;;) {
    const done = await db.transaction(async (tx) => {
      const [c] = await tx
        .select()
        .from(schema.campaigns)
        .where(sql`${schema.campaigns.id} = ${id}`)
        .for('update', { skipLocked: true });
      if (!c || c.status !== 'sending') return true;
      const seg = campaignSegmentSchema.parse(c.segment ?? {});
      const channels = (c.channels as NoticeChannel[]).filter((x) => linked.includes(x));
      const users = (await tx.execute(sql`
        select p.id from ${schema.profiles} p
         where ${audienceWhere(seg)}
           and not exists (select 1 from ${schema.campaignRecipients} r
                            where r.campaign_id = ${id} and r.user_id = p.id)
         order by p.id limit ${BATCH}`)) as unknown as { id: string }[];
      if (users.length && channels.length) {
        await tx.execute(sql`
          insert into ${schema.campaignRecipients} (campaign_id, user_id)
          select ${id}, unnest(${uuidArray(users.map((u) => u.id))}) on conflict do nothing`);
        await enqueueNotices(
          tx,
          users.map((u) => ({
            userId: u.id,
            templateKey: 'campaign.message',
            payload: payloadOf(c),
            channels,
            nudge: true,
          })),
        );
        await tx.execute(sql`
          update ${schema.campaigns} set recipients = recipients + ${users.length}, updated_at = now()
           where id = ${id}`);
        total += users.length;
      }
      if (users.length < BATCH || !channels.length) {
        await tx.execute(sql`
          update ${schema.campaigns} set status = 'sent', sent_at = now(), updated_at = now()
           where id = ${id}`);
        return true;
      }
      return false;
    });
    if (done) return total;
  }
}

/** Choices for the segment form. */
export async function messageCampaignOptions(ctx: AdminContext) {
  return adminTx(ctx, 'marketing.write', async (tx: Executor) => {
    const schools = await tx
      .select({ value: schema.schools.id, label: schema.schools.name })
      .from(schema.schools)
      .where(sql`${schema.schools.active}`)
      .orderBy(schema.schools.name);
    const cities = (await tx.execute(sql`
      select distinct city from ${schema.schools} where active order by city`)) as unknown as {
      city: string;
    }[];
    return { schools, cities: cities.map((c) => c.city) };
  });
}
