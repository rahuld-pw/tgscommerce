'use server';

import { redirect } from 'next/navigation';
import {
  closePurchaseOrder,
  counterLookup,
  createPurchaseOrder,
  decideWriteOff,
  invalid,
  receivePurchaseOrder,
  requestWriteOff,
  sendPurchaseOrder,
} from '@gk/core';
import { WRITE_OFF_REASONS, type WriteOffReason } from '@gk/validators';
import { format, t } from '@/lib/i18n';
import { type FormState, int, nullable, paise, runStore, str } from '@/server/admin-action';
import { stockAlertsSoon } from '@/server/services';

/** Store-panel actions for purchase orders (D-178) and write-offs (D-179). */
const P = t.purchaseOrders;
const W = t.writeOffs;
const poPaths = (loc: string) => [
  `/store/${loc}/purchase-orders`,
  '/admin/purchase-orders',
  '/admin',
];

/** Quantity (`qty:<skuId>`) and unit cost in rupees (`cost:<skuId>`) inputs → lines. */
function linesFrom(fd: FormData, prefix: string) {
  const out: { key: string; quantity: number; unitCostPaise: number | undefined }[] = [];
  for (const [k, v] of fd.entries()) {
    if (!k.startsWith(`${prefix}:`)) continue;
    const quantity = Number(v);
    if (!Number.isFinite(quantity) || quantity <= 0) continue;
    const key = k.slice(prefix.length + 1);
    out.push({ key, quantity, unitCostPaise: paise(fd, `cost:${key}`) });
  }
  return out;
}

export async function createPoAction(loc: string, _: FormState, fd: FormData): Promise<FormState> {
  let id: string | null = null;
  const res = await runStore(async (ctx) => {
    const lines = linesFrom(fd, 'qty').map((l) => ({
      skuId: l.key,
      quantity: l.quantity,
      unitCostPaise: l.unitCostPaise ?? 0,
    }));
    if (!lines.length) throw invalid('enter a quantity for at least one item');
    const po = await createPurchaseOrder(ctx, {
      locationId: loc,
      brandId: nullable(fd, 'brandId'),
      supplierName: str(fd, 'supplierName') ?? '',
      supplierEmail: nullable(fd, 'supplierEmail'),
      supplierPhone: nullable(fd, 'supplierPhone'),
      supplierGstin: nullable(fd, 'supplierGstin'),
      notes: str(fd, 'notes') ?? '',
      lines,
    });
    id = po.id;
    return format(P.created, { no: po.poNo });
  }, poPaths(loc));
  if (res?.ok && id) redirect(`/store/${loc}/purchase-orders/${id}`);
  return res;
}

export const sendPoAction = async (loc: string, id: string, _: FormState, fd: FormData) =>
  runStore(async (ctx) => {
    await sendPurchaseOrder(ctx, id, { expectedOn: str(fd, 'expectedOn') });
    return P.sent;
  }, poPaths(loc));

export const receivePoAction = async (loc: string, id: string, _: FormState, fd: FormData) =>
  runStore(
    async (ctx) => {
      const lines = linesFrom(fd, 'got').map((l) => ({
        itemId: l.key,
        quantity: l.quantity,
        unitCostPaise: l.unitCostPaise ?? null,
      }));
      if (!lines.length) throw invalid('enter what arrived for at least one item');
      await receivePurchaseOrder(ctx, {
        poId: id,
        invoiceNo: str(fd, 'invoiceNo') ?? null,
        invoiceDate: str(fd, 'invoiceDate') ?? null,
        lines,
      });
      stockAlertsSoon();
      return P.received1;
    },
    [...poPaths(loc), `/store/${loc}`],
  );

export const closePoAction = async (loc: string, id: string) =>
  runStore(async (ctx) => {
    const r = await closePurchaseOrder(ctx, id);
    return r.status === 'cancelled' ? P.cancelled : P.closed;
  }, poPaths(loc));

const woPaths = (loc: string) => [
  `/store/${loc}/write-offs`,
  `/store/${loc}`,
  '/admin/write-offs',
  '/admin',
];

export const requestWriteOffAction = async (loc: string, _: FormState, fd: FormData) =>
  runStore(async (ctx) => {
    let skuId = str(fd, 'skuId');
    if (!skuId) {
      const code = str(fd, 'sku') ?? '';
      const found = await counterLookup(ctx, loc, code);
      const exact = found.filter(
        (f) => f.skuCode.toLowerCase() === code.toLowerCase() || f.barcode === code,
      );
      const pick = exact.length === 1 ? exact[0] : found.length === 1 ? found[0] : undefined;
      if (!pick) throw invalid(W.unknownSku);
      skuId = pick.skuId;
    }
    const reason = str(fd, 'reason') as WriteOffReason;
    const r = await requestWriteOff(ctx, {
      locationId: loc,
      skuId,
      quantity: int(fd, 'quantity') ?? 0,
      reason: WRITE_OFF_REASONS.includes(reason) ? reason : 'other',
      note: str(fd, 'note') ?? '',
    });
    return r.status === 'approved' ? W.done : r.approvalId ? W.escalated : W.asked;
  }, woPaths(loc));

export const decideWriteOffAction = async (
  loc: string,
  id: string,
  approve: boolean,
  _: FormState,
  fd: FormData,
) =>
  runStore(async (ctx) => {
    const r = await decideWriteOff(ctx, id, { approve, note: str(fd, 'decisionNote') ?? null });
    return r.approvalId ? W.escalated : approve ? W.approved : W.rejected;
  }, woPaths(loc));
