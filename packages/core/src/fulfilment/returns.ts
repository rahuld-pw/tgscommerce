import { type Executor, schema, sql } from '@gk/db';
import { conflict, DomainError, forbidden, invalid, notFound } from '../errors';
import { applyMoves, type Move } from '../inventory/ledger';
import { isPositiveInt, readSetting } from '../settings';
import { uuidArray } from '../sql';
import {
  type FulfilmentActor,
  type FulfilmentDeps,
  type FxContext,
  fulfilmentTx,
  ledgerActor,
  rolesFor,
} from './context';
import { kitComponentValues, refundFor } from './refund-math';
import { createRefund, settleReturn } from './refunds';
import { lockShipment, type OrderRow, queueNotice, refreshOrderStatus } from './transition';

/**
 * Returns (PLAN §D.5): `requested → approved | rejected`, `approved → picked_up → received →
 * refunded`. Cancellations and pickup expiry start at `received` (nothing physically moves),
 * open-box rejections at `approved` (the agent brings the goods back). DECISIONS D-070, D-073.
 */
export type ReturnSource = 'customer' | 'open_box' | 'cancellation' | 'pickup_expiry' | 'rto';
export type ReturnReason = 'damaged' | 'wrong_item' | 'missing_parts' | 'size_or_fit' | 'unwanted';

/** Which customer reasons each category return policy accepts (DECISIONS D-033, D-073). */
export const POLICY_REASONS: Record<string, readonly ReturnReason[]> = {
  damaged_or_wrong: ['damaged', 'wrong_item', 'missing_parts'],
  unused_with_tags: ['damaged', 'wrong_item', 'missing_parts', 'size_or_fit', 'unwanted'],
  none: [],
};

export interface ReturnLine {
  orderItemId: string;
  /** Per-shipment-item lines (open box, cancellations): kits are per component. */
  shipmentItemId?: string | null;
  /** Stock SKU of the line: a kit component, or the order item's SKU. */
  skuId: string;
  units: number;
  reason?: string | null;
}

interface OrderItemRow {
  id: string;
  sku_id: string;
  quantity: number;
  line_total_paise: number;
  shipping_alloc_paise: number;
  is_kit: boolean;
  kit_components_snapshot:
    { skuId: string; quantity: number; selected: boolean; unitPricePaise: number }[] | null;
}

async function orderItems(fx: FxContext, orderId: string): Promise<Map<string, OrderItemRow>> {
  const rows = (await fx.tx.execute(sql`
    select id, sku_id, quantity, line_total_paise, shipping_alloc_paise, is_kit, kit_components_snapshot
      from ${schema.orderItems} where order_id = ${orderId}`)) as unknown as OrderItemRow[];
  return new Map(
    rows.map((r) => [
      r.id,
      {
        ...r,
        quantity: Number(r.quantity),
        line_total_paise: Number(r.line_total_paise),
        shipping_alloc_paise: Number(r.shipping_alloc_paise),
      },
    ]),
  );
}

