import { randomUUID } from 'node:crypto';
import { type Database, schema, sql, withServiceTx, writeAudit } from '@gk/db';
import { phoneSchema } from '@gk/validators';
import type { AdminContext } from '../admin/tx';
import { assertCan } from '../authz';
import { quoteShipments } from '../cart/view';
import type { PlanShipment } from '../checkout/allocate';
import { type CheckoutLine, placeOrder, type StoredPlan } from '../checkout/order';
import { DomainError, invalid, notFound } from '../errors';
import { assertAtLocation, canAtLocation } from '../inventory/ledger';
import { expandKitLines, reserveStock } from '../inventory/reservations';
import { type CartQuote, quoteCart } from '../pricing/quote';
import { uuidArray } from '../sql';
import { addDaysIst, istMidnight, istParts } from '../time';
import { type FulfilmentActor, type FulfilmentDeps, fulfilmentTx, ledgerActor } from './context';
import { STORE_PAYMENT_METHODS, type StorePaymentMethod } from './store';
import { lockShipment, transition } from './transition';

/**
 * Counter sales for walk-in customers (DECISIONS D-173). A counter sale is a normal order with
 * `channel = 'counter'`: one pickup shipment at the store, priced by the same quote as the shop
 * (offers apply, no coupons), stock reserved and then committed by walking the shipment through
 * the state machine to `delivered` in one transaction, a GST invoice, and a store payment row
 * (cash or UPI) that the till close counts. Customers are optional: a mobile number links the
 * sale to their account (made if new) so they get the bill and can ask for help or exchange a
 * size; without one the sale goes to the shop's walk-in profile.
 */
export const WALKIN_USER_ID = '00000000-0000-4000-8000-00000000c0de';
const MAX_LINES = 60;
const MAX_QTY = 99;

export interface CounterLineInput {
  skuId: string;
  quantity: number;
}

export interface CounterItem {
  skuId: string;
  skuCode: string;
  barcode: string | null;
  title: string;
  productName: string;
  pricePaise: number;
  mrpPaise: number;
  /** Free to sell here now. */
  free: number;
}

export interface CounterQuoteLine {
  skuId: string;
  skuCode: string;
  title: string;
  productName: string;
  quantity: number;
  unitMrpPaise: number;
  unitPricePaise: number;
  offerLabel: string | null;
  offerDiscountPaise: number;
  netPaise: number;
  free: number;
}

export interface CounterQuote {
  lines: CounterQuoteLine[];
  mrpPaise: number;
  offerDiscountPaise: number;
  taxPaise: number;
  totalPaise: number;
  /** Lines asking for more than the store has free. */
  short: string[];
}

export interface CounterSaleInput {
  locationId: string;
  lines: CounterLineInput[];
  payment: { method: StorePaymentMethod; reference?: string | null; tenderedPaise?: number | null };
  customer?: { phone?: string | null; name?: string | null } | null;
  /** The total the cashier showed; refused if prices changed meanwhile. */
  expectedTotalPaise?: number | null;
  /** One per sale screen: a double tap returns the same sale. */
  idempotencyKey: string;
}

export interface CounterSaleResult {
  orderId: string;
  orderNo: string;
  shipmentId: string;
  totalPaise: number;
  changePaise: number;
  method: StorePaymentMethod;
}

function cleanLines(lines: readonly CounterLineInput[]): CounterLineInput[] {
  const merged = new Map<string, number>();
  for (const l of lines) {
    if (!/^[0-9a-f-]{36}$/i.test(l.skuId)) throw invalid('unknown item');
    if (!Number.isInteger(l.quantity) || l.quantity < 1 || l.quantity > MAX_QTY)
      throw invalid(`quantity must be 1 to ${MAX_QTY}`);
    merged.set(l.skuId, (merged.get(l.skuId) ?? 0) + l.quantity);
  }
  if (!merged.size) throw invalid('add at least one item');
  if (merged.size > MAX_LINES) throw invalid('too many items in one bill');
  return [...merged].map(([skuId, quantity]) => ({
    skuId,
    quantity: Math.min(quantity, MAX_QTY),
  }));
}

