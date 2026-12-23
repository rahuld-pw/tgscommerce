import { type Database, type Executor, schema, sql, type Tx, writeAudit } from '@gk/db';
import type { AdminContext } from '../admin/tx';
import { insertCredit, revealCreditCode } from '../credits';
import { DomainError, invalid, notFound } from '../errors';
import {
  applyMoves,
  assertAtLocation,
  inventoryTx,
  type InvTx,
  stockChanged,
} from '../inventory/ledger';
import { isPositiveInt, readSetting } from '../settings';
import { textArray, uuidArray } from '../sql';
import { fillBackorders } from './backorders';
import { STORE_PAYMENT_METHODS } from './store';

/**
 * Uniform size exchanges (DECISIONS D-167). A delivered item whose category takes size
 * returns (`unused_with_tags`) can be swapped for another size of the same product at a
 * store, within `exchange_window_days` (30) of delivery, without a refund or a new order.
 *
 * - The parent asks online: the new size is reserved at the chosen store until `hold_until`
 *   (`pickup_expiry_days`), then they bring the old one in. Or the desk does it on the spot.
 * - The desk takes the old size back (resellable → stock, damaged → written off) and hands the
 *   new one over. A dearer size is paid at the desk (cash/UPI, counted in the till); a
 *   cheaper one leaves a credit note for the difference, for that customer.
 * - Exchanged units can't be returned or exchanged again. The invoice is unchanged; the GST
 *   return adds the difference (D-163).
 */