/** What a set of return lines is worth, given everything already returned on the order. */
async function priceLines(fx: FxContext, orderId: string, lines: readonly ReturnLine[]) {
  const items = await orderItems(fx, orderId);
  const prior = (await fx.tx.execute(sql`
    select ri.order_item_id, ri.sku_id, ri.shipment_item_id is not null as per_item, ri.quantity, ri.refund_paise
      from ${schema.returnItems} ri join ${schema.returns} r on r.id = ri.return_id
     where r.order_id = ${orderId} and r.status <> 'rejected'`)) as unknown as {
    order_item_id: string;
    sku_id: string;
    per_item: boolean;
    quantity: number;
    refund_paise: number;
  }[];
  const unitsDone = new Map<string, number>();
  const moneyDone = new Map<string, number>();
  const keyOf = (oi: OrderItemRow, skuId: string) =>
    oi.is_kit && skuId !== oi.sku_id ? `${oi.id}|${skuId}` : oi.id;
  for (const p of prior) {
    const oi = items.get(p.order_item_id);
    if (!oi) continue;
    const k = keyOf(oi, p.sku_id);
    unitsDone.set(k, (unitsDone.get(k) ?? 0) + Number(p.quantity));
    moneyDone.set(oi.id, (moneyDone.get(oi.id) ?? 0) + Number(p.refund_paise));
  }
  return lines.map((l) => {
    const oi = items.get(l.orderItemId);
    if (!oi) throw invalid('unknown order item');
    const k = keyOf(oi, l.skuId);
    let value: number;
    if (k === oi.id) {
      value = refundFor({
        lineTotalPaise: oi.line_total_paise,
        totalUnits: oi.quantity,
        alreadyRefunded: unitsDone.get(k) ?? 0,
        units: l.units,
      });
    } else {
      const comp = (oi.kit_components_snapshot ?? []).find(
        (c) => c.skuId === l.skuId && c.selected,
      );
      if (!comp) throw invalid('this item is not part of the kit');
      const compValue =
        kitComponentValues(oi.line_total_paise, oi.kit_components_snapshot ?? []).get(l.skuId) ?? 0;
      value = refundFor({
        lineTotalPaise: compValue,
        totalUnits: comp.quantity * oi.quantity,
        alreadyRefunded: unitsDone.get(k) ?? 0,
        units: l.units,
      });
    }
    // Never refund more than the line was paid, whatever mix of whole-kit and component returns.
    const left = Math.max(0, oi.line_total_paise - (moneyDone.get(oi.id) ?? 0));
    value = Math.min(value, left);
    moneyDone.set(oi.id, (moneyDone.get(oi.id) ?? 0) + value);
    unitsDone.set(k, (unitsDone.get(k) ?? 0) + l.units);
    return { line: l, refundPaise: value, orderItem: oi };
  });
}

async function nextReturnNo(fx: FxContext, order: OrderRow): Promise<string> {
  const [{ n }] = (await fx.tx.execute(sql`
    select count(*)::int as n from ${schema.returns} where order_id = ${order.id}`)) as unknown as [
    { n: number },
  ];
  return `${order.orderNo}-R${Number(n) + 1}`;
}

export interface CreateReturnInput {
  order: OrderRow;
  shipmentId: string | null;
  source: ReturnSource;
  status: 'requested' | 'approved' | 'received';
  lines: readonly ReturnLine[];
  /** Also refund this shipment's delivery charge (the whole shipment ended unsold). */
  refundShippingOf?: string | null;
  reason: string | null;
  /** Create the refund now (cancellations, expiry, open-box) rather than at receipt. */
  refundNow: boolean;
  /** COD: whether the customer had paid for these goods (D-070). */
  codCollected?: boolean;
}

