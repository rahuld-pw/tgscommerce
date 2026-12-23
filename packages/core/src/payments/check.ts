import { type Database, schema, sql } from '@gk/db';
import type { PaymentProvider, ProviderPaymentRecord, ProviderRefundRecord } from '@gk/payments';
import { type AdminContext, adminTx } from '../admin/tx';
import { creditBalanceMismatches } from '../credits';
import { notFound } from '../errors';
import { textArray } from '../sql';
import { addDaysIst, istMidnight, istParts } from '../time';

/**
 * Daily payment check (DECISIONS D-161). For one IST day it compares our payments and refunds
 * with what the payment provider recorded, and checks our own records add up: every prepaid
 * order paid in full, no captured payment without an order, no refund stuck or larger than its
 * payment, gift-card balances matching their moves. Read-only apart from its own result row:
 * it flags, people fix.
 */
export type PaymentIssueKind =
  | 'missing_here'
  | 'missing_at_provider'
  | 'amount_mismatch'
  | 'status_mismatch'
  | 'refund_missing_here'
  | 'refund_missing_at_provider'
  | 'refund_amount'
  | 'refund_status'
  | 'order_total'
  | 'no_order'
  | 'refund_stuck'
  | 'over_refunded'
  | 'credit_balance';

export interface PaymentIssue {
  kind: PaymentIssueKind;
  /** Provider payment/refund id, or our order/credit id. */
  ref: string;
  orderNo?: string | null;
  ourPaise?: number | null;
  theirPaise?: number | null;
  note?: string;
}

export interface PaymentCheckSummary {
  ourCapturedCount: number;
  ourCapturedPaise: number;
  ourRefundedPaise: number;
  theirCapturedCount: number | null;
  theirCapturedPaise: number | null;
  theirRefundedPaise: number | null;
}

export interface PaymentCheckRow {
  id: string;
  checkDate: string;
  status: 'running' | 'ok' | 'issues' | 'failed';
  provider: string | null;
  providerChecked: boolean;
  summary: PaymentCheckSummary | Record<string, never>;
  issues: PaymentIssue[];
  issueCount: number;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
}

/**
 * Our statuses that mean "paid": orders are placed on `authorized` (Razorpay captures
 * automatically and the captured webhook follows), so it counts as paid on our side. Whether
 * the money was really taken is the provider's status.
 */
const CAPTURED = new Set(['authorized', 'captured', 'refunded', 'partially_refunded']);
/** Provider rows are read this much either side of the day, for payments made near midnight. */
const EDGE_MS = 60 * 60_000;
const HOUR_MS = 60 * 60_000;

/** Yesterday in IST: what the morning job checks. */
export const yesterdayIst = (now: Date) => addDaysIst(istParts(now).date, -1);

interface OurPayment {
  id: string;
  provider_payment_id: string;
  status: string;
  amount: number;
  order_id: string | null;
  order_no: string | null;
  at: Date | string;
}
interface OurRefund {
  id: string;
  provider_refund_id: string | null;
  status: string;
  amount: number;
  order_no: string | null;
  created_at: Date | string;
}

