import { schema, sql, type Tx } from '@gk/db';
import { z } from 'zod';
import {
  type TransferDispatchInput,
  transferCancelSchema,
  transferDispatchSchema,
  type TransferReceiveInput,
  transferReceiveSchema,
  type TransferRequestInput,
  transferRequestSchema,
} from '@gk/validators';
import { conflict, forbidden, invalid, notFound } from '../errors';
import type { AdminContext } from '../admin/tx';
import { canAtLocation, inventoryTx, type InvTx, type Move, resolveStockLines } from './ledger';
import { assertLocation } from './stock';
import { fillBackorders } from '../fulfilment/backorders';
import { consolidationArrived } from '../fulfilment/consolidation';

type Transfer = typeof schema.stockTransfers.$inferSelect;
type TransferItem = typeof schema.stockTransferItems.$inferSelect;
type TransferStatus = Transfer['status'];

/**
 * Inter-location stock transfers (PLAN §D):
 *   requested → approved → dispatched → received;  requested | approved → cancelled.
 * Approval reserves the stock at the source so it cannot be sold meanwhile; dispatch takes it
 * off the source's on-hand and adds it to the destination's in-transit; receipt moves the
 * received quantity into the destination's on-hand.
 */
export const transferRules = {
  /** Who may approve: an admin or the source location's manager. */
  canApprove: (actor: AdminContext['actor'], t: Pick<Transfer, 'fromLocationId'>) =>
    canAtLocation(actor, t.fromLocationId, 'manager'),
  canDispatch: (actor: AdminContext['actor'], t: Pick<Transfer, 'fromLocationId'>) =>
    canAtLocation(actor, t.fromLocationId, 'staff'),
  canReceive: (actor: AdminContext['actor'], t: Pick<Transfer, 'toLocationId'>) =>
    canAtLocation(actor, t.toLocationId, 'staff'),
  canCancel: (actor: AdminContext['actor'], t: Pick<Transfer, 'fromLocationId' | 'toLocationId'>) =>
    canAtLocation(actor, t.fromLocationId, 'manager') ||
    canAtLocation(actor, t.toLocationId, 'manager'),
  canRequest: (actor: AdminContext['actor'], from: string, to: string) =>
    canAtLocation(actor, from, 'manager') || canAtLocation(actor, to, 'manager'),
};

async function lockTransfer(tx: Tx, id: string): Promise<{ t: Transfer; items: TransferItem[] }> {
  const [t] = await tx
    .select()
    .from(schema.stockTransfers)
    .where(sql`${schema.stockTransfers.id} = ${id}`)
    .for('update');
  if (!t) throw notFound('transfer');
  const items = await tx
    .select()
    .from(schema.stockTransferItems)
    .where(sql`${schema.stockTransferItems.transferId} = ${id}`)
    .orderBy(schema.stockTransferItems.skuId);
  return { t, items };
}

function expectStatus(t: Transfer, ...allowed: TransferStatus[]) {
  if (!allowed.includes(t.status)) {
    throw conflict(`transfer ${t.transferNo} is ${t.status}; expected ${allowed.join(' or ')}`);
  }
}

async function reserveAtSource(inv: InvTx, t: Transfer, items: TransferItem[]) {
  await inv.move(
    items.map((i): Move => ({
      skuId: i.skuId,
      locationId: t.fromLocationId,
      type: 'reservation',
      reserved: i.qtyRequested,
      refType: 'transfer',
      refId: t.id,
      reason: t.transferNo,
    })),
  );
}

async function releaseAtSource(inv: InvTx, t: Transfer, items: TransferItem[], reason: string) {
  await inv.move(
    items.map((i): Move => ({
      skuId: i.skuId,
      locationId: t.fromLocationId,
      type: 'release',
      reserved: -i.qtyRequested,
      refType: 'transfer',
      refId: t.id,
      reason,
    })),
  );
}