/** Insert a return with its items and, if asked, its refund. */
export async function createReturn(
  fx: FxContext,
  input: CreateReturnInput,
): Promise<{ returnId: string; refundPaise: number }> {
  if (!input.lines.length) throw invalid('nothing to return');
  const priced = await priceLines(fx, input.order.id, input.lines);
  let shipping = 0;
  if (input.refundShippingOf) {
    const [{ s }] = (await fx.tx.execute(sql`
      select coalesce(sum(distinct_items.shipping_alloc_paise), 0)::int as s from (
        select distinct oi.id, oi.shipping_alloc_paise from ${schema.shipmentItems} si
        join ${schema.orderItems} oi on oi.id = si.order_item_id where si.shipment_id = ${input.refundShippingOf}
      ) distinct_items`)) as unknown as [{ s: number }];
    shipping = Number(s);
  }
  const total = priced.reduce((a, p) => a + p.refundPaise, 0) + shipping;
  const returnId = crypto.randomUUID();
  const userId = fx.actor.kind === 'user' ? fx.actor.user.userId : null;
  await fx.tx.insert(schema.returns).values({
    id: returnId,
    returnNo: await nextReturnNo(fx, input.order),
    orderId: input.order.id,
    shipmentId: input.shipmentId,
    source: input.source,
    status: input.status,
    reason: input.reason,
    requestedBy: input.source === 'customer' ? userId : null,
    approvedBy: input.status !== 'requested' ? userId : null,
    refundPaise: total,
    receivedAt: input.status === 'received' ? fx.now : null,
    receivedBy: input.status === 'received' ? userId : null,
  });
  await fx.tx.insert(schema.returnItems).values(
    priced.map((p) => ({
      returnId,
      orderItemId: p.line.orderItemId,
      shipmentItemId: p.line.shipmentItemId ?? null,
      skuId: p.line.skuId,
      quantity: p.line.units,
      reason: p.line.reason ?? null,
      refundPaise: p.refundPaise,
    })),
  );
  await fx.audit({
    action: 'return.create',
    entityType: 'return',
    entityId: returnId,
    after: {
      source: input.source,
      status: input.status,
      refundPaise: total,
      lines: input.lines.length,
    },
  });
  if (input.refundNow && total > 0)
    await createRefund(
      fx,
      {
        order: input.order,
        shipmentId: input.shipmentId,
        returnId,
        amountPaise: total,
        reason: `${input.source}: ${input.reason ?? ''}`.trim(),
      },
      { codCollected: input.codCollected },
    );
  return { returnId, refundPaise: total };
}

// ---------------------------------------------------------------- customer returns

export interface ReturnRequestInput {
  orderNo: string;
  lines: { orderItemId: string; quantity: number; reason: ReturnReason }[];
  note?: string | null;
}

/** What the customer may still return per order item (delivered, in window, policy allows). */
export type Returnable = Map<
  string,
  { max: number; reasons: readonly ReturnReason[]; shipmentId: string; until: Date }
>;

export const returnWindowDays = (db: Executor) =>
  readSetting(db, 'return_window_days', 7, isPositiveInt);

export async function returnableItems(
  tx: Executor,
  order: Pick<OrderRow, 'id'>,
  now: Date,
  days: number,
): Promise<Returnable> {
  const rows = (await tx.execute(sql`
    select distinct oi.id, oi.quantity, s.id as shipment_id, s.delivered_at, coalesce(c.return_policy, 'damaged_or_wrong') as policy
      from ${schema.orderItems} oi
      join ${schema.shipmentItems} si on si.order_item_id = oi.id
      join ${schema.shipments} s on s.id = si.shipment_id
      join ${schema.skus} k on k.id = oi.sku_id
      join ${schema.products} p on p.id = k.product_id
      left join ${schema.categories} c on c.id = p.category_id
     where oi.order_id = ${order.id} and s.status = 'delivered'`)) as unknown as {
    id: string;
    quantity: number;
    shipment_id: string;
    delivered_at: Date | string;
    policy: string;
  }[];
  const out: Returnable = new Map();
  if (!rows.length) return out;
  const taken = (await tx.execute(sql`
    select ri.order_item_id, sum(ri.quantity)::int as q, bool_or(ri.shipment_item_id is not null) as per_item
      from ${schema.returnItems} ri join ${schema.returns} r on r.id = ri.return_id
     where r.order_id = ${order.id} and r.status <> 'rejected'
     group by ri.order_item_id
     union all
    -- Units swapped for another size can't be returned as well (D-167).
    select order_item_id, sum(quantity)::int, false from ${schema.sizeExchanges}
     where order_id = ${order.id} and status in ('requested', 'completed')
     group by order_item_id`)) as unknown as {
    order_item_id: string;
    q: number;
    per_item: boolean;
  }[];
  const takenOf = new Map<string, { q: number; per_item: boolean }>();
  for (const t of taken) {
    const cur = takenOf.get(t.order_item_id);
    takenOf.set(t.order_item_id, {
      q: Number(cur?.q ?? 0) + Number(t.q),
      per_item: !!cur?.per_item || !!t.per_item,
    });
  }
  for (const r of rows) {
    const until = new Date(new Date(r.delivered_at).getTime() + days * 86_400_000);
    const reasons = POLICY_REASONS[r.policy] ?? POLICY_REASONS.damaged_or_wrong!;
    if (now > until || !reasons.length) continue;
    const t = takenOf.get(r.id);
    // Items with open-box rejections were already partly sent back: handled by support (D-073).
    if (t?.per_item) continue;
    const max = Number(r.quantity) - Number(t?.q ?? 0);
    if (max > 0) out.set(r.id, { max, reasons, shipmentId: r.shipment_id, until });
  }
  return out;
}

