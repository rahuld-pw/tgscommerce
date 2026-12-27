import { schema, sql } from '@gk/db';
import { DomainError, forbidden, notFound } from '../errors';
import type { FulfilmentDeps } from '../fulfilment/context';
import { processRefund } from '../fulfilment/refunds';
import { decideWriteOff } from '../inventory/write-offs';
import type { ApprovalKind } from './approval-base';
import { saveCampaign } from './pricing';
import { type AdminContext, adminTx } from './tx';

export * from './approval-base';

/**
 * Second-admin approvals (D-193): the queue, and approve / reject / cancel. Whoever asked can
 * never decide; the stored action runs as the approving admin after the decision commits.
 */
export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'cancelled' | 'failed';

export interface ApprovalRow {
  id: string;
  kind: ApprovalKind;
  entityId: string | null;
  summary: string;
  amountPaise: number | null;
  status: ApprovalStatus;
  requestedBy: string | null;
  requestedByName: string | null;
  decidedByName: string | null;
  decidedAt: string | null;
  note: string | null;
  resultId: string | null;
  createdAt: string;
}

type Raw = {
  id: string;
  kind: ApprovalKind;
  entity_id: string | null;
  summary: string;
  amount_paise: number | null;
  status: ApprovalStatus;
  requested_by: string | null;
  requested_by_name: string | null;
  decided_by_name: string | null;
  decided_at: string | Date | null;
  note: string | null;
  result_id: string | null;
  created_at: string | Date;
};

const iso = (v: string | Date | null) => (v === null ? null : new Date(v).toISOString());
const toRow = (r: Raw): ApprovalRow => ({
  id: r.id,
  kind: r.kind,
  entityId: r.entity_id,
  summary: r.summary,
  amountPaise: r.amount_paise === null ? null : Number(r.amount_paise),
  status: r.status,
  requestedBy: r.requested_by,
  requestedByName: r.requested_by_name,
  decidedByName: r.decided_by_name,
  decidedAt: iso(r.decided_at),
  note: r.note,
  resultId: r.result_id,
  createdAt: iso(r.created_at)!,
});

export async function listApprovals(
  ctx: AdminContext,
  opts: { status?: 'pending' | 'done' } = {},
): Promise<ApprovalRow[]> {
  return adminTx(ctx, 'approvals.decide', async (tx) => {
    const rows = (await tx.execute(sql`
      select a.*, r.full_name as requested_by_name, d.full_name as decided_by_name
        from ${schema.approvalRequests} a
        left join ${schema.profiles} r on r.id = a.requested_by
        left join ${schema.profiles} d on d.id = a.decided_by
       where ${opts.status === 'done' ? sql`a.status <> 'pending'` : sql`a.status = 'pending'`}
       order by a.created_at ${opts.status === 'done' ? sql`desc` : sql`asc`}
       limit 200`)) as unknown as Raw[];
    return rows.map(toRow);
  });
}

/** For the dashboard notice. */
export async function pendingApprovalCount(db: AdminContext['db']): Promise<number> {
  const [r] = (await db.execute(
    sql`select count(*)::int as n from ${schema.approvalRequests} where status = 'pending'`,
  )) as unknown as { n: number }[];
  return Number(r?.n ?? 0);
}

/** Dates inside a stored offer come back as ISO strings. */
function reviveOffer(p: Record<string, unknown>) {
  const tiers = (p.tiers as Record<string, unknown>[]).map((t) => ({
    ...t,
    startsAt: new Date(t.startsAt as string),
    endsAt: t.endsAt ? new Date(t.endsAt as string) : null,
  }));
  return { ...p, tiers } as unknown as Parameters<typeof saveCampaign>[1];
}

/**
 * Approve or reject. On approval: offers are saved, write-offs applied, refunds released and
 * sent. If the action then fails (stock moved, offer clashes), the request is marked `failed`
 * with the reason so it can be asked again.
 */