/** Free stock of the given SKUs at one store (after kit expansion for virtual kits). */
async function freeHere(db: Database, locationId: string, skuIds: string[]) {
  const rows = (await db.execute(sql`
    select k.id,
           case when exists (select 1 from ${schema.kits} kt
                              where kt.sku_id = k.id and kt.stock_mode = 'virtual') then coalesce((
             select min(floor(coalesce(il.on_hand - il.reserved, 0)::numeric / c.quantity))
               from ${schema.kitComponents} c
               left join ${schema.inventoryLevels} il
                 on il.sku_id = c.component_sku_id and il.location_id = ${locationId}
              where c.kit_sku_id = k.id and not c.optional), 0)
           else coalesce((select il.on_hand - il.reserved from ${schema.inventoryLevels} il
                           where il.sku_id = k.id and il.location_id = ${locationId}), 0)
           end::int as free
      from ${schema.skus} k where k.id = any(${uuidArray(skuIds)})`)) as unknown as {
    id: string;
    free: number;
  }[];
  return new Map(rows.map((r) => [r.id, Math.max(0, Number(r.free))]));
}

/**
 * Find items for the counter: an exact barcode, SKU code or ISBN first (what a scanner types),
 * then a name search. Only active items; stock free at this store is included.
 */
export async function counterLookup(
  ctx: AdminContext,
  locationId: string,
  query: string,
): Promise<CounterItem[]> {
  assertAtLocation(ctx.actor, locationId, 'staff');
  const q = query.trim().slice(0, 80);
  if (!q) return [];
  const exact = (await ctx.db.execute(sql`
    select k.id from ${schema.skus} k join ${schema.products} p on p.id = k.product_id
     where k.active and p.status = 'active'
       and (lower(k.barcode) = lower(${q}) or lower(k.sku_code) = lower(${q})
            or (replace(p.isbn, '-', '') = replace(${q}, '-', '')
                and (select count(*) from ${schema.skus} x where x.product_id = p.id and x.active) = 1))
     limit 5`)) as unknown as { id: string }[];
  const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const ids = exact.length
    ? exact.map((r) => r.id)
    : (
        (await ctx.db.execute(sql`
          select k.id from ${schema.skus} k join ${schema.products} p on p.id = k.product_id
           where k.active and p.status = 'active'
             and (p.name ilike ${like} or k.title ilike ${like} or k.sku_code ilike ${like})
           order by p.name, k.sort limit 12`)) as unknown as { id: string }[]
      ).map((r) => r.id);
  if (!ids.length) return [];
  const [rows, free] = await Promise.all([
    ctx.db.execute(sql`
      select k.id, k.sku_code, k.barcode, k.title, p.name as product_name, k.price_paise, k.mrp_paise
        from ${schema.skus} k join ${schema.products} p on p.id = k.product_id
       where k.id = any(${uuidArray(ids)})
       order by p.name, k.sort`) as unknown as Promise<
      {
        id: string;
        sku_code: string;
        barcode: string | null;
        title: string;
        product_name: string;
        price_paise: number;
        mrp_paise: number;
      }[]
    >,
    freeHere(ctx.db, locationId, ids),
  ]);
  return rows.map((r) => ({
    skuId: r.id,
    skuCode: r.sku_code,
    barcode: r.barcode,
    title: r.title,
    productName: r.product_name,
    pricePaise: Number(r.price_paise),
    mrpPaise: Number(r.mrp_paise),
    free: free.get(r.id) ?? 0,
  }));
}

async function counterPlan(db: Database, locationId: string, lines: CounterLineInput[], now: Date) {
  const [loc] = await db
    .select({
      id: schema.locations.id,
      name: schema.locations.name,
      pincode: schema.locations.pincode,
      state: schema.locations.state,
      active: schema.locations.active,
    })
    .from(schema.locations)
    .where(sql`${schema.locations.id} = ${locationId}`);
  if (!loc?.active) throw notFound('store');
  const shipment: PlanShipment = {
    key: 'counter',
    mode: 'pickup',
    locationId,
    locationName: loc.name,
    etaMinDays: 0,
    etaMaxDays: 0,
    awaitingTransfer: false,
    openBox: false,
    readyDate: istParts(now).date,
  };
  const checkoutLines: CheckoutLine[] = lines.map((l) => {
    const cartItemId = randomUUID();
    return {
      lineId: `${cartItemId}#0`,
      cartItemId,
      skuId: l.skuId,
      quantity: l.quantity,
      shipmentKey: 'counter',
      sourceLocationId: locationId,
      deselectedComponentIds: [],
    };
  });
  const plan: StoredPlan = {
    shipTogether: false,
    shipments: [shipment],
    parts: checkoutLines.map((l) => ({
      lineId: l.cartItemId,
      skuId: l.skuId,
      quantity: l.quantity,
      shipmentKey: 'counter',
      sourceLocationId: locationId,
    })),
    transfers: [],
    problems: [],
    lines: checkoutLines,
    pincode: loc.pincode,
    deliveryState: loc.state,
  };
  return { plan, loc };
}