export async function requestReturn(
  deps: FulfilmentDeps,
  actor: FulfilmentActor & { kind: 'user' },
  input: ReturnRequestInput,
  opts: { now?: Date } = {},
): Promise<{ returnIds: string[] }> {
  if (!input.lines.length) throw invalid('choose at least one item to return');
  return fulfilmentTx(
    deps,
    actor,
    async (fx) => {
      const [order] = await fx.tx
        .select()
        .from(schema.orders)
        .where(sql`${schema.orders.orderNo} = ${input.orderNo}`)
        .for('update');
      if (!order || order.userId !== actor.user.userId) throw notFound('order');
      const allowed = await returnableItems(fx.tx, order, fx.now, await returnWindowDays(fx.tx));
      const byShipment = new Map<string, ReturnLine[]>();
      for (const l of input.lines) {
        const a = allowed.get(l.orderItemId);
        if (!a)
          throw new DomainError('not_returnable', 'this item can no longer be returned', 422, {
            orderItemId: l.orderItemId,
          });
        if (!Number.isInteger(l.quantity) || l.quantity < 1 || l.quantity > a.max)
          throw invalid(`you can return at most ${a.max} of this item`);
        if (!a.reasons.includes(l.reason))
          throw new DomainError(
            'reason_not_allowed',
            'this item can only be returned if it is damaged, wrong or incomplete',
            422,
          );
        const [oi] = await fx.tx
          .select({ skuId: schema.orderItems.skuId })
          .from(schema.orderItems)
          .where(sql`${schema.orderItems.id} = ${l.orderItemId}`);
        const list = byShipment.get(a.shipmentId) ?? [];
        list.push({
          orderItemId: l.orderItemId,
          skuId: oi!.skuId,
          units: l.quantity,
          reason: l.reason,
        });
        byShipment.set(a.shipmentId, list);
      }
      const ids: string[] = [];
      for (const [shipmentId, lines] of byShipment) {
        const r = await createReturn(fx, {
          order,
          shipmentId,
          source: 'customer',
          status: 'requested',
          lines,
          reason: input.note?.trim() || lines.map((l) => l.reason).join(', '),
          refundNow: false,
        });
        ids.push(r.returnId);
      }
      return { returnIds: ids };
    },
    opts,
  );
}

type ReturnRow = typeof schema.returns.$inferSelect;

async function lockReturn(fx: FxContext, returnId: string) {
  const [r] = await fx.tx
    .select()
    .from(schema.returns)
    .where(sql`${schema.returns.id} = ${returnId}`)
    .for('update');
  if (!r) throw notFound('return');
  const { shipment, order } = r.shipmentId
    ? await lockShipment(fx, r.shipmentId)
    : {
        shipment: null,
        order: (
          await fx.tx
            .select()
            .from(schema.orders)
            .where(sql`${schema.orders.id} = ${r.orderId}`)
        )[0]!,
      };
  return { r, shipment, order };
}

