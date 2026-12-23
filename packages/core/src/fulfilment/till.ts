import { type Executor, schema, sql, writeAudit } from '@gk/db';
import { exchangeTakings } from './exchanges';
import type { AdminContext } from '../admin/tx';
import { assertCan } from '../authz';
import { DomainError, invalid, notFound } from '../errors';
import { assertAtLocation, canAtLocation } from '../inventory/ledger';
import { addDaysIst, istMidnight, istParts } from '../time';

/**
 * End-of-day till close (DECISIONS D-162). At closing, staff count the cash taken and enter the
 * UPI total from the bank app. Expected amounts come from what the system recorded that IST day:
 * - desk payments (`payments.provider = 'store'`, cash or UPI) collected at this store;
 * - cash on delivery the store's own agents collected (delivered own-delivery COD shipments from
 *   this store, kept items only). Courier COD is paid by the courier company, so it is not here.
 */
export type TillStatus = 'balanced' | 'short' | 'over';

export interface TillExpected {
  cashPaise: number;
  upiPaise: number;
  codPaise: number;
  deskPayments: number;
  codDeliveries: number;
  /** Size-exchange differences collected at the desk (included in cash/UPI, D-167). */
  exchangeCollections: number;
}

export interface TillClose {
  id: string;
  locationId: string;
  businessDate: string;
  expectedCashPaise: number;
  expectedCodPaise: number;
  expectedUpiPaise: number;
  countedCashPaise: number;
  countedUpiPaise: number;
  cashDiffPaise: number;
  upiDiffPaise: number;
  status: TillStatus;
  note: string | null;
  closedAt: string;
  closedByName: string | null;
  reviewedAt: string | null;
  reviewedByName: string | null;
  reviewNote: string | null;
}

/** How many days back a till can still be closed. */
export const TILL_BACKDATE_DAYS = 7;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** What the system recorded for one store on one IST day. */
export async function tillExpected(
  db: Executor,
  locationId: string,
  date: string,
): Promise<TillExpected> {
  const from = istMidnight(date).toISOString();
  const to = istMidnight(addDaysIst(date, 1)).toISOString();
  const [desk] = (await db.execute(sql`
    select coalesce(sum(p.amount_paise) filter (where p.method = 'cash'), 0)::int as cash,
           coalesce(sum(p.amount_paise) filter (where p.method = 'upi'), 0)::int as upi,
           count(*)::int as n
      from ${schema.payments} p
     where p.provider = 'store' and p.status = 'captured'
       and p.raw->>'locationId' = ${locationId}
       and p.captured_at >= ${from} and p.captured_at < ${to}`)) as unknown as {
    cash: number;
    upi: number;
    n: number;
  }[];
  const [cod] = (await db.execute(sql`
    with done as (
      select s.id from ${schema.shipments} s
        join ${schema.orders} o on o.id = s.order_id
       where s.location_id = ${locationId} and s.mode = 'own_delivery'
         and o.payment_mode = 'cod' and s.status = 'delivered'
         and exists (select 1 from ${schema.shipmentEvents} e
                      where e.shipment_id = s.id and e.to_status = 'delivered'
                        and e.created_at >= ${from} and e.created_at < ${to})
    ), kept as (
      select distinct d.id as shipment_id, oi.id, oi.line_total_paise + oi.shipping_alloc_paise as v
        from done d
        join ${schema.shipmentItems} si on si.shipment_id = d.id
        join ${schema.orderItems} oi on oi.id = si.order_item_id
       where si.open_box_result is distinct from 'rejected'
    )
    select coalesce((select sum(v) from kept), 0)::int as paise,
           (select count(*) from done)::int as n`)) as unknown as { paise: number; n: number }[];
  const ex = await exchangeTakings(db, locationId, from, to);
  return {
    cashPaise: Number(desk?.cash ?? 0) + ex.cash,
    upiPaise: Number(desk?.upi ?? 0) + ex.upi,
    codPaise: Number(cod?.paise ?? 0),
    deskPayments: Number(desk?.n ?? 0),
    codDeliveries: Number(cod?.n ?? 0),
    exchangeCollections: ex.n,
  };
}

const closeSelect = (where: ReturnType<typeof sql>) => sql`
  select tc.*, cb.full_name as closed_by_name, rb.full_name as reviewed_by_name
    from ${schema.tillCloses} tc
    left join ${schema.profiles} cb on cb.id = tc.closed_by
    left join ${schema.profiles} rb on rb.id = tc.reviewed_by
   where ${where}`;