async function priceCounter(
  db: Parameters<typeof quoteCart>[0],
  plan: StoredPlan,
  userId: string | null,
  now: Date,
): Promise<CartQuote> {
  return quoteCart(db, {
    lines: plan.lines.map((l) => ({
      lineId: l.lineId,
      skuId: l.skuId,
      quantity: l.quantity,
      deselectedComponentIds: [],
      shipmentKey: 'counter',
    })),
    couponCode: null,
    userId,
    shipments: quoteShipments(plan, plan.deliveryState),
    now,
  });
}

function summarise(quote: CartQuote, free: Map<string, number>): CounterQuote {
  const info = new Map(quote.items.map((i) => [i.lineId, i]));
  const lines = quote.lines.map((l) => {
    const it = info.get(l.lineId)!;
    return {
      skuId: l.skuId,
      skuCode: it.skuCode,
      title: it.title,
      productName: it.productName,
      quantity: l.quantity,
      unitMrpPaise: l.unitMrpPaise,
      unitPricePaise: l.unitPricePaise,
      offerLabel: l.offers[0]?.label ?? l.offers[0]?.campaignName ?? null,
      offerDiscountPaise: l.offerDiscountPaise,
      netPaise: l.netPaise,
      free: free.get(l.skuId) ?? 0,
    };
  });
  const t = quote.totals;
  return {
    lines,
    mrpPaise: t.mrpPaise,
    offerDiscountPaise: t.offerDiscountPaise,
    taxPaise: t.cgstPaise + t.sgstPaise + t.igstPaise,
    totalPaise: t.totalPaise,
    short: lines.filter((l) => l.quantity > l.free).map((l) => l.skuId),
  };
}

/** The bill as it stands: server prices (offers included), GST, and stock free here. */
export async function counterQuote(
  ctx: AdminContext,
  locationId: string,
  input: CounterLineInput[],
  opts: { now?: Date } = {},
): Promise<CounterQuote> {
  assertAtLocation(ctx.actor, locationId, 'staff');
  const now = opts.now ?? new Date();
  const lines = cleanLines(input);
  const { plan } = await counterPlan(ctx.db, locationId, lines, now);
  const [quote, free] = await Promise.all([
    priceCounter(ctx.db, plan, null, now),
    freeHere(
      ctx.db,
      locationId,
      lines.map((l) => l.skuId),
    ),
  ]);
  return summarise(quote, free);
}

/** The customer's profile: found or made by mobile number, else the shared walk-in profile. */
async function counterCustomer(
  tx: Parameters<Parameters<Database['transaction']>[0]>[0],
  customer: CounterSaleInput['customer'],
): Promise<{ userId: string; linked: boolean }> {
  const raw = customer?.phone?.trim();
  const name = customer?.name?.trim().slice(0, 80) || null;
  if (raw) {
    const parsed = phoneSchema.safeParse(raw);
    if (!parsed.success) throw invalid('enter a valid 10-digit mobile number');
    const phone = parsed.data;
    const [row] = (await tx.execute(sql`
      insert into ${schema.profiles} (id, phone, full_name)
      values (${randomUUID()}, ${phone}, ${name})
      on conflict (phone) do update
        set full_name = coalesce(${schema.profiles.fullName}, excluded.full_name), updated_at = now()
      returning id, is_blocked`)) as unknown as { id: string; is_blocked: boolean }[];
    return { userId: row!.id, linked: true };
  }
  await tx.execute(sql`
    insert into ${schema.profiles} (id, full_name) values (${WALKIN_USER_ID}, 'Walk-in customer')
    on conflict (id) do nothing`);
  return { userId: WALKIN_USER_ID, linked: false };
}

/**
 * Ring up a counter sale: one transaction from price check to delivered (see the module note).
 * Fails with `insufficient_stock` when the shelf count is short, `price_changed` when the
 * total moved since the cashier showed it, and `payment_required` for UPI without a reference
 * or cash short of the total.
 */
