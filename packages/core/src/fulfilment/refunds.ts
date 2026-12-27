import { approvalLimits, overLimit, requestApproval } from '../admin/approval-base';
import { refundToCredit } from '../credits';
import { type Database, schema, sql, writeAudit } from '@gk/db';
import { reverseRefundPoints } from '../growth/loyalty';
import { logger } from '@gk/logger';
import { DomainError } from '../errors';
import { enqueueNotices } from '../notifications/enqueue';
import type { FulfilmentDeps, FxContext } from './context';
import type { OrderRow } from './transition';

/**
 * Refunds (PLAN §D.5: `pending → processing → processed | failed`, failed ones retried by the
 * `refund-retry` job). Rows are created inside the business transaction; the provider call
 * happens after commit with an idempotency key, so a retry never refunds twice (DECISIONS D-070).
 */
export interface NewRefund {
  order: OrderRow;
  shipmentId?: string | null;
  returnId?: string | null;
  amountPaise: number;
  reason: string;
}

const MAX_ATTEMPTS = 8;
/** Backoff after a failed attempt: 5 min, 15 min, 45 min … capped at 12 h. */
const backoffMs = (attempts: number) =>
  Math.min(5 * 60_000 * 3 ** Math.max(0, attempts - 1), 12 * 3_600_000);

/**
 * Queue a refund for an order. Prepaid orders refund the captured payment (capped at what is
 * left of it); COD orders were paid in cash, so a refund is only recorded once the goods were
 * paid for (`collected`), as a manual refund an admin pays out (D-070). Returns the refund id,
 * or null when there is nothing to refund.
 */
export async function createRefund(
  fx: FxContext,
  r: NewRefund,
  opts: { codCollected?: boolean } = {},
): Promise<string | null> {
  if (r.amountPaise <= 0) return null;
  const createdBy = fx.actor.kind === 'user' ? fx.actor.user.userId : null;
  // Paid partly or fully with a gift card / credit note (D-158): that part goes back onto it first.
  const credited = await refundToCredit(fx.tx, {
    orderId: r.order.id,
    amountPaise: r.amountPaise,
    reason: r.reason,
    shipmentId: r.shipmentId ?? null,
    returnId: r.returnId ?? null,
    createdBy,
  });
  if (credited) {
    await auditRefund(fx, credited.refundId, { ...r, amountPaise: credited.amountPaise }, 'credit');
    const rest = r.amountPaise - credited.amountPaise;
    if (rest <= 0) return credited.refundId;
    return (await createRefund(fx, { ...r, amountPaise: rest }, opts)) ?? credited.refundId;
  }
  // Paid online through a payment link (D-156): refund that payment through the provider.
  const paidOnline =
    r.order.paymentMode === 'pay_at_store' &&
    (
      (await fx.tx.execute(sql`
        select 1 from ${schema.payments} where order_id = ${r.order.id}
           and provider <> 'store' and status in ('captured', 'partially_refunded') limit 1`)) as unknown as unknown[]
    ).length > 0;
  const offline =
    r.order.paymentMode === 'cod' ||
    r.order.paymentMode === 'pay_at_store' ||
    r.order.paymentMode === 'on_account';
  if (!paidOnline && offline) {
    // Cash / UPI / bank transfer taken by us (D-180 for on-account orders): pay back by hand,
    // and only if it was collected.
    const collected =
      opts.codCollected ||
      (r.order.paymentMode !== 'cod' &&
        (
          (await fx.tx.execute(sql`
            select 1 from ${schema.payments} where order_id = ${r.order.id}
               and provider in ('store', 'bank') and status = 'captured' limit 1`)) as unknown as unknown[]
        ).length > 0);
    if (!collected) return null;
    const [row] = await fx.tx
      .insert(schema.refunds)
      .values({
        orderId: r.order.id,
        shipmentId: r.shipmentId ?? null,
        returnId: r.returnId ?? null,
        amountPaise: r.amountPaise,
        reason: r.reason,
        method: 'manual',
        status: 'pending',
        idempotencyKey: `manual-${crypto.randomUUID()}`,
        createdBy,
      })
      .returning({ id: schema.refunds.id });
    await auditRefund(fx, row!.id, r, 'manual');
    await holdBigRefund(fx, row!.id, r.amountPaise, r.order.orderNo, r.reason);
    return row!.id;
  }
  const [pay] = (await fx.tx.execute(sql`
    select id, amount_paise from ${schema.payments}
     where order_id = ${r.order.id} and status in ('captured', 'authorized', 'partially_refunded')
       and provider <> 'store'
     order by created_at limit 1 for update`)) as unknown as { id: string; amount_paise: number }[];
  if (!pay) return null;
  const [{ used }] = (await fx.tx.execute(sql`
    select coalesce(sum(amount_paise), 0)::int as used from ${schema.refunds}
     where payment_id = ${pay.id}`)) as unknown as [{ used: number }];
  const amount = Math.min(r.amountPaise, Number(pay.amount_paise) - Number(used));
  if (amount <= 0) return null;
  const id = crypto.randomUUID();
  await fx.tx.insert(schema.refunds).values({
    id,
    paymentId: pay.id,
    orderId: r.order.id,
    shipmentId: r.shipmentId ?? null,
    returnId: r.returnId ?? null,
    amountPaise: amount,
    reason: r.reason,
    method: 'provider',
    status: 'pending',
    idempotencyKey: `rf-${id}`.slice(0, 40),
    createdBy,
  });
  await auditRefund(fx, id, { ...r, amountPaise: amount }, 'provider');
  if (!(await holdBigRefund(fx, id, amount, r.order.orderNo, r.reason))) fx.refunds.push(id);
  return id;
}