type CloseRow = Record<string, unknown>;
const iso = (v: unknown) => (v == null ? null : new Date(v as string).toISOString());
function toClose(r: CloseRow): TillClose {
  return {
    id: r.id as string,
    locationId: r.location_id as string,
    businessDate: String(r.business_date).slice(0, 10),
    expectedCashPaise: Number(r.expected_cash_paise),
    expectedCodPaise: Number(r.expected_cod_paise),
    expectedUpiPaise: Number(r.expected_upi_paise),
    countedCashPaise: Number(r.counted_cash_paise),
    countedUpiPaise: Number(r.counted_upi_paise),
    cashDiffPaise: Number(r.cash_diff_paise),
    upiDiffPaise: Number(r.upi_diff_paise),
    status: r.status as TillStatus,
    note: (r.note as string | null) ?? null,
    closedAt: iso(r.closed_at)!,
    closedByName: (r.closed_by_name as string | null) ?? null,
    reviewedAt: iso(r.reviewed_at),
    reviewedByName: (r.reviewed_by_name as string | null) ?? null,
    reviewNote: (r.review_note as string | null) ?? null,
  };
}

function checkDate(date: string, now: Date): string {
  if (!DATE_RE.test(date)) throw invalid('choose a valid date');
  const today = istParts(now).date;
  if (date > today) throw invalid('a day that has not happened yet cannot be closed');
  if (date < addDaysIst(today, -TILL_BACKDATE_DAYS))
    throw invalid(`only the last ${TILL_BACKDATE_DAYS} days can be closed`);
  return date;
}

/** The store's day: expected amounts and the close, if done (staff of the store). */
export async function tillDay(
  ctx: AdminContext,
  locationId: string,
  opts: { date?: string; now?: Date } = {},
): Promise<{
  date: string;
  expected: TillExpected;
  close: TillClose | null;
  canRedo: boolean;
  recent: TillClose[];
}> {
  assertAtLocation(ctx.actor, locationId, 'staff');
  const now = opts.now ?? new Date();
  const date = opts.date ? checkDate(opts.date, now) : istParts(now).date;
  const expected = await tillExpected(ctx.db, locationId, date);
  const rows = (await ctx.db.execute(
    closeSelect(sql`tc.location_id = ${locationId} order by tc.business_date desc limit 14`),
  )) as unknown as CloseRow[];
  const recent = rows.map(toClose);
  return {
    date,
    expected,
    close: recent.find((c) => c.businessDate === date) ?? null,
    canRedo: canAtLocation(ctx.actor, locationId, 'manager'),
    recent,
  };
}

/** Status from the two differences: any shortfall is `short`. */
export function tillStatus(cashDiff: number, upiDiff: number): TillStatus {
  if (cashDiff < 0 || upiDiff < 0) return 'short';
  if (cashDiff > 0 || upiDiff > 0) return 'over';
  return 'balanced';
}

/**
 * Close the till for a day. Expected amounts are computed now, inside the transaction. A day is
 * closed once by staff; closing it again (a recount) needs the store manager or an admin.
 */
export async function closeTill(
  ctx: AdminContext,
  input: {
    locationId: string;
    date?: string;
    countedCashPaise: number;
    countedUpiPaise: number;
    note?: string | null;
    now?: Date;
  },
): Promise<TillClose> {
  const { locationId } = input;
  assertAtLocation(ctx.actor, locationId, 'staff');
  const now = input.now ?? new Date();
  const date = input.date ? checkDate(input.date, now) : istParts(now).date;
  for (const v of [input.countedCashPaise, input.countedUpiPaise])
    if (!Number.isInteger(v) || v < 0 || v > 1_000_000_000)
      throw invalid('enter the amounts counted (₹0 or more)');
  const note = input.note?.trim().slice(0, 500) || null;
  const id = await ctx.db.transaction(async (tx) => {
    // One close at a time per store and day.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`till:${locationId}:${date}`}))`);
    const [before] = await tx
      .select()
      .from(schema.tillCloses)
      .where(
        sql`${schema.tillCloses.locationId} = ${locationId} and ${schema.tillCloses.businessDate} = ${date}`,
      );
    if (before && !canAtLocation(ctx.actor, locationId, 'manager'))
      throw new DomainError(
        'already_closed',
        'this day is already closed; ask the store manager to recount',
        409,
      );
    const e = await tillExpected(tx, locationId, date);
    const cashDiff = input.countedCashPaise - (e.cashPaise + e.codPaise);
    const upiDiff = input.countedUpiPaise - e.upiPaise;
    const status = tillStatus(cashDiff, upiDiff);
    if (status !== 'balanced' && !note)
      throw invalid('the till does not balance: say what happened in the note');
    const values = {
      expectedCashPaise: e.cashPaise,
      expectedCodPaise: e.codPaise,
      expectedUpiPaise: e.upiPaise,
      countedCashPaise: input.countedCashPaise,
      countedUpiPaise: input.countedUpiPaise,
      cashDiffPaise: cashDiff,
      upiDiffPaise: upiDiff,
      status,
      note,
      closedBy: ctx.actor.userId,
      closedAt: now,
      // A recount needs a fresh look.
      reviewedBy: null,
      reviewedAt: null,
      reviewNote: null,
      updatedAt: now,
    };
    const [row] = before
      ? await tx
          .update(schema.tillCloses)
          .set(values)
          .where(sql`${schema.tillCloses.id} = ${before.id}`)
          .returning({ id: schema.tillCloses.id })
      : await tx
          .insert(schema.tillCloses)
          .values({ locationId, businessDate: date, ...values })
          .returning({ id: schema.tillCloses.id });
    await writeAudit(tx, {
      action: before ? 'till.recount' : 'till.close',
      entityType: 'location',
      entityId: locationId,
      actorType: 'user',
      actorId: ctx.actor.userId,
      ip: ctx.ip ?? null,
      before: before
        ? {
            date,
            countedCashPaise: before.countedCashPaise,
            countedUpiPaise: before.countedUpiPaise,
            status: before.status,
          }
        : null,
      after: {
        date,
        countedCashPaise: input.countedCashPaise,
        countedUpiPaise: input.countedUpiPaise,
        cashDiffPaise: cashDiff,
        upiDiffPaise: upiDiff,
        status,
      },
    });
    return row!.id;
  });
  const [r] = (await ctx.db.execute(closeSelect(sql`tc.id = ${id}`))) as unknown as CloseRow[];
  return toClose(r!);
}