export async function counterSale(
  deps: FulfilmentDeps,
  actor: FulfilmentActor & { kind: 'user' },
  input: CounterSaleInput,
  opts: { now?: Date } = {},
): Promise<CounterSaleResult> {
  assertAtLocation(actor.user, input.locationId, 'staff');
  const key = input.idempotencyKey.trim();
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(key)) throw invalid('invalid sale key');
  const method = input.payment.method;
  if (!(STORE_PAYMENT_METHODS as readonly string[]).includes(method))
    throw invalid('choose cash or UPI');
  const reference = input.payment.reference?.trim().slice(0, 60) || null;
  const lines = cleanLines(input.lines);
  const now = opts.now ?? new Date();
  const sessionKey = `counter-${key}`;

  const done = await saleFor(deps.db, sessionKey);
  if (done) return done;

  const { plan } = await counterPlan(deps.db, input.locationId, lines, now);
  try {
    return await fulfilmentTx(
      deps,
      actor,
      async (fx) => {
        const { userId, linked } = await counterCustomer(fx.tx, input.customer);
        const quote = await priceCounter(fx.tx, plan, linked ? userId : null, now);
        const total = quote.totals.totalPaise;
        if (input.expectedTotalPaise != null && input.expectedTotalPaise !== total)
          throw new DomainError('price_changed', 'the total changed; check the bill again', 409, {
            totalPaise: total,
          });
        if (total > 0 && method === 'upi' && !reference)
          throw new DomainError('payment_required', 'enter the UPI reference number', 422, {
            collectPaise: total,
          });
        const tendered = input.payment.tenderedPaise ?? null;
        if (method === 'cash' && tendered != null && tendered < total)
          throw new DomainError('payment_required', 'the cash given is less than the total', 422, {
            collectPaise: total,
          });

        const [cart] = await fx.tx
          .insert(schema.carts)
          .values({ status: 'converted', guestToken: sessionKey, pincode: plan.pincode })
          .returning({ id: schema.carts.id });
        const [session] = await fx.tx
          .insert(schema.checkoutSessions)
          .values({
            cartId: cart!.id,
            userId,
            status: 'paid',
            pricingSnapshot: quote,
            allocationPlan: plan,
            totalPaise: total,
            paymentMode: 'pay_at_store',
            expiresAt: now,
            idempotencyKey: sessionKey,
          })
          .returning();
        const stock = await expandKitLines(
          fx.tx,
          plan.lines.map((l) => ({
            skuId: l.skuId,
            locationId: input.locationId,
            quantity: l.quantity,
          })),
        );
        const la = ledgerActor(actor);
        const reserved = await reserveStock(fx.tx, {
          checkoutSessionId: session!.id,
          lines: stock,
          expiresAt: new Date(now.getTime() + 10 * 60_000),
          actor: la,
        });
        reserved.skuIds.forEach((s) => fx.skus.add(s));
        const placed = await placeOrder(fx.tx, session!, {
          pepper: deps.pepper,
          actor: la,
          now,
          counter: true,
        });
        const shipmentId = placed.shipmentIds[0]!;
        if (total > 0)
          await fx.tx.insert(schema.payments).values({
            checkoutSessionId: session!.id,
            orderId: placed.orderId,
            provider: 'store',
            providerOrderId: placed.orderNo,
            providerPaymentId: reference ? `store-upi-${reference}` : null,
            status: 'captured',
            amountPaise: total,
            method,
            capturedAt: now,
            raw: { collectedBy: actor.user.userId, locationId: input.locationId, counter: true },
          });
        const locked = await lockShipment(fx, shipmentId);
        for (const to of ['packing', 'ready_for_pickup', 'delivered'] as const)
          await transition(fx, locked, {
            to,
            reason: 'counter sale',
            meta: { counter: true },
            onlyAs: ['staff', 'admin'],
            quiet: true,
          });
        const changePaise = method === 'cash' && tendered != null ? tendered - total : 0;
        await fx.audit({
          action: 'counter.sale',
          entityType: 'order',
          entityId: placed.orderId,
          after: {
            orderNo: placed.orderNo,
            locationId: input.locationId,
            totalPaise: total,
            method,
            reference,
            lines: lines.length,
            customer: linked ? userId : null,
          },
        });
        return {
          orderId: placed.orderId,
          orderNo: placed.orderNo,
          shipmentId,
          totalPaise: total,
          changePaise,
          method,
        };
      },
      { now },
    );
  } catch (e) {
    // Two taps raced: the other one committed the sale.
    const again = await saleFor(deps.db, sessionKey);
    if (again) return again;
    throw e;
  }
}

async function saleFor(db: Database, sessionKey: string): Promise<CounterSaleResult | null> {
  const [r] = (await db.execute(sql`
    select o.id, o.order_no, o.total_paise, s.id as shipment_id,
           coalesce(p.method, 'cash') as method
      from ${schema.checkoutSessions} cs
      join ${schema.orders} o on o.checkout_session_id = cs.id
      join ${schema.shipments} s on s.order_id = o.id
      left join ${schema.payments} p on p.order_id = o.id and p.provider = 'store'
     where cs.idempotency_key = ${sessionKey} limit 1`)) as unknown as {
    id: string;
    order_no: string;
    total_paise: number;
    shipment_id: string;
    method: StorePaymentMethod;
  }[];
  return r
    ? {
        orderId: r.id,
        orderNo: r.order_no,
        shipmentId: r.shipment_id,
        totalPaise: Number(r.total_paise),
        changePaise: 0,
        method: r.method,
      }
    : null;
}

