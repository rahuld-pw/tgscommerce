import { type Database, schema, sql } from '@gk/db';
import { type AdminContext, adminTx } from '../admin/tx';
import { invalid, notFound } from '../errors';
import { enqueueNotices } from '../notifications/enqueue';
import { addDaysIst, istParts } from '../time';

/**
 * Mid-year refill reminders (D-133). An admin schedules a message for a date; on that day the
 * `refill-reminders` job sends it once (template `refill.reminder`, marketing: needs consent)
 * to parents who match: bought from the category in the last 12 months, and/or have a child
 * at the school / in the class range.
 */
export interface RefillInput {
  title: string;
  message: string;
  link: string;
  categoryId?: string | null;
  schoolId?: string | null;
  gradeMin?: number | null;
  gradeMax?: number | null;
  sendOn: string;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function check(i: RefillInput) {
  const title = i.title.trim();
  const message = i.message.trim();
  if (title.length < 3 || title.length > 100) throw invalid('title must be 3 to 100 characters');
  if (message.length < 10 || message.length > 300)
    throw invalid('message must be 10 to 300 characters');
  if (!/^\/(?!\/)[^\s]*$/.test(i.link)) throw invalid('link must be a page of this site');
  if (!DATE.test(i.sendOn)) throw invalid('choose the date');
  const g = (v: number | null | undefined) => (v === undefined || v === null ? null : v);
  const gradeMin = g(i.gradeMin);
  const gradeMax = g(i.gradeMax);
  for (const x of [gradeMin, gradeMax])
    if (x !== null && (!Number.isInteger(x) || x < -2 || x > 12)) throw invalid('bad class');
  if (gradeMin !== null && gradeMax !== null && gradeMin > gradeMax)
    throw invalid('the first class must not be after the last');
  if (!i.categoryId && !i.schoolId && gradeMin === null && gradeMax === null)
    throw invalid('choose who gets it: a category, a school or classes');
  return {
    title,
    message,
    link: i.link,
    categoryId: i.categoryId || null,
    schoolId: i.schoolId || null,
    gradeMin,
    gradeMax,
    sendOn: i.sendOn,
  };
}

export async function saveRefillReminder(
  ctx: AdminContext,
  raw: RefillInput & { id?: string | null },
): Promise<string> {
  const v = check(raw);
  return adminTx(ctx, 'marketing.write', async (tx, audit) => {
    let id = raw.id ?? null;
    if (id) {
      const rows = await tx
        .update(schema.refillReminders)
        .set({ ...v, updatedAt: new Date() })
        .where(
          sql`${schema.refillReminders.id} = ${id} and ${schema.refillReminders.status} = 'scheduled'`,
        )
        .returning({ id: schema.refillReminders.id });
      if (!rows[0]) throw notFound('scheduled reminder');
    } else {
      const [row] = await tx
        .insert(schema.refillReminders)
        .values({ ...v, createdBy: ctx.actor.userId })
        .returning({ id: schema.refillReminders.id });
      id = row!.id;
    }
    await audit({ action: 'refill.save', entityType: 'refill_reminder', entityId: id, after: v });
    return id;
  });
}

export async function cancelRefillReminder(ctx: AdminContext, id: string): Promise<void> {
  await adminTx(ctx, 'marketing.write', async (tx, audit) => {
    const rows = await tx
      .update(schema.refillReminders)
      .set({ status: 'cancelled', updatedAt: new Date() })
      .where(
        sql`${schema.refillReminders.id} = ${id} and ${schema.refillReminders.status} = 'scheduled'`,
      )
      .returning({ id: schema.refillReminders.id });
    if (!rows[0]) throw notFound('scheduled reminder');
    await audit({ action: 'refill.cancel', entityType: 'refill_reminder', entityId: id });
  });
}

export async function listRefillReminders(ctx: AdminContext) {
  return ctx.db
    .select()
    .from(schema.refillReminders)
    .orderBy(sql`${schema.refillReminders.sendOn} desc`)
    .limit(100);
}

/** SQL: parents a reminder reaches (distinct user ids). */
function audienceSql(r: typeof schema.refillReminders.$inferSelect, today: string) {
  const since = addDaysIst(today, -365);
  const kids =
    r.schoolId || r.gradeMin !== null || r.gradeMax !== null
      ? sql`select sp.user_id from ${schema.studentProfiles} sp
              where ${r.schoolId ? sql`sp.school_id = ${r.schoolId}` : sql`true`}
                and ${r.gradeMin !== null ? sql`sp.grade >= ${r.gradeMin}` : sql`true`}
                and ${r.gradeMax !== null ? sql`sp.grade <= ${r.gradeMax}` : sql`true`}`
      : null;
  const buyers = r.categoryId
    ? sql`select o.user_id from ${schema.orders} o
            join ${schema.orderItems} oi on oi.order_id = o.id
            join ${schema.skus} s on s.id = oi.sku_id
            join ${schema.products} p on p.id = s.product_id
           where p.category_id = ${r.categoryId} and o.status <> 'cancelled'
             and o.placed_at >= ${since}::date`
    : null;
  // Both given: parents who match both (bought the category and have a matching child).
  if (kids && buyers) return sql`(${kids}) intersect (${buyers})`;
  return kids ?? buyers!;
}

export async function refillAudienceSize(ctx: AdminContext, id: string): Promise<number> {
  const [r] = await ctx.db
    .select()
    .from(schema.refillReminders)
    .where(sql`${schema.refillReminders.id} = ${id}`);
  if (!r) throw notFound('reminder');
  const [n] = (await ctx.db.execute(sql`
    select count(*)::int as n from (${audienceSql(r, istParts(new Date()).date)}) a
      join ${schema.profiles} p on p.id = a.user_id
     where p.marketing_sms_consent and not p.is_blocked`)) as unknown as { n: number }[];
  return n?.n ?? 0;
}

/** Job: send every reminder due today or earlier, once (claimed row by row). */
export async function runRefillReminders(
  db: Database,
  opts: { now?: Date } = {},
): Promise<{ reminders: number; queued: number }> {
  const today = istParts(opts.now ?? new Date()).date;
  let reminders = 0;
  let queued = 0;
  for (let i = 0; i < 20; i++) {
    const done = await db.transaction(async (tx) => {
      const [r] = await tx
        .select()
        .from(schema.refillReminders)
        .where(
          sql`${schema.refillReminders.status} = 'scheduled' and ${schema.refillReminders.sendOn} <= ${today}::date`,
        )
        .orderBy(schema.refillReminders.sendOn)
        .limit(1)
        .for('update', { skipLocked: true });
      if (!r) return false;
      const users = (await tx.execute(
        // Promotional: only parents who allow marketing messages (D-092), never blocked ones.
        sql`select distinct a.user_id from (${audienceSql(r, today)}) a
              join ${schema.profiles} p on p.id = a.user_id
             where p.marketing_sms_consent and not p.is_blocked limit 50000`,
      )) as unknown as { user_id: string }[];
      const n = await enqueueNotices(
        tx,
        users.map((u) => ({
          userId: u.user_id,
          templateKey: 'refill.reminder',
          payload: { message: r.message, title: r.title, path: r.link, reminderId: r.id },
        })),
      );
      await tx
        .update(schema.refillReminders)
        .set({ status: 'sent', sentAt: new Date(), sentCount: users.length, updatedAt: new Date() })
        .where(sql`${schema.refillReminders.id} = ${r.id}`);
      reminders += 1;
      queued += n;
      return true;
    });
    if (!done) break;
  }
  return { reminders, queued };
}