export async function requestTransfer(ctx: AdminContext, raw: TransferRequestInput) {
  const input = transferRequestSchema.parse(raw);
  if (!transferRules.canRequest(ctx.actor, input.fromLocationId, input.toLocationId)) {
    throw forbidden('only a manager of either location or an admin can request a transfer');
  }
  return inventoryTx(ctx, async (inv) => {
    const { tx, actorId, audit } = inv;
    await assertLocation(tx, input.fromLocationId);
    await assertLocation(tx, input.toLocationId);
    const lines = await resolveStockLines(tx, input.lines, { allowPreassembledKits: true });
    const [{ no }] = (await tx.execute<{ no: string }>(
      sql`select 'TR-' || lpad(nextval('public.stock_transfer_no_seq')::text, 6, '0') as no`,
    )) as unknown as [{ no: string }];
    const [t] = await tx
      .insert(schema.stockTransfers)
      .values({
        transferNo: no,
        fromLocationId: input.fromLocationId,
        toLocationId: input.toLocationId,
        reason: 'replenishment',
        requestedBy: actorId,
        notes: input.notes ?? null,
      })
      .returning();
    const items = await tx
      .insert(schema.stockTransferItems)
      .values(lines.map((l) => ({ transferId: t!.id, skuId: l.sku.id, qtyRequested: l.quantity })))
      .returning();
    await audit({
      action: 'transfer.request',
      entityType: 'stock_transfer',
      entityId: t!.id,
      after: {
        transferNo: no,
        from: input.fromLocationId,
        to: input.toLocationId,
        lines: lines.map((l) => ({ sku: l.sku.code, quantity: l.quantity })),
      },
    });
    // Whoever is responsible for the source stock approves implicitly (DECISIONS D-036).
    let status: TransferStatus = 'requested';
    if (transferRules.canApprove(ctx.actor, t!)) {
      await approveLocked(inv, t!, items);
      status = 'approved';
    }
    return { id: t!.id, transferNo: no, status };
  });
}

async function approveLocked(inv: InvTx, t: Transfer, items: TransferItem[]) {
  await reserveAtSource(inv, t, items);
  await inv.tx
    .update(schema.stockTransfers)
    .set({ status: 'approved', approvedBy: inv.actorId, updatedAt: sql`now()` })
    .where(sql`${schema.stockTransfers.id} = ${t.id}`);
  await inv.audit({
    action: 'transfer.approve',
    entityType: 'stock_transfer',
    entityId: t.id,
    before: { status: t.status },
    after: { status: 'approved' },
  });
}

export async function approveTransfer(ctx: AdminContext, transferId: string) {
  const id = z.uuid().parse(transferId);
  return inventoryTx(ctx, async (inv) => {
    const { t, items } = await lockTransfer(inv.tx, id);
    if (!transferRules.canApprove(ctx.actor, t)) {
      throw forbidden('only the source location manager or an admin can approve');
    }
    expectStatus(t, 'requested');
    await approveLocked(inv, t, items);
  });
}

export async function dispatchTransfer(ctx: AdminContext, raw: TransferDispatchInput) {
  const input = transferDispatchSchema.parse(raw);
  return inventoryTx(ctx, async (inv) => {
    const { t, items } = await lockTransfer(inv.tx, input.transferId);
    if (!transferRules.canDispatch(ctx.actor, t)) {
      throw forbidden('only staff at the source location can dispatch');
    }
    expectStatus(t, 'approved');
    const qty = new Map(input.lines.map((l) => [l.itemId, l.quantity]));
    const problems: string[] = [];
    for (const i of items) {
      const q = qty.get(i.id);
      if (q === undefined) problems.push(`missing quantity for line ${i.id}`);
      else if (q > i.qtyRequested)
        problems.push(`cannot dispatch more than requested (${i.qtyRequested})`);
    }
    if (input.lines.some((l) => !items.some((i) => i.id === l.itemId))) {
      problems.push('unknown transfer line');
    }
    if (problems.length) throw invalid(problems.join('\n'), { problems });
    if (items.every((i) => qty.get(i.id) === 0)) throw invalid('nothing to dispatch');

    await releaseAtSource(inv, t, items, `${t.transferNo} dispatched`);
    const moves: Move[] = [];
    for (const i of items) {
      const q = qty.get(i.id)!;
      if (q === 0) continue;
      moves.push(
        {
          skuId: i.skuId,
          locationId: t.fromLocationId,
          type: 'transfer_out',
          onHand: -q,
          refType: 'transfer',
          refId: t.id,
          reason: t.transferNo,
        },
        {
          skuId: i.skuId,
          locationId: t.toLocationId,
          type: 'transfer_in',
          inTransit: q,
          refType: 'transfer',
          refId: t.id,
          reason: t.transferNo,
        },
      );
    }
    await inv.move(moves);
    for (const i of items) {
      await inv.tx
        .update(schema.stockTransferItems)
        .set({ qtyDispatched: qty.get(i.id)! })
        .where(sql`${schema.stockTransferItems.id} = ${i.id}`);
    }
    await inv.tx
      .update(schema.stockTransfers)
      .set({ status: 'dispatched', dispatchedAt: sql`now()`, updatedAt: sql`now()` })
      .where(sql`${schema.stockTransfers.id} = ${t.id}`);
    await inv.audit({
      action: 'transfer.dispatch',
      entityType: 'stock_transfer',
      entityId: t.id,
      before: { status: t.status },
      after: {
        status: 'dispatched',
        lines: items.map((i) => ({
          skuId: i.skuId,
          requested: i.qtyRequested,
          dispatched: qty.get(i.id),
        })),
      },
    });
  });
}