/** The comparison itself: pure, so it is tested without a provider or database. */
export function comparePayments(input: {
  ours: readonly OurPayment[];
  oursById: ReadonlyMap<string, OurPayment>;
  theirs: readonly ProviderPaymentRecord[];
  /** Provider rows created on the day itself (the edges are only for lookups). */
  inDay: (d: Date) => boolean;
  ourRefunds: readonly OurRefund[];
  ourRefundsById: ReadonlyMap<string, OurRefund>;
  theirRefunds: readonly ProviderRefundRecord[];
}): PaymentIssue[] {
  const issues: PaymentIssue[] = [];
  const theirs = new Map(input.theirs.map((p) => [p.id, p]));
  const flagged = new Set<string>();
  for (const o of input.ours) {
    if (!CAPTURED.has(o.status)) continue;
    const t = theirs.get(o.provider_payment_id);
    const base = { ref: o.provider_payment_id, orderNo: o.order_no, ourPaise: Number(o.amount) };
    if (!t) {
      issues.push({ kind: 'missing_at_provider', ...base, theirPaise: null });
      flagged.add(o.provider_payment_id);
      continue;
    }
    if (t.status !== 'captured' && t.status !== 'refunded') {
      issues.push({ kind: 'status_mismatch', ...base, theirPaise: t.amountPaise, note: t.status });
      flagged.add(o.provider_payment_id);
    } else if (t.amountPaise !== Number(o.amount)) {
      issues.push({ kind: 'amount_mismatch', ...base, theirPaise: t.amountPaise });
      flagged.add(o.provider_payment_id);
    }
  }
  for (const t of input.theirs) {
    if (!input.inDay(t.createdAt) || flagged.has(t.id)) continue;
    if (t.status !== 'captured' && t.status !== 'refunded') continue;
    const o = input.oursById.get(t.id);
    if (!o)
      issues.push({ kind: 'missing_here', ref: t.id, ourPaise: null, theirPaise: t.amountPaise });
    else if (!CAPTURED.has(o.status))
      issues.push({
        kind: 'status_mismatch',
        ref: t.id,
        orderNo: o.order_no,
        ourPaise: Number(o.amount),
        theirPaise: t.amountPaise,
        note: `ours ${o.status}`,
      });
  }

  const theirRefunds = new Map(input.theirRefunds.map((r) => [r.id, r]));
  for (const t of input.theirRefunds) {
    if (!input.inDay(t.createdAt)) continue;
    const o = input.ourRefundsById.get(t.id);
    if (!o) {
      issues.push({
        kind: 'refund_missing_here',
        ref: t.id,
        theirPaise: t.amountPaise,
        ourPaise: null,
      });
      continue;
    }
    const base = {
      ref: t.id,
      orderNo: o.order_no,
      ourPaise: Number(o.amount),
      theirPaise: t.amountPaise,
    };
    if (Number(o.amount) !== t.amountPaise) issues.push({ kind: 'refund_amount', ...base });
    else if (
      (t.status === 'processed' && o.status !== 'processed') ||
      (t.status === 'failed' && o.status === 'processed')
    )
      issues.push({ kind: 'refund_status', ...base, note: `theirs ${t.status}, ours ${o.status}` });
  }
  for (const o of input.ourRefunds) {
    if (!o.provider_refund_id || o.status !== 'processed') continue;
    if (!theirRefunds.has(o.provider_refund_id))
      issues.push({
        kind: 'refund_missing_at_provider',
        ref: o.provider_refund_id,
        orderNo: o.order_no,
        ourPaise: Number(o.amount),
        theirPaise: null,
      });
  }
  return issues;
}