export async function decideApproval(
  ctx: AdminContext,
  id: string,
  decision: { approve: boolean; note?: string | null },
  deps: { fulfilment?: () => FulfilmentDeps | Promise<FulfilmentDeps> } = {},
): Promise<{ status: ApprovalStatus; resultId: string | null }> {
  const note = decision.note?.trim().slice(0, 300) || null;
  const a = await adminTx(ctx, 'approvals.decide', async (tx, audit) => {
    const [row] = (await tx.execute(sql`
      select * from ${schema.approvalRequests} where id = ${id} for update`)) as unknown as (Raw & {
      payload: unknown;
    })[];
    if (!row) throw notFound('approval request');
    if (row.status !== 'pending')
      throw new DomainError('conflict', `this request is already ${row.status}`, 409);
    if (row.requested_by === ctx.actor.userId)
      throw forbidden('a different admin must approve a change you asked for');
    if (row.kind === 'write_off' && row.entity_id) {
      const [w] = (await tx.execute(sql`
        select requested_by from ${schema.stockWriteOffs} where id = ${row.entity_id}`)) as unknown as {
        requested_by: string | null;
      }[];
      if (w?.requested_by === ctx.actor.userId)
        throw forbidden('a different admin must approve a write-off you recorded');
    }
    if (row.kind === 'refund' && row.entity_id) {
      if (decision.approve)
        await tx.execute(sql`
          update ${schema.refunds} set held_for_approval = false, updated_at = now()
           where id = ${row.entity_id}`);
      else
        await tx.execute(sql`
          update ${schema.refunds}
             set status = 'failed', attempts = 999, last_error = ${`Not approved${note ? `: ${note}` : ''}`}, updated_at = now()
           where id = ${row.entity_id} and status = 'pending'`);
    }
    const status: ApprovalStatus = decision.approve ? 'approved' : 'rejected';
    await tx.execute(sql`
      update ${schema.approvalRequests}
         set status = ${status}, decided_by = ${ctx.actor.userId}, decided_at = now(), note = ${note}, updated_at = now()
       where id = ${id}`);
    await audit({
      action: decision.approve ? 'approval.approve' : 'approval.reject',
      entityType: 'approval_request',
      entityId: id,
      before: { status: 'pending' },
      after: { status, kind: row.kind, entityId: row.entity_id, note },
    });
    return row;
  });

  let resultId: string | null = a.entity_id;
  try {
    if (a.kind === 'write_off' && a.entity_id)
      await decideWriteOff(
        ctx,
        a.entity_id,
        { approve: decision.approve, note },
        { approved: true },
      );
    else if (a.kind === 'offer' && decision.approve)
      resultId = (
        await saveCampaign(ctx, reviveOffer(a.payload as Record<string, unknown>), {
          approved: true,
        })
      ).id;
    else if (a.kind === 'refund' && decision.approve && a.entity_id && deps.fulfilment)
      await processRefund(await deps.fulfilment(), a.entity_id);
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    await ctx.db.execute(sql`
      update ${schema.approvalRequests}
         set status = 'failed', note = ${`Could not apply: ${reason}`.slice(0, 300)}, updated_at = now()
       where id = ${id}`);
    return { status: 'failed', resultId: null };
  }
  if (resultId && resultId !== a.entity_id)
    await ctx.db.execute(
      sql`update ${schema.approvalRequests} set result_id = ${resultId} where id = ${id}`,
    );
  return { status: decision.approve ? 'approved' : 'rejected', resultId };
}

/** Whoever asked may take back an offer request (refunds and write-offs are decided, not withdrawn). */
export async function cancelApproval(ctx: AdminContext, id: string): Promise<void> {
  await adminTx(ctx, 'approvals.decide', async (tx, audit) => {
    const [row] = (await tx.execute(sql`
      select kind, status, requested_by from ${schema.approvalRequests} where id = ${id} for update`)) as unknown as {
      kind: ApprovalKind;
      status: ApprovalStatus;
      requested_by: string | null;
    }[];
    if (!row) throw notFound('approval request');
    if (row.status !== 'pending')
      throw new DomainError('conflict', `this request is already ${row.status}`, 409);
    if (row.kind !== 'offer' || row.requested_by !== ctx.actor.userId)
      throw forbidden('only the admin who asked can withdraw an offer request');
    await tx.execute(sql`
      update ${schema.approvalRequests} set status = 'cancelled', decided_by = ${ctx.actor.userId}, decided_at = now(), updated_at = now()
       where id = ${id}`);
    await audit({
      action: 'approval.cancel',
      entityType: 'approval_request',
      entityId: id,
      after: { status: 'cancelled' },
    });
  });
}