export async function receiveTransfer(ctx: AdminContext, raw: TransferReceiveInput) {
  const input = transferReceiveSchema.parse(raw);
  return inventoryTx(ctx, async (inv) => {
    const { t, items } = await lockTransfer(inv.tx, input.transferId);
    if (!transferRules.canReceive(ctx.actor, t)) {
      throw forbidden('only staff at the destination location can receive');
    }
    expectStatus(t, 'dispatched');
    const byItem = new Map(input.lines.map((l) => [l.itemId, l]));
    const problems: string[] = [];
    for (const i of items) {
      const l = byItem.get(i.id);
      if (!l) problems.push(`missing quantity for line ${i.id}`);
      else if (l.quantity !== (i.qtyDispatched ?? 0) && !l.note?.trim()) {
        problems.push(
          `a note is required when the received quantity differs from dispatched (${i.qtyDispatched ?? 0})`,
        );
      }
    }
    if (input.lines.some((l) => !items.some((i) => i.id === l.itemId))) {
      problems.push('unknown transfer line');
    }
    if (problems.length) throw invalid(problems.join('\n'), { problems });

    const moves: Move[] = [];
    for (const i of items) {
      const l = byItem.get(i.id)!;
      const sent = i.qtyDispatched ?? 0;
      if (sent === 0 && l.quantity === 0) continue;
      moves.push({
        skuId: i.skuId,
        locationId: t.toLocationId,
        type: 'transfer_in',
        onHand: l.quantity,
        inTransit: -sent,
        refType: 'transfer',
        refId: t.id,
        reason: l.quantity === sent ? t.transferNo : `${t.transferNo}: ${l.note}`,
      });
    }
    await inv.move(moves);
    for (const i of items) {
      const l = byItem.get(i.id)!;
      await inv.tx
        .update(schema.stockTransferItems)
        .set({ qtyReceived: l.quantity, discrepancyNote: l.note?.trim() || null })
        .where(sql`${schema.stockTransferItems.id} = ${i.id}`);
    }
    await inv.tx
      .update(schema.stockTransfers)
      .set({ status: 'received', receivedAt: sql`now()`, updatedAt: sql`now()` })
      .where(sql`${schema.stockTransfers.id} = ${t.id}`);
    if (t.reason === 'consolidation') {
      const got = new Map<string, number>();
      for (const i of items) got.set(i.skuId, (got.get(i.skuId) ?? 0) + byItem.get(i.id)!.quantity);
      await consolidationArrived(inv, t, got);
    }
    // Whatever the hub did not need for the transfer's own order goes to back-orders (D-160).
    await fillBackorders(inv, {
      locationIds: [t.toLocationId],
      skuIds: [...new Set(items.map((i) => i.skuId))],
    });
    const discrepancies = items
      .map((i) => ({ i, l: byItem.get(i.id)! }))
      .filter(({ i, l }) => l.quantity !== (i.qtyDispatched ?? 0));
    await inv.audit({
      action: discrepancies.length ? 'transfer.receive_discrepancy' : 'transfer.receive',
      entityType: 'stock_transfer',
      entityId: t.id,
      before: { status: t.status },
      after: {
        status: 'received',
        discrepancies: discrepancies.map(({ i, l }) => ({
          skuId: i.skuId,
          dispatched: i.qtyDispatched,
          received: l.quantity,
          note: l.note,
        })),
      },
    });
    return { discrepancies: discrepancies.length };
  });
}

export async function cancelTransfer(ctx: AdminContext, raw: z.infer<typeof transferCancelSchema>) {
  const input = transferCancelSchema.parse(raw);
  return inventoryTx(ctx, async (inv) => {
    const { t, items } = await lockTransfer(inv.tx, input.transferId);
    if (!transferRules.canCancel(ctx.actor, t)) {
      throw forbidden('only a manager of either location or an admin can cancel');
    }
    expectStatus(t, 'requested', 'approved');
    if (t.status === 'approved') await releaseAtSource(inv, t, items, `${t.transferNo} cancelled`);
    await inv.tx
      .update(schema.stockTransfers)
      .set({
        status: 'cancelled',
        notes: sql`concat_ws(E'\n', ${schema.stockTransfers.notes}, ${`Cancelled: ${input.reason}`}::text)`,
        updatedAt: sql`now()`,
      })
      .where(sql`${schema.stockTransfers.id} = ${t.id}`);
    await inv.audit({
      action: 'transfer.cancel',
      entityType: 'stock_transfer',
      entityId: t.id,
      before: { status: t.status },
      after: { status: 'cancelled', reason: input.reason },
    });
  });
}