export type ExchangeStatus = 'requested' | 'completed' | 'cancelled' | 'expired';
export type ExchangeCondition = 'resellable' | 'damaged';
export type ExchangePayment = { method: string; reference?: string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const exchangeWindowDays = (db: Executor) =>
  readSetting(db, 'exchange_window_days', 30, isPositiveInt);

export interface ExchangeSize {
  skuId: string;
  label: string;
  pricePaise: number;
  /** New price − old price, per unit (shelf prices). */
  diffPerUnitPaise: number;
  /** Free units by store id. */
  free: Record<string, number>;
}
export interface ExchangeItem {
  orderItemId: string;
  productName: string;
  fromSkuId: string;
  fromLabel: string;
  maxQty: number;
  until: string;
  sizes: ExchangeSize[];
}
export interface ExchangeStore {
  id: string;
  name: string;
  address: string;
}
export interface ExchangeView {
  id: string;
  exchangeNo: string;
  orderNo: string;
  status: ExchangeStatus;
  source: 'customer' | 'desk';
  orderItemId: string;
  productName: string;
  fromLabel: string;
  toLabel: string;
  quantity: number;
  differencePaise: number;
  storeId: string;
  storeName: string;
  holdUntil: string | null;
  completedAt: string | null;
  condition: ExchangeCondition | null;
  collectMethod: string | null;
  customerName: string | null;
  /** The credit note's code (owner only, completed exchanges to a cheaper size). */
  creditCode: string | null;
}
export interface ExchangePlan {
  items: ExchangeItem[];
  stores: ExchangeStore[];
  exchanges: ExchangeView[];
}

interface Eligible {
  orderItemId: string;
  productId: string;
  productName: string;
  fromSkuId: string;
  fromLabel: string;
  fromPrice: number;
  hsn: string | null;
  rateBp: number;
  max: number;
  until: Date;
  cities: string[];
}

interface OrderRef {
  id: string;
  order_no: string;
  user_id: string | null;
}

async function orderByNo(db: Executor, orderNo: string): Promise<OrderRef | null> {
  const [o] = (await db.execute(sql`
    select id, order_no, user_id from ${schema.orders} where order_no = ${orderNo}`)) as unknown as OrderRef[];
  return o ?? null;
}

/** Order items that may still be exchanged, with how many units. */
async function eligibleItems(db: Executor, orderId: string, now: Date): Promise<Eligible[]> {
  const days = await exchangeWindowDays(db);
  const rows = (await db.execute(sql`
    select oi.id, oi.quantity::int as quantity, oi.product_name, oi.sku_id, k.title as label,
           k.price_paise::int as price, k.product_id, oi.hsn_code, coalesce(oi.gst_rate_bp, 0)::int as rate_bp,
           max(s.delivered_at) as delivered_at, array_agg(distinct l.city) as cities,
           bool_or(si.open_box_result = 'rejected') as rejected
      from ${schema.orderItems} oi
      join ${schema.shipmentItems} si on si.order_item_id = oi.id
      join ${schema.shipments} s on s.id = si.shipment_id
      join ${schema.locations} l on l.id = s.location_id
      join ${schema.skus} k on k.id = oi.sku_id
      join ${schema.products} p on p.id = k.product_id
      left join ${schema.categories} c on c.id = p.category_id
     where oi.order_id = ${orderId} and not oi.is_kit and s.status = 'delivered'
       and coalesce(c.return_policy, 'damaged_or_wrong') = 'unused_with_tags'
       and (select count(*) from ${schema.skus} o where o.product_id = k.product_id and o.active) > 1
     group by oi.id, k.id`)) as unknown as {
    id: string;
    quantity: number;
    product_name: string;
    sku_id: string;
    label: string;
    price: number;
    product_id: string;
    hsn_code: string | null;
    rate_bp: number;
    delivered_at: string | Date;
    cities: string[];
    rejected: boolean;
  }[];
  if (!rows.length) return [];
  const taken = (await db.execute(sql`
    select order_item_id, sum(q)::int as q from (
      select ri.order_item_id, ri.quantity as q
        from ${schema.returnItems} ri join ${schema.returns} r on r.id = ri.return_id
       where r.order_id = ${orderId} and r.status <> 'rejected'
      union all
      select order_item_id, quantity from ${schema.sizeExchanges}
       where order_id = ${orderId} and status in ('requested', 'completed')
    ) t group by order_item_id`)) as unknown as { order_item_id: string; q: number }[];
  const takenOf = new Map(taken.map((t) => [t.order_item_id, Number(t.q)]));
  const out: Eligible[] = [];
  for (const r of rows) {
    if (r.rejected) continue;
    const until = new Date(new Date(r.delivered_at).getTime() + days * 86_400_000);
    if (now > until) continue;
    const max = Number(r.quantity) - (takenOf.get(r.id) ?? 0);
    if (max <= 0) continue;
    out.push({
      orderItemId: r.id,
      productId: r.product_id,
      productName: r.product_name,
      fromSkuId: r.sku_id,
      fromLabel: r.label,
      fromPrice: Number(r.price),
      hsn: r.hsn_code,
      rateBp: Number(r.rate_bp),
      max,
      until,
      cities: r.cities,
    });
  }
  return out;
}

async function storesIn(db: Executor, cities: string[], only?: string): Promise<ExchangeStore[]> {
  if (!cities.length) return [];
  return (await db.execute(sql`
    select id, name, address_line || ', ' || city as address from ${schema.locations}
     where type = 'school_store' and active and pickup_enabled
       and city = any(${textArray(cities)})
       ${only ? sql`and id = ${only}` : sql``}
     order by name`)) as unknown as ExchangeStore[];
}

async function sizesFor(
  db: Executor,
  items: Eligible[],
  storeIds: string[],
): Promise<Map<string, ExchangeSize[]>> {
  const out = new Map<string, ExchangeSize[]>();
  if (!items.length) return out;
  const products = [...new Set(items.map((i) => i.productId))];
  const rows = (await db.execute(sql`
    select k.id, k.product_id, k.title, k.price_paise::int as price,
           coalesce(json_object_agg(l.location_id, greatest(l.on_hand - l.reserved, 0))
                    filter (where l.location_id is not null), '{}'::json) as free
      from ${schema.skus} k
      left join ${schema.inventoryLevels} l
             on l.sku_id = k.id and l.location_id = any(${uuidArray(storeIds)})
     where k.product_id = any(${uuidArray(products)}) and k.active
     group by k.id order by k.sort, k.title`)) as unknown as {
    id: string;
    product_id: string;
    title: string;
    price: number;
    free: Record<string, number>;
  }[];
  for (const i of items)
    out.set(
      i.orderItemId,
      rows
        .filter((r) => r.product_id === i.productId && r.id !== i.fromSkuId)
        .map((r) => ({
          skuId: r.id,
          label: r.title,
          pricePaise: Number(r.price),
          diffPerUnitPaise: Number(r.price) - i.fromPrice,
          free: Object.fromEntries(Object.entries(r.free).map(([k, v]) => [k, Number(v)])),
        })),
    );
  return out;
}

const VIEW_SQL = sql`
  select x.*, o.order_no, oi.product_name, f.title as from_label, t.title as to_label,
         l.name as store_name, p.full_name as customer_name
    from ${schema.sizeExchanges} x
    join ${schema.orders} o on o.id = x.order_id
    join ${schema.orderItems} oi on oi.id = x.order_item_id
    join ${schema.skus} f on f.id = x.from_sku_id
    join ${schema.skus} t on t.id = x.to_sku_id
    join ${schema.locations} l on l.id = x.location_id
    left join ${schema.profiles} p on p.id = x.user_id`;

const iso = (v: unknown) => (v == null ? null : new Date(v as string).toISOString());
function toView(r: Record<string, unknown>): ExchangeView {
  return {
    id: r.id as string,
    exchangeNo: r.exchange_no as string,
    orderNo: r.order_no as string,
    status: r.status as ExchangeStatus,
    source: r.source as 'customer' | 'desk',
    orderItemId: r.order_item_id as string,
    productName: r.product_name as string,
    fromLabel: r.from_label as string,
    toLabel: r.to_label as string,
    quantity: Number(r.quantity),
    differencePaise: Number(r.difference_paise),
    storeId: r.location_id as string,
    storeName: r.store_name as string,
    holdUntil: iso(r.hold_until),
    completedAt: iso(r.completed_at),
    condition: (r.condition as ExchangeCondition | null) ?? null,
    collectMethod: (r.collect_method as string | null) ?? null,
    customerName: (r.customer_name as string | null) ?? null,
    creditCode: null,
  };
}

async function plan(
  db: Executor,
  order: OrderRef,
  now: Date,
  opts: { onlyStore?: string; pepper?: string; owner?: boolean },
): Promise<ExchangePlan> {
  const items = await eligibleItems(db, order.id, now);
  const stores = await storesIn(db, [...new Set(items.flatMap((i) => i.cities))], opts.onlyStore);
  const sizes = await sizesFor(
    db,
    items,
    stores.map((s) => s.id),
  );
  const rows = (await db.execute(
    sql`${VIEW_SQL} where x.order_id = ${order.id} order by x.created_at desc`,
  )) as unknown as Record<string, unknown>[];
  const exchanges = rows.map(toView);
  if (opts.owner && opts.pepper)
    for (const [i, r] of rows.entries())
      if (r.credit_id)
        exchanges[i]!.creditCode = await revealCreditCode(db, opts.pepper, r.credit_id as string);
  return {
    items: items
      .map((i) => ({
        orderItemId: i.orderItemId,
        productName: i.productName,
        fromSkuId: i.fromSkuId,
        fromLabel: i.fromLabel,
        maxQty: i.max,
        until: i.until.toISOString(),
        sizes: sizes.get(i.orderItemId) ?? [],
      }))
      .filter((i) => i.sizes.length),
    stores,
    exchanges,
  };
}

/** What a customer can exchange on their order, and their exchanges so far. */
export async function exchangeOptions(
  db: Database,
  userId: string,
  orderNo: string,
  opts: { pepper: string; now?: Date },
): Promise<ExchangePlan> {
  const order = await orderByNo(db, orderNo);
  if (!order || order.user_id !== userId) throw notFound('order');
  return plan(db, order, opts.now ?? new Date(), { pepper: opts.pepper, owner: true });
}

export interface ExchangeRequestInput {
  orderNo: string;
  orderItemId: string;
  toSkuId: string;
  quantity: number;
  locationId: string;
  reason?: string | null;
}

interface Checked {
  order: OrderRef;
  item: Eligible;
  size: ExchangeSize;
  quantity: number;
}

async function check(
  tx: Executor,
  order: OrderRef,
  input: Omit<ExchangeRequestInput, 'orderNo'>,
  now: Date,
  onlyStore?: string,
): Promise<Checked> {
  if (!Number.isInteger(input.quantity) || input.quantity < 1)
    throw invalid('choose how many to exchange');
  for (const id of [input.orderItemId, input.toSkuId, input.locationId])
    if (!UUID.test(id)) throw invalid('choose the item, the new size and a store');
  await tx.execute(
    sql`select id from ${schema.orderItems} where id = ${input.orderItemId} for update`,
  );
  const items = await eligibleItems(tx, order.id, now);
  const item = items.find((i) => i.orderItemId === input.orderItemId);
  if (!item) throw new DomainError('not_exchangeable', 'this item can no longer be exchanged', 422);
  if (input.quantity > item.max)
    throw new DomainError('not_exchangeable', `only ${item.max} can be exchanged`, 422, {
      max: item.max,
    });
  const stores = await storesIn(tx, item.cities, onlyStore);
  if (!stores.some((s) => s.id === input.locationId))
    throw new DomainError('store_unavailable', 'exchanges are not done at this store', 422);
  const size = (await sizesFor(tx, [item], [input.locationId]))
    .get(item.orderItemId)
    ?.find((s) => s.skuId === input.toSkuId);
  if (!size) throw invalid('choose another size of the same item');
  return { order, item, size, quantity: input.quantity };
}

async function nextExchangeNo(tx: Executor, order: OrderRef): Promise<string> {
  const [n] = (await tx.execute(sql`
    select count(*)::int as n from ${schema.sizeExchanges} where order_id = ${order.id}`)) as unknown as {
    n: number;
  }[];
  return `${order.order_no}-X${Number(n?.n ?? 0) + 1}`;
}

async function insertExchange(
  tx: Tx,
  c: Checked,
  e: {
    locationId: string;
    source: 'customer' | 'desk';
    reason?: string | null;
    holdUntil?: Date | null;
    requestedBy: string;
  },
) {
  const [row] = await tx
    .insert(schema.sizeExchanges)
    .values({
      exchangeNo: await nextExchangeNo(tx, c.order),
      orderId: c.order.id,
      orderItemId: c.item.orderItemId,
      userId: c.order.user_id,
      locationId: e.locationId,
      fromSkuId: c.item.fromSkuId,
      toSkuId: c.size.skuId,
      quantity: c.quantity,
      differencePaise: c.size.diffPerUnitPaise * c.quantity,
      hsnCode: c.item.hsn,
      gstRateBp: c.item.rateBp,
      source: e.source,
      reason: e.reason?.trim().slice(0, 200) || null,
      holdUntil: e.holdUntil ?? null,
      requestedBy: e.requestedBy,
    })
    .returning();
  return row!;
}

/**
 * The parent asks for another size: it is reserved at the chosen store until they bring the
 * old one in (by end of day IST, `pickup_expiry_days` from now).
 */
export async function requestExchange(
  db: Database,
  userId: string,
  input: ExchangeRequestInput,
  now = new Date(),
): Promise<{ id: string; exchangeNo: string; holdUntil: string }> {
  const order = await orderByNo(db, input.orderNo);
  if (!order || order.user_id !== userId) throw notFound('order');
  const out = await db.transaction(async (tx) => {
    const c = await check(tx, order, input, now);
    if ((c.size.free[input.locationId] ?? 0) < c.quantity)
      throw new DomainError('insufficient_stock', 'that size is not in stock at this store', 409);
    const days = await readSetting(tx, 'pickup_expiry_days', 7, isPositiveInt);
    const holdUntil = new Date(now.getTime() + days * 86_400_000);
    const row = await insertExchange(tx, c, {
      locationId: input.locationId,
      source: 'customer',
      reason: input.reason,
      holdUntil,
      requestedBy: userId,
    });
    await applyMoves(
      tx,
      [
        {
          skuId: c.size.skuId,
          locationId: input.locationId,
          type: 'reservation',
          reserved: c.quantity,
          refType: 'exchange',
          refId: row.id,
          reason: row.exchangeNo,
        },
      ],
      { actorType: 'user', actorId: userId },
    );
    await writeAudit(tx, {
      action: 'exchange.request',
      entityType: 'size_exchange',
      entityId: row.id,
      actorType: 'user',
      actorId: userId,
      after: {
        exchangeNo: row.exchangeNo,
        orderItemId: row.orderItemId,
        from: c.item.fromSkuId,
        to: c.size.skuId,
        quantity: c.quantity,
        differencePaise: row.differencePaise,
        locationId: input.locationId,
      },
    });
    return {
      id: row.id,
      exchangeNo: row.exchangeNo,
      holdUntil: holdUntil.toISOString(),
      sku: c.size.skuId,
    };
  });
  stockChanged([out.sku]);
  return { id: out.id, exchangeNo: out.exchangeNo, holdUntil: out.holdUntil };
}

type ExchangeRow = typeof schema.sizeExchanges.$inferSelect;

async function lockExchange(tx: Executor, id: string): Promise<ExchangeRow> {
  if (!UUID.test(id)) throw notFound('exchange');
  const [row] = await tx
    .select()
    .from(schema.sizeExchanges)
    .where(sql`${schema.sizeExchanges.id} = ${id}`)
    .for('update');
  if (!row) throw notFound('exchange');
  return row;
}

async function release(
  tx: Tx,
  row: ExchangeRow,
  to: 'cancelled' | 'expired',
  actor: { actorType: 'user' | 'job'; actorId?: string | null },
) {
  await applyMoves(
    tx,
    [
      {
        skuId: row.toSkuId,
        locationId: row.locationId,
        type: 'release',
        reserved: -row.quantity,
        refType: 'exchange',
        refId: row.id,
        reason: row.exchangeNo,
      },
    ],
    actor,
  );
  await tx
    .update(schema.sizeExchanges)
    .set({ status: to, updatedAt: new Date() })
    .where(sql`${schema.sizeExchanges.id} = ${row.id}`);
  await writeAudit(tx, {
    action: `exchange.${to === 'cancelled' ? 'cancel' : 'expire'}`,
    entityType: 'size_exchange',
    entityId: row.id,
    actorType: actor.actorType,
    actorId: actor.actorId ?? null,
    before: { status: row.status },
    after: { status: to },
  });
}

/** The parent changes their mind before visiting the store: the held size is released. */
export async function cancelMyExchange(db: Database, userId: string, id: string): Promise<void> {
  const sku = await db.transaction(async (tx) => {
    const row = await lockExchange(tx, id);
    if (row.userId !== userId) throw notFound('exchange');
    if (row.status !== 'requested')
      throw new DomainError('not_open', 'this exchange is no longer open', 409);
    await release(tx, row, 'cancelled', { actorType: 'user', actorId: userId });
    return row.toSkuId;
  });
  stockChanged([sku]);
}

/** Store staff cancel an open request (e.g. the parent called). */
export async function cancelExchangeAtStore(ctx: AdminContext, id: string): Promise<void> {
  await inventoryTx(ctx, async (inv) => {
    const row = await lockExchange(inv.tx, id);
    assertAtLocation(ctx.actor, row.locationId, 'staff');
    if (row.status !== 'requested')
      throw new DomainError('not_open', 'this exchange is no longer open', 409);
    await release(inv.tx, row, 'cancelled', { actorType: 'user', actorId: ctx.actor.userId });
    stockChanged([row.toSkuId]);
  });
}

/** Job (with pickup expiry): requests not completed by `hold_until` free the held size. */
export async function expireExchanges(db: Database, now = new Date()): Promise<number> {
  const due = (await db.execute(sql`
    select id from ${schema.sizeExchanges}
     where status = 'requested' and hold_until < ${now.toISOString()}
     order by hold_until limit 200`)) as unknown as { id: string }[];
  let n = 0;
  for (const { id } of due) {
    const sku = await db.transaction(async (tx) => {
      const row = await lockExchange(tx, id);
      if (row.status !== 'requested') return null;
      await release(tx, row, 'expired', { actorType: 'job' });
      return row.toSkuId;
    });
    if (sku) {
      stockChanged([sku]);
      n++;
    }
  }
  return n;
}

function checkPayment(diff: number, payment?: ExchangePayment | null) {
  if (diff <= 0) return null;
  const method = payment?.method;
  if (!method || !(STORE_PAYMENT_METHODS as readonly string[]).includes(method))
    throw new DomainError('payment_required', 'collect the difference (cash or UPI) first', 422, {
      collectPaise: diff,
    });
  const reference = payment?.reference?.trim().slice(0, 60) || null;
  if (method === 'upi' && !reference)
    throw new DomainError('payment_required', 'enter the UPI reference number', 422, {
      collectPaise: diff,
    });
  return { method, reference };
}

/** Take the old size back, hand the new one over, settle the difference. */
async function settle(
  inv: InvTx,
  row: ExchangeRow,
  input: { condition: ExchangeCondition; payment?: ExchangePayment | null },
  pepper: string,
  now: Date,
) {
  if (input.condition !== 'resellable' && input.condition !== 'damaged')
    throw invalid('say whether the returned item can be sold again');
  const paid = checkPayment(row.differencePaise, input.payment);
  const ref = { refType: 'exchange' as const, refId: row.id, reason: row.exchangeNo };
  await inv.move([
    {
      skuId: row.fromSkuId,
      locationId: row.locationId,
      type: 'return',
      onHand: row.quantity,
      ...ref,
    },
    ...(input.condition === 'damaged'
      ? [
          {
            skuId: row.fromSkuId,
            locationId: row.locationId,
            type: 'damage' as const,
            onHand: -row.quantity,
            ...ref,
          },
        ]
      : []),
    {
      skuId: row.toSkuId,
      locationId: row.locationId,
      type: 'sale',
      onHand: -row.quantity,
      // Only online requests held the new size; walk-ins take it off the shelf.
      reserved: row.source === 'customer' ? -row.quantity : 0,
      ...ref,
    },
  ]);
  let creditId: string | null = null;
  if (row.differencePaise < 0) {
    const c = await insertCredit(
      inv.tx,
      pepper,
      {
        kind: 'credit_note',
        amountPaise: -row.differencePaise,
        userId: row.userId,
        note: `Size exchange ${row.exchangeNo}`,
      },
      inv.actorId,
    );
    creditId = c.id;
  }
  await inv.tx
    .update(schema.sizeExchanges)
    .set({
      status: 'completed',
      condition: input.condition,
      collectMethod: paid?.method ?? null,
      collectReference: paid?.reference ?? null,
      creditId,
      completedBy: inv.actorId,
      completedAt: now,
      updatedAt: now,
    })
    .where(sql`${schema.sizeExchanges.id} = ${row.id}`);
  await inv.audit({
    action: 'exchange.complete',
    entityType: 'size_exchange',
    entityId: row.id,
    before: { status: row.status },
    after: {
      exchangeNo: row.exchangeNo,
      condition: input.condition,
      differencePaise: row.differencePaise,
      collectMethod: paid?.method ?? null,
      collectReference: paid?.reference ?? null,
      creditId,
    },
  });
  if (input.condition === 'resellable')
    await fillBackorders(inv, { locationIds: [row.locationId], skuIds: [row.fromSkuId], now });
}

/** The desk completes a parent's request when they bring the old size in. */
export async function completeExchange(
  ctx: AdminContext,
  pepper: string,
  input: { exchangeId: string; condition: ExchangeCondition; payment?: ExchangePayment | null },
  now = new Date(),
): Promise<{ exchangeNo: string }> {
  return inventoryTx(ctx, async (inv) => {
    const row = await lockExchange(inv.tx, input.exchangeId);
    assertAtLocation(ctx.actor, row.locationId, 'staff');
    if (row.status !== 'requested')
      throw new DomainError('not_open', 'this exchange is no longer open', 409);
    await settle(inv, row, input, pepper, now);
    return { exchangeNo: row.exchangeNo };
  });
}

/** Walk-in: the desk looks up an order to exchange at this store. */
export async function deskExchangeOptions(
  ctx: AdminContext,
  locationId: string,
  orderNo: string,
  now = new Date(),
): Promise<ExchangePlan | null> {
  assertAtLocation(ctx.actor, locationId, 'staff');
  const order = await orderByNo(ctx.db, orderNo.trim().toUpperCase());
  if (!order) return null;
  return plan(ctx.db, order, now, { onlyStore: locationId });
}

/** Walk-in exchange done at once at the desk. */
export async function deskExchange(
  ctx: AdminContext,
  pepper: string,
  input: Omit<ExchangeRequestInput, 'reason'> & {
    condition: ExchangeCondition;
    payment?: ExchangePayment | null;
  },
  now = new Date(),
): Promise<{ exchangeNo: string; differencePaise: number }> {
  assertAtLocation(ctx.actor, input.locationId, 'staff');
  const order = await orderByNo(ctx.db, input.orderNo.trim().toUpperCase());
  if (!order) throw notFound('order');
  return inventoryTx(ctx, async (inv) => {
    const c = await check(inv.tx, order, input, now, input.locationId);
    checkPayment(c.size.diffPerUnitPaise * c.quantity, input.payment);
    const row = await insertExchange(inv.tx, c, {
      locationId: input.locationId,
      source: 'desk',
      requestedBy: ctx.actor.userId,
    });
    await settle(inv, row, input, pepper, now);
    return { exchangeNo: row.exchangeNo, differencePaise: row.differencePaise };
  });
}

/** Store desk list: open requests, and exchanges done in the last 7 days. */
export async function storeExchanges(
  ctx: AdminContext,
  locationId: string,
  now = new Date(),
): Promise<{ open: ExchangeView[]; done: ExchangeView[] }> {
  assertAtLocation(ctx.actor, locationId, 'staff');
  const since = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  const rows = (await ctx.db.execute(sql`${VIEW_SQL}
     where x.location_id = ${locationId}
       and (x.status = 'requested' or x.updated_at >= ${since})
     order by x.status = 'requested' desc, coalesce(x.completed_at, x.created_at) desc
     limit 200`)) as unknown as Record<string, unknown>[];
  const all = rows.map(toView);
  return {
    open: all.filter((x) => x.status === 'requested'),
    done: all.filter((x) => x.status !== 'requested'),
  };
}

/** Exchange money collected at a store's desk that IST day (for the till, D-162). */
export async function exchangeTakings(
  db: Executor,
  locationId: string,
  from: string,
  to: string,
): Promise<{ cash: number; upi: number; n: number }> {
  const [r] = (await db.execute(sql`
    select coalesce(sum(difference_paise) filter (where collect_method = 'cash'), 0)::int as cash,
           coalesce(sum(difference_paise) filter (where collect_method = 'upi'), 0)::int as upi,
           count(*) filter (where collect_method is not null)::int as n
      from ${schema.sizeExchanges}
     where location_id = ${locationId} and status = 'completed'
       and completed_at >= ${from} and completed_at < ${to}`)) as unknown as {
    cash: number;
    upi: number;
    n: number;
  }[];
  return { cash: Number(r?.cash ?? 0), upi: Number(r?.upi ?? 0), n: Number(r?.n ?? 0) };
}
