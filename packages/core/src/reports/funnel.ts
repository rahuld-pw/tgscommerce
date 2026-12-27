import { type Executor, schema, sql } from '@gk/db';
import { type AdminContext } from '../admin/tx';
import { assertCan } from '../authz';
import { invalid } from '../errors';
import { istParts } from '../time';
import { type DateRange, rangeBounds } from './index';

/**
 * Shopping funnel (D-192): visit → product view → add to cart → checkout → paid, counted as
 * anonymous sessions (one row per session, IST day and step), by device and school.
 */
export const FUNNEL_STEPS = ['visit', 'product', 'cart', 'checkout', 'paid'] as const;
export type FunnelStep = (typeof FUNNEL_STEPS)[number];
export const FUNNEL_DEVICES = ['phone', 'tablet', 'desktop', 'app'] as const;
export type FunnelDevice = (typeof FUNNEL_DEVICES)[number];

const BOT =
  /bot|crawl|spider|slurp|lighthouse|preview|facebookexternalhit|whatsapp|curl|wget|python-requests/i;

/** Pure: link previews, crawlers and scripts are not shoppers. */
export const isBotAgent = (ua: string | null | undefined) => !ua || BOT.test(ua);

/** Pure: device kind from a user agent. */
export function deviceOf(ua: string | null | undefined): Exclude<FunnelDevice, 'app'> {
  const u = ua ?? '';
  if (/iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(u)) return 'tablet';
  if (/Mobi|iPhone|iPod|Android/i.test(u)) return 'phone';
  return 'desktop';
}

const SESSION_RE = /^[A-Za-z0-9_-]{16,64}$/;
export const isFunnelSessionId = (v: unknown): v is string =>
  typeof v === 'string' && SESSION_RE.test(v);

/**
 * Record a step once per session and IST day. The school comes from the signed-in shopper's
 * first child; the user id itself is not stored. Never throws for bad input: it just skips.
 */
export async function recordFunnelStep(
  db: Executor,
  e: {
    sessionId: string | null | undefined;
    step: FunnelStep;
    device: FunnelDevice;
    userId?: string | null;
    now?: Date;
  },
): Promise<boolean> {
  if (!isFunnelSessionId(e.sessionId)) return false;
  if (!(FUNNEL_STEPS as readonly string[]).includes(e.step)) return false;
  if (!(FUNNEL_DEVICES as readonly string[]).includes(e.device)) return false;
  const day = istParts(e.now ?? new Date()).date;
  const school = e.userId
    ? sql`(select c.school_id from ${schema.studentProfiles} c
            where c.user_id = ${e.userId} and c.school_id is not null
            order by c.created_at limit 1)`
    : sql`null`;
  const rows = (await db.execute(sql`
    insert into ${schema.funnelEvents} (day, session_id, step, device, school_id)
    values (${day}::date, ${e.sessionId}, ${e.step}, ${e.device}, ${school})
    on conflict (day, session_id, step) do update
      set school_id = coalesce(${schema.funnelEvents.schoolId}, excluded.school_id)
    returning (xmax = 0) as inserted`)) as unknown as { inserted: boolean }[];
  return !!rows[0]?.inserted;
}

export type StepCounts = Record<FunnelStep, number>;

export interface FunnelReport {
  range: DateRange;
  steps: {
    step: FunnelStep;
    sessions: number;
    /** Share of the previous step that got here. */ fromPrev: number | null;
  }[];
  /** The step with the lowest share carried on from the step before. */
  biggestDrop: FunnelStep | null;
  byDevice: ({ device: FunnelDevice } & StepCounts)[];
  bySchool: ({ schoolId: string | null; schoolName: string | null } & StepCounts)[];
  byDay: ({ day: string } & StepCounts)[];
}

const zero = (): StepCounts => ({ visit: 0, product: 0, cart: 0, checkout: 0, paid: 0 });

function pivot<K extends string>(
  rows: { k: string | null; step: FunnelStep; n: number }[],
  key: K,
) {
  const by = new Map<string | null, StepCounts>();
  for (const r of rows) {
    const c = by.get(r.k) ?? zero();
    c[r.step] = r.n;
    by.set(r.k, c);
  }
  return [...by.entries()].map(
    ([k, c]) => ({ [key]: k, ...c }) as { [P in K]: string | null } & StepCounts,
  );
}

/**
 * Funnel for IST dates `from`..`to`. Sessions are distinct per step over the range. Filters:
 * device, school (`null` = all).
 */
export async function funnelReport(
  ctx: AdminContext,
  range: DateRange,
  filters: { device?: FunnelDevice | null; schoolId?: string | null } = {},
  db: Executor = ctx.db,
): Promise<FunnelReport> {
  assertCan(ctx.actor, 'reports.read');
  rangeBounds(range);
  if (filters.device && !(FUNNEL_DEVICES as readonly string[]).includes(filters.device))
    throw invalid('unknown device');
  const f = schema.funnelEvents;
  const where = sql`${f.day} between ${range.from}::date and ${range.to}::date
    ${filters.device ? sql`and ${f.device} = ${filters.device}` : sql``}
    ${filters.schoolId ? sql`and ${f.schoolId} = ${filters.schoolId}` : sql``}`;
  const q = async (k: ReturnType<typeof sql>) =>
    (await db.execute(sql`
      select ${k} as k, step, count(distinct session_id)::int as n
        from ${f} where ${where} group by 1, step`)) as unknown as {
      k: string | null;
      step: FunnelStep;
      n: number;
    }[];
  const [total, dev, school, day] = await Promise.all([
    q(sql`'all'`),
    q(sql`device`),
    q(sql`school_id::text`),
    q(sql`to_char(day, 'YYYY-MM-DD')`),
  ]);
  const t = pivot(total, 'k')[0] ?? { k: 'all', ...zero() };
  const steps = FUNNEL_STEPS.map((step, i) => {
    const prev = i ? t[FUNNEL_STEPS[i - 1]!] : null;
    return {
      step,
      sessions: t[step],
      fromPrev: prev === null ? null : prev ? t[step] / prev : null,
    };
  });
  const drops = steps.filter((s) => s.fromPrev !== null);
  const biggestDrop = drops.length
    ? drops.reduce((a, b) => (b.fromPrev! < a.fromPrev! ? b : a)).step
    : null;
  const schoolRows = pivot(school, 'schoolId');
  const ids = schoolRows.map((r) => r.schoolId).filter((x): x is string => !!x);
  const names = ids.length
    ? ((await db.execute(sql`
        select id::text as id, name from ${schema.schools}
         where id::text = any(${`{${ids.join(',')}}`}::text[])`)) as unknown as {
        id: string;
        name: string;
      }[])
    : [];
  const nameOf = new Map(names.map((n) => [n.id, n.name]));
  return {
    range,
    steps,
    biggestDrop,
    byDevice: pivot(dev, 'device')
      .map((r) => ({ ...r, device: r.device as FunnelDevice }))
      .sort((a, b) => b.visit - a.visit),
    bySchool: schoolRows
      .map((r) => ({ ...r, schoolName: r.schoolId ? (nameOf.get(r.schoolId) ?? null) : null }))
      .sort((a, b) => b.visit - a.visit)
      .slice(0, 20),
    byDay: pivot(day, 'day')
      .map((r) => ({ ...r, day: r.day! }))
      .sort((a, b) => a.day.localeCompare(b.day)),
  };
}