/**
 * Refunds above the approval limit (D-193) wait for a second admin: the row is held (never sent
 * to the provider or paid out) and an approval request is opened. Store credit is never held.
 */
async function holdBigRefund(
  fx: FxContext,
  id: string,
  amountPaise: number,
  orderNo: string,
  reason: string,
): Promise<boolean> {
  const limits = await approvalLimits(fx.tx);
  if (!overLimit(amountPaise, limits.refundPaise)) return false;
  await fx.tx
    .update(schema.refunds)
    .set({ heldForApproval: true, updatedAt: fx.now })
    .where(sql`${schema.refunds.id} = ${id}`);
  const approvalId = await requestApproval(fx.tx, {
    kind: 'refund',
    entityId: id,
    summary: `Refund ₹${(amountPaise / 100).toFixed(2)} on order ${orderNo}: ${reason}`,
    amountPaise,
    requestedBy: fx.actor.kind === 'user' ? fx.actor.user.userId : null,
  });
  await fx.audit({
    action: 'refund.held',
    entityType: 'refund',
    entityId: id,
    after: { approvalId, amountPaise },
  });
  return true;
}

async function auditRefund(fx: FxContext, id: string, r: NewRefund, method: string) {
  await reverseRefundPoints(fx.tx, { id, orderId: r.order.id, amountPaise: r.amountPaise });
  await fx.audit({
    action: 'refund.create',
    entityType: 'refund',
    entityId: id,
    after: {
      orderNo: r.order.orderNo,
      amountPaise: r.amountPaise,
      method,
      reason: r.reason,
      returnId: r.returnId ?? null,
    },
  });
}

/**
 * Send one refund to the provider. Safe to call repeatedly and concurrently: the row is claimed
 * with SKIP LOCKED and the provider deduplicates on the idempotency key.
 */
export async function processRefund(
  deps: FulfilmentDeps,
  refundId: string,
  opts: { now?: Date } = {},
): Promise<'processed' | 'pending' | 'failed' | 'skipped'> {
  const now = opts.now ?? new Date();
  const claimed = await deps.db.transaction(async (tx) => {
    const rows = (await tx.execute(sql`
      select r.id, r.amount_paise, r.idempotency_key, r.attempts, r.order_id, p.provider_payment_id
        from ${schema.refunds} r join ${schema.payments} p on p.id = r.payment_id
       where r.id = ${refundId} and r.method = 'provider' and not r.held_for_approval
         and (r.status in ('pending', 'failed')
              or (r.status = 'processing' and r.updated_at < ${new Date(now.getTime() - 15 * 60_000).toISOString()}::timestamptz))
       for update of r skip locked`)) as unknown as {
      id: string;
      amount_paise: number;
      idempotency_key: string;
      attempts: number;
      order_id: string;
      provider_payment_id: string | null;
    }[];
    const r = rows[0];
    if (!r) return null;
    await tx
      .update(schema.refunds)
      .set({ status: 'processing', attempts: Number(r.attempts) + 1, updatedAt: now })
      .where(sql`${schema.refunds.id} = ${r.id}`);
    return r;
  });
  if (!claimed) return 'skipped';
  let outcome: 'processed' | 'pending' | 'failed';
  let providerRefundId: string | null = null;
  let error: string | null = null;
  try {
    if (!claimed.provider_payment_id) throw new Error('payment has no provider payment id');
    const res = await deps.payments.refund({
      paymentId: claimed.provider_payment_id,
      amountPaise: Number(claimed.amount_paise),
      idempotencyKey: claimed.idempotency_key,
      notes: { refundId: claimed.id },
    });
    providerRefundId = res.id;
    outcome = res.status === 'failed' ? 'failed' : res.status;
  } catch (e) {
    outcome = 'failed';
    error = e instanceof Error ? e.message : String(e);
    logger.warn({ err: e, refundId }, 'refund attempt failed');
  }
  const attempts = Number(claimed.attempts) + 1;
  await deps.db.transaction(async (tx) => {
    await tx
      .update(schema.refunds)
      .set({
        status: outcome === 'pending' ? 'processing' : outcome,
        providerRefundId: providerRefundId ?? undefined,
        lastError: error,
        processedAt: outcome === 'processed' ? now : null,
        nextAttemptAt:
          outcome === 'failed' && attempts < MAX_ATTEMPTS
            ? new Date(now.getTime() + backoffMs(attempts))
            : null,
        updatedAt: now,
      })
      .where(sql`${schema.refunds.id} = ${claimed.id}`);
    await writeAudit(tx, {
      actorType: 'system',
      action: `refund.${outcome}`,
      entityType: 'refund',
      entityId: claimed.id,
      after: { providerRefundId, error, attempts },
    });
    if (outcome === 'processed') await settleRefund(tx, claimed.id);
  });
  return outcome;
}