/** Store manager of the shipment's location, or an admin. */
function assertReturnManager(
  fx: FxContext,
  ship: { locationId: string; agentId: string | null } | null,
  orderUserId: string,
) {
  const roles = rolesFor(fx.actor, ship ?? { locationId: '', agentId: null }, orderUserId);
  if (!roles.has('manager') && !roles.has('admin') && !roles.has('system'))
    throw forbidden('only the store manager or an admin can decide on returns');
}

function expect(r: ReturnRow, ...st: ReturnRow['status'][]) {
  if (!st.includes(r.status)) throw conflict(`return ${r.returnNo} is ${r.status}`);
}

export async function decideReturn(
  deps: FulfilmentDeps,
  actor: FulfilmentActor,
  input: { returnId: string; approve: boolean; note?: string | null },
  opts: { now?: Date } = {},
) {
  return fulfilmentTx(
    deps,
    actor,
    async (fx) => {
      const { r, shipment, order } = await lockReturn(fx, input.returnId);
      assertReturnManager(fx, shipment, order.userId);
      expect(r, 'requested');
      if (!input.approve && !input.note?.trim())
        throw invalid('give the customer a reason for rejecting the return');
      const status = input.approve ? 'approved' : 'rejected';
      await fx.tx
        .update(schema.returns)
        .set({
          status,
          approvedBy: fx.actor.kind === 'user' ? fx.actor.user.userId : null,
          note: input.note?.trim() || null,
          updatedAt: fx.now,
        })
        .where(sql`${schema.returns.id} = ${r.id}`);
      await fx.audit({
        action: `return.${status}`,
        entityType: 'return',
        entityId: r.id,
        before: { status: r.status },
        after: { status, note: input.note ?? null },
      });
      if (shipment)
        await queueNotice(
          fx,
          order,
          shipment,
          `return.${status}`,
          { returnNo: r.returnNo },
          { always: true },
        );
      return { status };
    },
    opts,
  );
}

/** The goods were collected from the customer (by our agent or courier). */
export async function markReturnPickedUp(
  deps: FulfilmentDeps,
  actor: FulfilmentActor,
  returnId: string,
  opts: { now?: Date } = {},
) {
  return fulfilmentTx(
    deps,
    actor,
    async (fx) => {
      const { r, shipment, order } = await lockReturn(fx, returnId);
      const roles = shipment ? rolesFor(fx.actor, shipment, order.userId) : new Set();
      if (!roles.has('staff') && !roles.has('admin') && !roles.has('agent'))
        throw forbidden('you cannot update this return');
      expect(r, 'approved');
      await fx.tx
        .update(schema.returns)
        .set({ status: 'picked_up', updatedAt: fx.now })
        .where(sql`${schema.returns.id} = ${r.id}`);
      await fx.audit({
        action: 'return.picked_up',
        entityType: 'return',
        entityId: r.id,
        before: { status: r.status },
        after: { status: 'picked_up' },
      });
    },
    opts,
  );
}

export interface ReceiveReturnInput {
  returnId: string;
  /** Condition per return item; damaged goods are written off (`damage`). */
  items: { returnItemId: string; condition: 'resellable' | 'damaged' }[];
  note?: string | null;
}

/**
 * Staff at the shipment's location book the goods back in: resellable units go back on hand
 * (`return`), damaged ones are booked in and written off (`return` then `damage`), so the
 * ledger shows both. Customer returns are refunded now; open-box refunds were paid at the door.
 */