/** Run the check for one IST day and store the result. */
export async function runPaymentCheck(
  db: Database,
  opts: { provider: PaymentProvider; date?: string; now?: Date; triggeredBy?: string | null },
): Promise<PaymentCheckRow> {
  const now = opts.now ?? new Date();
  const date = opts.date ?? yesterdayIst(now);
  const start = istMidnight(date);
  const end = istMidnight(addDaysIst(date, 1));
  const startIso = start.toISOString();
  const endIso = end.toISOString();
  const p = opts.provider;
  const canList = !!(p.listPayments && p.listRefunds);
  const [row] = await db
    .insert(schema.paymentChecks)
    .values({
      checkDate: date,
      provider: p.name,
      providerChecked: canList,
      triggeredBy: opts.triggeredBy ?? null,
    })
    .returning({ id: schema.paymentChecks.id });
  const id = row!.id;
  try {
    const issues: PaymentIssue[] = [];
    const ours = (await db.execute(sql`
      select p.id, p.provider_payment_id, p.status::text as status, p.amount_paise::int as amount,
             p.order_id, o.order_no, coalesce(p.captured_at, p.created_at) as at
        from ${schema.payments} p left join ${schema.orders} o on o.id = p.order_id
       where p.provider = ${p.name} and p.provider_payment_id is not null
         and coalesce(p.captured_at, p.created_at) >= ${startIso} and coalesce(p.captured_at, p.created_at) < ${endIso}`)) as unknown as OurPayment[];
    const ourRefunds = (await db.execute(sql`
      select r.id, r.provider_refund_id, r.status::text as status, r.amount_paise::int as amount,
             o.order_no, r.created_at
        from ${schema.refunds} r join ${schema.orders} o on o.id = r.order_id
       where r.method = 'provider' and r.created_at >= ${startIso} and r.created_at < ${endIso}`)) as unknown as OurRefund[];

    const summary: PaymentCheckSummary = {
      ourCapturedCount: ours.filter((o) => CAPTURED.has(o.status)).length,
      ourCapturedPaise: ours
        .filter((o) => CAPTURED.has(o.status))
        .reduce((n, o) => n + Number(o.amount), 0),
      ourRefundedPaise: ourRefunds
        .filter((r) => r.status === 'processed')
        .reduce((n, r) => n + Number(r.amount), 0),
      theirCapturedCount: null,
      theirCapturedPaise: null,
      theirRefundedPaise: null,
    };

    if (canList) {
      const range = {
        from: new Date(start.getTime() - EDGE_MS),
        to: new Date(end.getTime() + EDGE_MS),
      };
      const [theirs, theirRefunds] = await Promise.all([
        p.listPayments!(range),
        p.listRefunds!(range),
      ]);
      const inDay = (d: Date) => d >= start && d < end;
      // Look ours up by id without the day window: a payment can be recorded just after midnight.
      const ids = [...new Set(theirs.map((t) => t.id))];
      const rids = [...new Set(theirRefunds.map((t) => t.id))];
      const byId = ids.length
        ? ((await db.execute(sql`
            select p.id, p.provider_payment_id, p.status::text as status,
                   p.amount_paise::int as amount, p.order_id, o.order_no, p.created_at as at
              from ${schema.payments} p left join ${schema.orders} o on o.id = p.order_id
             where p.provider_payment_id = any(${textArray(ids)})`)) as unknown as OurPayment[])
        : [];
      const rById = rids.length
        ? ((await db.execute(sql`
            select r.id, r.provider_refund_id, r.status::text as status,
                   r.amount_paise::int as amount, o.order_no, r.created_at
              from ${schema.refunds} r join ${schema.orders} o on o.id = r.order_id
             where r.provider_refund_id = any(${textArray(rids)})`)) as unknown as OurRefund[])
        : [];
      issues.push(
        ...comparePayments({
          ours,
          oursById: new Map(byId.map((o) => [o.provider_payment_id, o])),
          theirs,
          inDay,
          ourRefunds,
          ourRefundsById: new Map(rById.map((r) => [r.provider_refund_id!, r])),
          theirRefunds,
        }),
      );
      const dayTheirs = theirs.filter(
        (t) => inDay(t.createdAt) && (t.status === 'captured' || t.status === 'refunded'),
      );
      summary.theirCapturedCount = dayTheirs.length;
      summary.theirCapturedPaise = dayTheirs.reduce((n, t) => n + t.amountPaise, 0);
      summary.theirRefundedPaise = theirRefunds
        .filter((r) => inDay(r.createdAt) && r.status === 'processed')
        .reduce((n, r) => n + r.amountPaise, 0);
    }

    // ---- our own records add up
    const unpaid = (await db.execute(sql`
      select o.id, o.order_no, (o.total_paise - cs.credit_paise)::int as due,
             coalesce(sum(p.amount_paise) filter (
               where p.status in ('authorized', 'captured', 'refunded', 'partially_refunded')), 0)::int as paid
        from ${schema.orders} o
        join ${schema.checkoutSessions} cs on cs.id = o.checkout_session_id
        left join ${schema.payments} p on p.checkout_session_id = cs.id
       where o.payment_mode = 'prepaid' and o.placed_at >= ${startIso} and o.placed_at < ${endIso}
       group by o.id, o.order_no, o.total_paise, cs.credit_paise
      having (o.total_paise - cs.credit_paise) <> coalesce(sum(p.amount_paise) filter (
               where p.status in ('authorized', 'captured', 'refunded', 'partially_refunded')), 0)`)) as unknown as {
      id: string;
      order_no: string;
      due: number;
      paid: number;
    }[];
    for (const u of unpaid)
      issues.push({
        kind: 'order_total',
        ref: u.id,
        orderNo: u.order_no,
        ourPaise: Number(u.due),
        theirPaise: Number(u.paid),
      });

    const cutoff = new Date(now.getTime() - HOUR_MS);
    for (const o of ours)
      if (
        (o.status === 'captured' || o.status === 'authorized') &&
        !o.order_id &&
        new Date(o.at) < cutoff
      )
        issues.push({
          kind: 'no_order',
          ref: o.provider_payment_id,
          ourPaise: Number(o.amount),
        });

    const stuck = (await db.execute(sql`
      select r.id, o.order_no, r.amount_paise::int as amount, r.status::text as status, r.last_error
        from ${schema.refunds} r join ${schema.orders} o on o.id = r.order_id
       where r.method = 'provider' and r.created_at >= ${startIso} and r.created_at < ${endIso}
         and r.status in ('pending', 'processing', 'failed')
         and r.created_at < ${new Date(now.getTime() - 24 * HOUR_MS).toISOString()}`)) as unknown as {
      id: string;
      order_no: string;
      amount: number;
      status: string;
      last_error: string | null;
    }[];
    for (const r of stuck)
      issues.push({
        kind: 'refund_stuck',
        ref: r.id,
        orderNo: r.order_no,
        ourPaise: Number(r.amount),
        note: r.status + (r.last_error ? `: ${r.last_error.slice(0, 120)}` : ''),
      });

    const over = (await db.execute(sql`
      select p.provider_payment_id as ref, o.order_no, p.amount_paise::int as paid,
             sum(r.amount_paise)::int as refunded
        from ${schema.payments} p
        join ${schema.refunds} r on r.payment_id = p.id and r.status <> 'failed'
        left join ${schema.orders} o on o.id = p.order_id
       where coalesce(p.captured_at, p.created_at) >= ${startIso} and coalesce(p.captured_at, p.created_at) < ${endIso}
          or r.created_at >= ${startIso} and r.created_at < ${endIso}
       group by p.id, p.provider_payment_id, o.order_no, p.amount_paise
      having sum(r.amount_paise) > p.amount_paise`)) as unknown as {
      ref: string;
      order_no: string | null;
      paid: number;
      refunded: number;
    }[];
    for (const r of over)
      issues.push({
        kind: 'over_refunded',
        ref: r.ref,
        orderNo: r.order_no,
        ourPaise: Number(r.refunded),
        theirPaise: Number(r.paid),
      });

    for (const c of await creditBalanceMismatches(db))
      issues.push({ kind: 'credit_balance', ref: c });

    const [done] = await db
      .update(schema.paymentChecks)
      .set({
        status: issues.length ? 'issues' : 'ok',
        summary,
        issues,
        issueCount: issues.length,
        finishedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(sql`${schema.paymentChecks.id} = ${id}`)
      .returning();
    return toRow(done!);
  } catch (e) {
    const [failed] = await db
      .update(schema.paymentChecks)
      .set({
        status: 'failed',
        error: errorText(e),
        finishedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(sql`${schema.paymentChecks.id} = ${id}`)
      .returning();
    return toRow(failed!);
  }
}

function toRow(r: typeof schema.paymentChecks.$inferSelect): PaymentCheckRow {
  return {
    id: r.id,
    checkDate: r.checkDate,
    status: r.status as PaymentCheckRow['status'],
    provider: r.provider,
    providerChecked: r.providerChecked,
    summary: r.summary as PaymentCheckRow['summary'],
    issues: r.issues as PaymentIssue[],
    issueCount: r.issueCount,
    error: r.error,
    createdAt: r.createdAt.toISOString(),
    finishedAt: r.finishedAt?.toISOString() ?? null,
  };
}

/** Recent runs, newest first (admins). */
export async function listPaymentChecks(
  ctx: AdminContext,
  opts: { limit?: number } = {},
): Promise<PaymentCheckRow[]> {
  return adminTx(ctx, 'payments.check', async (tx) => {
    const rows = await tx
      .select()
      .from(schema.paymentChecks)
      .orderBy(sql`${schema.paymentChecks.createdAt} desc`)
      .limit(Math.min(opts.limit ?? 30, 100));
    return rows.map(toRow);
  });
}

export async function getPaymentCheck(ctx: AdminContext, id: string): Promise<PaymentCheckRow> {
  return adminTx(ctx, 'payments.check', async (tx) => {
    const [r] = await tx
      .select()
      .from(schema.paymentChecks)
      .where(sql`${schema.paymentChecks.id} = ${id}`);
    if (!r) throw notFound('payment check');
    return toRow(r);
  });
}

/** The cause of a failed query is the useful part (Drizzle wraps it as "Failed query: …"). */
function errorText(e: unknown): string {
  const err = e as Error & { cause?: Error };
  const msg = err.cause?.message ?? err.message ?? 'check failed';
  return msg.slice(0, 500);
}