export interface CounterSaleRow {
  orderId: string;
  orderNo: string;
  shipmentId: string;
  placedAt: string;
  items: number;
  totalPaise: number;
  method: string;
  reference: string | null;
  cashier: string | null;
  customer: string | null;
}

/** A store's counter sales on one IST day, newest first (with the day's totals by method). */
export async function counterSales(
  ctx: AdminContext,
  locationId: string,
  date: string,
): Promise<{ rows: CounterSaleRow[]; cashPaise: number; upiPaise: number }> {
  if (!canAtLocation(ctx.actor, locationId, 'staff')) assertCan(ctx.actor, 'reports.read');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw invalid('invalid date');
  const start = istMidnight(date);
  const end = istMidnight(addDaysIst(date, 1));
  const rows = (await ctx.db.execute(sql`
    select o.id, o.order_no, s.id as shipment_id, o.placed_at, o.total_paise,
           (select coalesce(sum(oi.quantity), 0) from ${schema.orderItems} oi where oi.order_id = o.id)::int as items,
           coalesce(p.method, 'cash') as method,
           nullif(regexp_replace(coalesce(p.provider_payment_id, ''), '^store-upi-', ''), '') as reference,
           c.full_name as cashier,
           case when o.user_id = ${WALKIN_USER_ID} then null
                else coalesce(u.full_name, '••' || right(u.phone, 4)) end as customer
      from ${schema.orders} o
      join ${schema.shipments} s on s.order_id = o.id
      left join ${schema.payments} p on p.order_id = o.id and p.provider = 'store'
      left join ${schema.profiles} c on c.id = (p.raw->>'collectedBy')::uuid
      left join ${schema.profiles} u on u.id = o.user_id
     where o.channel = 'counter' and s.location_id = ${locationId}
       and o.placed_at >= ${start.toISOString()} and o.placed_at < ${end.toISOString()}
     order by o.placed_at desc limit 300`)) as unknown as {
    id: string;
    order_no: string;
    shipment_id: string;
    placed_at: string | Date;
    total_paise: number;
    items: number;
    method: string;
    reference: string | null;
    cashier: string | null;
    customer: string | null;
  }[];
  const out = rows.map((r) => ({
    orderId: r.id,
    orderNo: r.order_no,
    shipmentId: r.shipment_id,
    placedAt: new Date(r.placed_at).toISOString(),
    items: Number(r.items),
    totalPaise: Number(r.total_paise),
    method: r.method,
    reference: r.reference,
    cashier: r.cashier,
    customer: r.customer,
  }));
  const by = (m: string) => out.filter((r) => r.method === m).reduce((a, r) => a + r.totalPaise, 0);
  return { rows: out, cashPaise: by('cash'), upiPaise: by('upi') };
}

/** Set or clear a SKU's printed barcode (store managers and admins; audited). */
export async function setSkuBarcode(
  ctx: AdminContext,
  locationId: string,
  skuId: string,
  barcode: string | null,
) {
  assertAtLocation(ctx.actor, locationId, 'manager');
  const code = barcode?.trim() || null;
  if (code && !/^[0-9A-Za-z-]{4,32}$/.test(code))
    throw invalid('a barcode is 4 to 32 letters, digits or dashes');
  await withServiceTx(ctx.db, async (tx) => {
    const [before] = await tx
      .select({ barcode: schema.skus.barcode })
      .from(schema.skus)
      .where(sql`${schema.skus.id} = ${skuId}`);
    if (!before) throw notFound('item');
    if (code) {
      const [clash] = await tx
        .select({ id: schema.skus.id })
        .from(schema.skus)
        .where(
          sql`lower(${schema.skus.barcode}) = lower(${code}) and ${schema.skus.id} <> ${skuId}`,
        );
      if (clash) throw new DomainError('conflict', 'another item already has this barcode', 409);
    }
    await tx
      .update(schema.skus)
      .set({ barcode: code, updatedAt: sql`now()` })
      .where(sql`${schema.skus.id} = ${skuId}`);
    await writeAudit(tx, {
      actorType: 'user',
      actorId: ctx.actor.userId,
      action: 'sku.barcode',
      entityType: 'sku',
      entityId: skuId,
      before: { barcode: before.barcode },
      after: { barcode: code },
    });
  });
}