export async function receiveReturn(
  deps: FulfilmentDeps,
  actor: FulfilmentActor,
  input: ReceiveReturnInput,
  opts: { now?: Date } = {},
) {
  return fulfilmentTx(
    deps,
    actor,
    async (fx) => {
      const { r, shipment, order } = await lockReturn(fx, input.returnId);
      if (!shipment) throw invalid('this return has no shipment to receive into');
      const roles = rolesFor(fx.actor, shipment, order.userId);
      if (!roles.has('staff') && !roles.has('admin'))
        throw forbidden('only staff of the store can receive returns');
      expect(r, 'approved', 'picked_up');
      const items = await fx.tx
        .select()
        .from(schema.returnItems)
        .where(sql`${schema.returnItems.returnId} = ${r.id}`);
      const cond = new Map(input.items.map((i) => [i.returnItemId, i.condition]));
      if (items.some((i) => !cond.has(i.id))) throw invalid('record the condition of every item');
      const stock = await stockLinesFor(fx, items);
      const moves: Move[] = [];
      for (const s of stock) {
        const c = cond.get(s.returnItemId)!;
        moves.push({
          skuId: s.skuId,
          locationId: shipment.locationId,
          type: 'return',
          onHand: s.units,
          refType: 'return',
          refId: r.id,
          reason: r.returnNo,
        });
        if (c === 'damaged')
          moves.push({
            skuId: s.skuId,
            locationId: shipment.locationId,
            type: 'damage',
            onHand: -s.units,
            refType: 'return',
            refId: r.id,
            reason: `${r.returnNo} damaged`,
          });
      }
      await applyMoves(fx.tx, moves, ledgerActor(fx.actor));
      for (const m of moves) fx.skus.add(m.skuId);
      for (const i of items)
        await fx.tx
          .update(schema.returnItems)
          .set({ condition: cond.get(i.id)! })
          .where(sql`${schema.returnItems.id} = ${i.id}`);
      const userId = fx.actor.kind === 'user' ? fx.actor.user.userId : null;
      await fx.tx
        .update(schema.returns)
        .set({
          status: 'received',
          receivedAt: fx.now,
          receivedBy: userId,
          note: input.note?.trim() || r.note,
          updatedAt: fx.now,
        })
        .where(sql`${schema.returns.id} = ${r.id}`);
      await fx.audit({
        action: 'return.received',
        entityType: 'return',
        entityId: r.id,
        before: { status: r.status },
        after: { status: 'received', items: input.items },
      });
      if (r.source === 'customer' && r.refundPaise > 0) {
        await createRefund(
          fx,
          {
            order,
            shipmentId: shipment.id,
            returnId: r.id,
            amountPaise: r.refundPaise,
            reason: `return ${r.returnNo}`,
          },
          { codCollected: true },
        );
      }
      await settleReturn(fx.tx, r.id);
      await refreshOrderStatus(fx, order);
      return { refundPaise: r.refundPaise };
    },
    opts,
  );
}

/**
 * Stock SKUs and units for return items. Per-shipment-item rows are already stock lines. Whole
 * order-item rows of a virtual kit come back as its components (as shipped).
 */
async function stockLinesFor(fx: FxContext, items: (typeof schema.returnItems.$inferSelect)[]) {
  const ids = [...new Set(items.filter((i) => !i.shipmentItemId).map((i) => i.orderItemId))];
  const comps = ids.length
    ? ((await fx.tx.execute(sql`
        select si.order_item_id, si.component_sku_id, si.quantity, oi.quantity as item_qty
          from ${schema.shipmentItems} si join ${schema.orderItems} oi on oi.id = si.order_item_id
         where si.order_item_id = any(${uuidArray(ids)}) and si.component_sku_id is not null`)) as unknown as {
        order_item_id: string;
        component_sku_id: string;
        quantity: number;
        item_qty: number;
      }[])
    : [];
  const out: { returnItemId: string; skuId: string; units: number }[] = [];
  for (const i of items) {
    if (i.shipmentItemId) {
      out.push({ returnItemId: i.id, skuId: i.skuId, units: i.quantity });
      continue;
    }
    const parts = comps.filter((c) => c.order_item_id === i.orderItemId);
    if (!parts.length) out.push({ returnItemId: i.id, skuId: i.skuId, units: i.quantity });
    else
      for (const p of parts)
        out.push({
          returnItemId: i.id,
          skuId: p.component_sku_id,
          units: (Number(p.quantity) / Number(p.item_qty)) * i.quantity,
        });
  }
  return out;
}