type Executor = Parameters<Parameters<Database['transaction']>[0]>[0];

/** After a refund is processed: payment status, the return's status and a customer notice. */
async function settleRefund(tx: Executor, refundId: string) {
  const [r] = await tx
    .select()
    .from(schema.refunds)
    .where(sql`${schema.refunds.id} = ${refundId}`);
  if (!r) return;
  if (r.paymentId) {
    await tx.execute(sql`
      update ${schema.payments} p set
        status = case when (select coalesce(sum(amount_paise), 0) from ${schema.refunds}
                             where payment_id = p.id and status = 'processed') >= p.amount_paise
                      then 'refunded'::payment_status else 'partially_refunded'::payment_status end,
        updated_at = now()
       where p.id = ${r.paymentId}`);
  }
  if (r.returnId) await settleReturn(tx, r.returnId);
  const [o] = await tx
    .select({
      userId: schema.orders.userId,
      orderNo: schema.orders.orderNo,
      address: schema.orders.addressSnapshot,
    })
    .from(schema.orders)
    .where(sql`${schema.orders.id} = ${r.orderId}`);
  if (o)
    await enqueueNotices(tx, [
      {
        userId: o.userId,
        templateKey: 'refund.processed',
        payload: { orderNo: o.orderNo, refundId: r.id, amountPaise: r.amountPaise },
        phone: (o.address as { phone?: string } | null)?.phone,
      },
    ]);
}

/** A return is `refunded` once its goods are in (or never left) and its refunds are all paid. */
export async function settleReturn(tx: Executor, returnId: string) {
  await tx.execute(sql`
    update ${schema.returns} rt set status = 'refunded', updated_at = now()
     where rt.id = ${returnId} and rt.status = 'received' and rt.refund_paise > 0
       and exists (select 1 from ${schema.refunds} f where f.return_id = rt.id)
       and not exists (select 1 from ${schema.refunds} f where f.return_id = rt.id and f.status <> 'processed')`);
}

/** Admin: record that a manual (COD) refund was paid out. */
export async function markManualRefundPaid(
  fx: FxContext,
  refundId: string,
  note: string,
): Promise<void> {
  const [r] = await fx.tx
    .select()
    .from(schema.refunds)
    .where(sql`${schema.refunds.id} = ${refundId}`)
    .for('update');
  if (!r || r.method !== 'manual')
    throw new DomainError('not_found', 'manual refund not found', 404);
  if (r.status === 'processed') return;
  if (r.heldForApproval)
    throw new DomainError(
      'conflict',
      'this refund is waiting for a second admin to approve it',
      409,
    );
  await fx.tx
    .update(schema.refunds)
    .set({ status: 'processed', processedAt: fx.now, lastError: null, updatedAt: fx.now })
    .where(sql`${schema.refunds.id} = ${refundId}`);
  await fx.audit({
    action: 'refund.manual_paid',
    entityType: 'refund',
    entityId: refundId,
    before: { status: r.status },
    after: { status: 'processed', note },
  });
  await settleRefund(fx.tx, refundId);
}

/** Job: retry failed/pending provider refunds whose backoff has passed. */
export async function retryRefunds(
  deps: FulfilmentDeps,
  opts: { now?: Date; limit?: number } = {},
): Promise<{ tried: number; processed: number }> {
  const now = opts.now ?? new Date();
  const due = (await deps.db.execute(sql`
    select id from ${schema.refunds}
     where method = 'provider' and attempts < ${MAX_ATTEMPTS} and not held_for_approval
       and ((status in ('pending', 'failed') and coalesce(next_attempt_at, created_at) <= ${now.toISOString()}::timestamptz)
            or (status = 'processing' and updated_at < ${new Date(now.getTime() - 15 * 60_000).toISOString()}::timestamptz))
     order by created_at limit ${opts.limit ?? 50}`)) as unknown as { id: string }[];
  let processed = 0;
  for (const r of due)
    if ((await processRefund(deps, r.id, { now })) === 'processed') processed += 1;
  return { tried: due.length, processed };
}
