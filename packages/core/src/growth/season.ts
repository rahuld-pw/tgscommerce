import { type Executor, schema, sql } from '@gk/db';
import { type SchoolSeason, schoolSeasonSchema } from '@gk/validators';
import { type AdminContext, adminTx } from '../admin/tx';
import { invalid } from '../errors';
import { readSetting } from '../settings';
import { istParts } from '../time';

/**
 * Back-to-school season (D-191): a countdown banner until schools reopen, and per school and
 * class how many families have ordered, pre-ordered or still need a nudge.
 */
export const SEASON_KEY = 'school_season';

export const DEFAULT_SEASON: SchoolSeason = {
  enabled: false,
  name: 'Back to school',
  startsOn: '2027-06-01',
  ordersFrom: '2027-03-01',
  message: 'Get every book, uniform and kit ready before the first day.',
  path: '/booklists',
};

const isSeason = (v: unknown): v is SchoolSeason => schoolSeasonSchema.safeParse(v).success;

export async function getSeason(db: Executor): Promise<SchoolSeason> {
  return readSetting(db, SEASON_KEY, DEFAULT_SEASON, isSeason);
}

export async function saveSeason(ctx: AdminContext, input: SchoolSeason): Promise<void> {
  const v = schoolSeasonSchema.parse(input);
  if (v.ordersFrom > v.startsOn) throw invalid('orders must count from before schools reopen');
  await adminTx(ctx, 'marketing.write', async (tx, audit) => {
    const [old] = await tx
      .select({ value: schema.settings.value })
      .from(schema.settings)
      .where(sql`${schema.settings.key} = ${SEASON_KEY}`);
    await tx.execute(sql`
      insert into ${schema.settings} (key, value, updated_at) values (${SEASON_KEY}, ${JSON.stringify(v)}::jsonb, now())
      on conflict (key) do update set value = excluded.value, updated_at = now()`);
    await audit({
      action: 'settings.update',
      entityType: 'settings',
      entityId: null,
      before: { [SEASON_KEY]: old?.value ?? null },
      after: { [SEASON_KEY]: v },
    });
  });
}

export interface SeasonView {
  name: string;
  message: string;
  path: string;
  startsOn: string;
  /** Whole IST days until schools reopen; 0 on the day itself. */
  daysLeft: number;
}

/** Pure: the banner to show now, or null (switched off, or schools already reopened). */
export function seasonView(s: SchoolSeason, now: Date): SeasonView | null {
  if (!s.enabled) return null;
  const today = istParts(now).date;
  const days = Math.round(
    (Date.parse(`${s.startsOn}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000,
  );
  if (days < 0) return null;
  return { name: s.name, message: s.message, path: s.path, startsOn: s.startsOn, daysLeft: days };
}

export interface SeasonClassRow {
  grade: number | null;
  /** Parents with a child at this school and class. */
  families: number;
  ordered: number;
  /** Pre-ordered the class list but not ordered yet. */
  preordered: number;
  /** Neither: they still need a nudge. */
  waiting: number;
}

export interface SeasonProgress {
  schoolId: string;
  ordersFrom: string;
  rows: SeasonClassRow[];
  totals: Omit<SeasonClassRow, 'grade'>;
}

/**
 * Families per class at a school and how far they are this season. Totals only (no names), so
 * school partners may see it too; callers check who may see which school.
 */
export async function seasonProgress(
  db: Executor,
  schoolId: string,
  season: Pick<SchoolSeason, 'ordersFrom'>,
): Promise<SeasonProgress> {
  const from = sql`(${season.ordersFrom} || 'T00:00:00+05:30')::timestamptz`;
  const rows = (await db.execute(sql`
    with fam as (
      select distinct c.user_id, c.grade from ${schema.studentProfiles} c
        join ${schema.profiles} p on p.id = c.user_id
       where c.school_id = ${schoolId} and not p.is_blocked
    ), st as (
      select f.grade,
        exists (select 1 from ${schema.orders} o where o.user_id = f.user_id
                 and o.status <> 'cancelled' and o.placed_at >= ${from}) as ordered,
        exists (select 1 from ${schema.preorders} r join ${schema.booklists} b on b.id = r.booklist_id
                 where r.user_id = f.user_id and b.school_id = ${schoolId}
                   and r.status in ('open', 'notified')) as preordered
        from fam f
    )
    select grade, count(*)::int as families,
           count(*) filter (where ordered)::int as ordered,
           count(*) filter (where not ordered and preordered)::int as preordered,
           count(*) filter (where not ordered and not preordered)::int as waiting
      from st group by grade order by grade nulls last`)) as unknown as {
    grade: number | null;
    families: number;
    ordered: number;
    preordered: number;
    waiting: number;
  }[];
  const out = rows.map((r) => ({
    grade: r.grade === null ? null : Number(r.grade),
    families: r.families,
    ordered: r.ordered,
    preordered: r.preordered,
    waiting: r.waiting,
  }));
  const totals = out.reduce(
    (a, r) => ({
      families: a.families + r.families,
      ordered: a.ordered + r.ordered,
      preordered: a.preordered + r.preordered,
      waiting: a.waiting + r.waiting,
    }),
    { families: 0, ordered: 0, preordered: 0, waiting: 0 },
  );
  return { schoolId, ordersFrom: season.ordersFrom, rows: out, totals };
}