export interface TillOverviewRow {
  locationId: string;
  locationCode: string;
  locationName: string;
  date: string;
  close: TillClose | null;
  /** No close although the system recorded takings that day. */
  missing: boolean;
  expected: TillExpected | null;
}

/** Admin view: every store × day in the range, closed or not (admins, `tills.review`). */
export async function tillOverview(
  ctx: AdminContext,
  opts: { days?: number; now?: Date; onlyProblems?: boolean } = {},
): Promise<TillOverviewRow[]> {
  assertCan(ctx.actor, 'tills.review');
  const now = opts.now ?? new Date();
  const days = Math.min(Math.max(opts.days ?? 7, 1), 31);
  const today = istParts(now).date;
  const dates = Array.from({ length: days }, (_, i) => addDaysIst(today, -i));
  const stores = (await ctx.db.execute(sql`
    select id, code, name from ${schema.locations}
     where active order by name`)) as unknown as {
    id: string;
    code: string;
    name: string;
  }[];
  const closes = (
    (await ctx.db.execute(
      closeSelect(sql`tc.business_date >= ${dates[dates.length - 1]!}`),
    )) as unknown as CloseRow[]
  ).map(toClose);
  const byKey = new Map(closes.map((c) => [`${c.locationId}|${c.businessDate}`, c]));
  const out: TillOverviewRow[] = [];
  for (const date of dates)
    for (const s of stores) {
      const close = byKey.get(`${s.id}|${date}`) ?? null;
      // Today is still open: only past days without a close count as missing.
      const expected = close ? null : await tillExpected(ctx.db, s.id, date);
      const takings = expected ? expected.cashPaise + expected.upiPaise + expected.codPaise : 0;
      const missing = !close && date < today && takings > 0;
      if (!close && !missing && date !== today) continue;
      if (opts.onlyProblems && !(missing || (close && close.status !== 'balanced'))) continue;
      out.push({
        locationId: s.id,
        locationCode: s.code,
        locationName: s.name,
        date,
        close,
        missing,
        expected,
      });
    }
  return out;
}

/** Admin marks a short or over day as looked into. */
export async function reviewTillClose(
  ctx: AdminContext,
  id: string,
  input: { note?: string | null; now?: Date },
): Promise<void> {
  assertCan(ctx.actor, 'tills.review');
  const now = input.now ?? new Date();
  const note = input.note?.trim().slice(0, 500) || null;
  await ctx.db.transaction(async (tx) => {
    const [row] = await tx
      .update(schema.tillCloses)
      .set({ reviewedBy: ctx.actor.userId, reviewedAt: now, reviewNote: note, updatedAt: now })
      .where(sql`${schema.tillCloses.id} = ${id}`)
      .returning({
        locationId: schema.tillCloses.locationId,
        date: schema.tillCloses.businessDate,
      });
    if (!row) throw notFound('till close');
    await writeAudit(tx, {
      action: 'till.review',
      entityType: 'location',
      entityId: row.locationId,
      actorType: 'user',
      actorId: ctx.actor.userId,
      ip: ctx.ip ?? null,
      after: { date: row.date, note },
    });
  });
}

/** Unchecked shortfalls in the last two weeks (dashboard notice). */
export async function unreviewedTillShortfalls(ctx: AdminContext, now = new Date()) {
  assertCan(ctx.actor, 'tills.review');
  const since = addDaysIst(istParts(now).date, -14);
  const [r] = (await ctx.db.execute(sql`
    select count(*)::int as n from ${schema.tillCloses}
     where status = 'short' and reviewed_at is null and business_date >= ${since}`)) as unknown as {
    n: number;
  }[];
  return Number(r?.n ?? 0);
}
