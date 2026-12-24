import { randomUUID } from 'node:crypto';
import {
  type Database,
  type Executor,
  schema,
  sql,
  type Tx,
  withServiceTx,
  writeAudit,
} from '@gk/db';
import {
  type BulkPaymentInput,
  bulkPaymentSchema,
  type BulkQuoteInput,
  bulkQuoteSchema,
  type BulkRequestInput,
  bulkRequestSchema,
  type BulkStatus,
  type InstitutionAccountInput,
  institutionAccountSchema,
} from '@gk/validators';
import type { AdminContext } from '../admin/tx';
import { assertCan, can } from '../authz';
import { quoteShipments } from '../cart/view';
import type { PlanShipment } from '../checkout/allocate';
import { type CheckoutLine, placeOrder, type StoredPlan } from '../checkout/order';
import { DomainError, invalid, notFound } from '../errors';
import {
  type FulfilmentActor,
  type FulfilmentDeps,
  fulfilmentTx,
  ledgerActor,
} from '../fulfilment/context';
import { expandKitLines, reserveStock } from '../inventory/reservations';
import { enqueueNotices } from '../notifications/enqueue';
import { type CartQuote, quoteCart } from '../pricing/quote';
import { uuidArray } from '../sql';
import { addDaysIst, istParts } from '../time';

/**
 * Bulk orders for schools and coaching centres (DECISIONS D-180). An institution (any signed-in
 * customer) asks for a quote: items, quantities, a store to collect from. An admin prices each
 * line (GST-inclusive per unit), picks the store, a valid-until date and whether it may be paid
 * later on the institution's credit. The institution accepts before the date, which places one
 * normal order at that store (pickup, stock reserved, pickup code, GST invoice with its GSTIN),
 * priced by the pricing engine with the agreed prices and no offers or coupons. Payment: at the
 * store or through a payment link (`pay_at_store`), or "on account" within the credit limit,
 * settled later by bank transfer or cheque that an admin records.
 */

export interface BulkLine {
  id: string;
  skuId: string;
  skuCode: string;
  title: string;
  productName: string;
  quantity: number;
  shelfPricePaise: number;
  unitPricePaise: number | null;
  lineTotalPaise: number | null;
  /** Free stock at the quote's store (admins only; null for the institution). */
  free: number | null;
}

export interface BulkQuoteView {
  id: string;
  quoteNo: string;
  userId: string;
  institutionName: string;
  gstin: string | null;
  contactName: string;
  phone: string;
  email: string | null;
  locationId: string | null;
  locationName: string | null;
  neededBy: string | null;
  message: string;
  /** `quoted` past its valid-until date reads as `expired`. */
  status: BulkStatus;
  validUntil: string | null;
  adminNote: string;
  onAccount: boolean;
  quotedAt: string | null;
  acceptedAt: string | null;
  orderId: string | null;
  orderNo: string | null;
  dueOn: string | null;
  paidPaise: number;
  createdAt: string;
  lines: BulkLine[];
  /** Pricing-engine totals once every line has a price. */
  totals: { taxablePaise: number; taxPaise: number; totalPaise: number } | null;
  shelfTotalPaise: number;
}

export interface InstitutionAccount {
  userId: string;
  name: string;
  gstin: string | null;
  billingAddress: string | null;
  creditLimitPaise: number;
  creditDays: number;
  outstandingPaise: number;
  availablePaise: number;
}

const effective = (status: BulkStatus, validUntil: string | null, today: string): BulkStatus =>
  status === 'quoted' && validUntil && validUntil < today ? 'expired' : status;

async function nextQuoteNo(tx: Tx): Promise<string> {
  const [r] = (await tx.execute(
    sql`select 'BQ-' || lpad(nextval('public.bulk_quote_no_seq')::text, 5, '0') as no`,
  )) as unknown as { no: string }[];
  return r!.no;
}

/** An institution asks for a quote. */
export async function requestBulkQuote(db: Database, userId: string, raw: BulkRequestInput) {
  const input = bulkRequestSchema.parse(raw);
  const merged = new Map<string, number>();
  for (const l of input.lines)
    merged.set(l.skuId, Math.min((merged.get(l.skuId) ?? 0) + l.quantity, 10_000));
  return withServiceTx(db, async (tx) => {
    const open = (await tx.execute(sql`
      select count(*)::int as n from ${schema.bulkQuotes}
       where user_id = ${userId} and status = 'requested'`)) as unknown as { n: number }[];
    if (Number(open[0]?.n ?? 0) >= 5)
      throw invalid('you have 5 requests waiting; we will reply to those first');
    const ids = [...merged.keys()];
    const ok = (await tx.execute(sql`
      select k.id from ${schema.skus} k join ${schema.products} p on p.id = k.product_id
       where k.id = any(${uuidArray(ids)}) and k.active and p.status = 'active'`)) as unknown as {
      id: string;
    }[];
    if (ok.length !== ids.length) throw invalid('an item is no longer sold');
    if (input.locationId) {
      const [loc] = await tx
        .select({ active: schema.locations.active, type: schema.locations.type })
        .from(schema.locations)
        .where(sql`${schema.locations.id} = ${input.locationId}`);
      if (!loc?.active) throw invalid('choose a store');
    }
    const quoteNo = await nextQuoteNo(tx);
    const [q] = await tx
      .insert(schema.bulkQuotes)
      .values({
        quoteNo,
        userId,
        institutionName: input.institutionName,
        gstin: input.gstin ?? null,
        contactName: input.contactName,
        phone: input.phone,
        email: input.email ?? null,
        locationId: input.locationId ?? null,
        neededBy: input.neededBy ?? null,
        message: input.message,
      })
      .returning({ id: schema.bulkQuotes.id });
    await tx
      .insert(schema.bulkQuoteItems)
      .values(
        [...merged].map(([skuId, quantity], sort) => ({ quoteId: q!.id, skuId, quantity, sort })),
      );
    await writeAudit(tx, {
      actorType: 'user',
      actorId: userId,
      action: 'bulk.request',
      entityType: 'bulk_quote',
      entityId: q!.id,
      after: { quoteNo, lines: merged.size, institution: input.institutionName },
    });
    return { id: q!.id, quoteNo };
  });
}

function bulkPlan(
  loc: { id: string; name: string; pincode: string; state: string },
  lines: { skuId: string; quantity: number }[],
  now: Date,
): StoredPlan {
  const shipment: PlanShipment = {
    key: 'bulk',
    mode: 'pickup',
    locationId: loc.id,
    locationName: loc.name,
    etaMinDays: 0,
    etaMaxDays: 2,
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
      shipmentKey: 'bulk',
      sourceLocationId: loc.id,
      deselectedComponentIds: [],
    };
  });
  return {
    shipTogether: false,
    shipments: [shipment],
    parts: checkoutLines.map((l) => ({
      lineId: l.cartItemId,
      skuId: l.skuId,
      quantity: l.quantity,
      shipmentKey: 'bulk',
      sourceLocationId: loc.id,
    })),
    transfers: [],
    problems: [],
    lines: checkoutLines,
    pincode: loc.pincode,
    deliveryState: loc.state,
  };
}

/** Price a quote through the pricing engine: agreed prices, no offers, no coupon, pickup. */
async function priceBulk(
  db: Executor,
  plan: StoredPlan,
  prices: Map<string, number>,
  userId: string,
  now: Date,
): Promise<CartQuote> {
  return quoteCart(db, {
    lines: plan.lines.map((l) => ({
      lineId: l.lineId,
      skuId: l.skuId,
      quantity: l.quantity,
      deselectedComponentIds: [],
      shipmentKey: 'bulk',
      agreedUnitPricePaise: prices.get(l.skuId)!,
    })),
    couponCode: null,
    userId,
    shipments: quoteShipments(plan, plan.deliveryState),
    noOffers: true,
    now,
  });
}

async function loadLocation(db: Executor, id: string) {
  const [loc] = await db
    .select({
      id: schema.locations.id,
      name: schema.locations.name,
      pincode: schema.locations.pincode,
      state: schema.locations.state,
      active: schema.locations.active,
    })
    .from(schema.locations)
    .where(sql`${schema.locations.id} = ${id}`);
  if (!loc?.active) throw invalid('the store is not open');
  return loc;
}

async function loadQuote(
  db: Executor,
  id: string,
  opts: { now: Date; withStock: boolean; userId?: string },
): Promise<BulkQuoteView> {
  const [q] = (await db.execute(sql`
    select q.*, q.valid_until::text as valid_until_s, q.needed_by::text as needed_by_s, q.due_on::text as due_on_s,
           l.name as location_name, o.order_no
      from ${schema.bulkQuotes} q
      left join ${schema.locations} l on l.id = q.location_id
      left join ${schema.orders} o on o.id = q.order_id
     where q.id = ${id} ${opts.userId ? sql`and q.user_id = ${opts.userId}` : sql``}`)) as unknown as Record<
    string,
    unknown
  >[];
  if (!q) throw notFound('quote');
  const locationId = (q.location_id as string | null) ?? null;
  const items = (await db.execute(sql`
    select i.id, i.sku_id, k.sku_code, k.title, p.name as product_name, i.quantity, i.unit_price_paise,
           k.price_paise,
           ${
             opts.withStock && locationId
               ? sql`coalesce((select il.on_hand - il.reserved from ${schema.inventoryLevels} il
                               where il.sku_id = i.sku_id and il.location_id = ${locationId}), 0)::int`
               : sql`null::int`
           } as free
      from ${schema.bulkQuoteItems} i
      join ${schema.skus} k on k.id = i.sku_id join ${schema.products} p on p.id = k.product_id
     where i.quote_id = ${id} order by i.sort, p.name`)) as unknown as {
    id: string;
    sku_id: string;
    sku_code: string;
    title: string;
    product_name: string;
    quantity: number;
    unit_price_paise: number | null;
    price_paise: number;
    free: number | null;
  }[];
  const lines: BulkLine[] = items.map((i) => ({
    id: i.id,
    skuId: i.sku_id,
    skuCode: i.sku_code,
    title: i.title,
    productName: i.product_name,
    quantity: Number(i.quantity),
    shelfPricePaise: Number(i.price_paise),
    unitPricePaise: i.unit_price_paise == null ? null : Number(i.unit_price_paise),
    lineTotalPaise:
      i.unit_price_paise == null ? null : Number(i.unit_price_paise) * Number(i.quantity),
    free: i.free == null ? null : Number(i.free),
  }));
  let totals: BulkQuoteView['totals'] = null;
  if (locationId && lines.length && lines.every((l) => l.unitPricePaise != null)) {
    const loc = await loadLocation(db, locationId).catch(() => null);
    if (loc) {
      const plan = bulkPlan(loc, lines, opts.now);
      const quote = await priceBulk(
        db,
        plan,
        new Map(lines.map((l) => [l.skuId, l.unitPricePaise!])),
        q.user_id as string,
        opts.now,
      ).catch(() => null);
      if (quote) {
        const t = quote.totals;
        const tax = t.cgstPaise + t.sgstPaise + t.igstPaise;
        totals = { taxablePaise: t.totalPaise - tax, taxPaise: tax, totalPaise: t.totalPaise };
      }
    }
  }
  const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
  const today = istParts(opts.now).date;
  return {
    id,
    quoteNo: q.quote_no as string,
    userId: q.user_id as string,
    institutionName: q.institution_name as string,
    gstin: (q.gstin as string | null) ?? null,
    contactName: q.contact_name as string,
    phone: q.phone as string,
    email: (q.email as string | null) ?? null,
    locationId,
    locationName: (q.location_name as string | null) ?? null,
    neededBy: (q.needed_by_s as string | null) ?? null,
    message: q.message as string,
    status: effective(q.status as BulkStatus, (q.valid_until_s as string | null) ?? null, today),
    validUntil: (q.valid_until_s as string | null) ?? null,
    adminNote: q.admin_note as string,
    onAccount: !!q.on_account,
    quotedAt: iso(q.quoted_at),
    acceptedAt: iso(q.accepted_at),
    orderId: (q.order_id as string | null) ?? null,
    orderNo: (q.order_no as string | null) ?? null,
    dueOn: (q.due_on_s as string | null) ?? null,
    paidPaise: Number(q.paid_paise ?? 0),
    createdAt: iso(q.created_at)!,
    lines,
    totals,
    shelfTotalPaise: lines.reduce((a, l) => a + l.shelfPricePaise * l.quantity, 0),
  };
}

export interface BulkListRow {
  id: string;
  quoteNo: string;
  institutionName: string;
  status: BulkStatus;
  lines: number;
  units: number;
  quotedPaise: number | null;
  createdAt: string;
  validUntil: string | null;
  orderNo: string | null;
  onAccount: boolean;
  duePaise: number;
  dueOn: string | null;
  overdue: boolean;
}

async function listQuotes(
  db: Executor,
  where: ReturnType<typeof sql>,
  now: Date,
): Promise<BulkListRow[]> {
  const today = istParts(now).date;
  const rows = (await db.execute(sql`
    select q.id, q.quote_no, q.institution_name, q.status, q.created_at, q.valid_until::text as valid_until,
           q.on_account, q.due_on::text as due_on, q.paid_paise, o.order_no, o.status as order_status,
           o.total_paise as order_total,
           count(i.id)::int as lines, coalesce(sum(i.quantity), 0)::int as units,
           case when bool_and(i.unit_price_paise is not null)
                then sum(i.unit_price_paise::bigint * i.quantity) end as quoted
      from ${schema.bulkQuotes} q
      left join ${schema.bulkQuoteItems} i on i.quote_id = q.id
      left join ${schema.orders} o on o.id = q.order_id
     where ${where}
     group by q.id, o.order_no, o.status, o.total_paise
     order by q.created_at desc limit 300`)) as unknown as {
    id: string;
    quote_no: string;
    institution_name: string;
    status: BulkStatus;
    created_at: Date | string;
    valid_until: string | null;
    on_account: boolean;
    due_on: string | null;
    paid_paise: number;
    order_no: string | null;
    order_status: string | null;
    order_total: number | null;
    lines: number;
    units: number;
    quoted: string | number | null;
  }[];
  return rows.map((r) => {
    const due =
      r.on_account && r.order_total != null && r.order_status !== 'cancelled'
        ? Math.max(Number(r.order_total) - Number(r.paid_paise), 0)
        : 0;
    return {
      id: r.id,
      quoteNo: r.quote_no,
      institutionName: r.institution_name,
      status: effective(r.status, r.valid_until, today),
      lines: Number(r.lines),
      units: Number(r.units),
      quotedPaise: r.quoted == null ? null : Number(r.quoted),
      createdAt: new Date(r.created_at).toISOString(),
      validUntil: r.valid_until,
      orderNo: r.order_no,
      onAccount: r.on_account,
      duePaise: due,
      dueOn: r.due_on,
      overdue: due > 0 && !!r.due_on && r.due_on < today,
    };
  });
}

export async function myBulkQuotes(db: Database, userId: string, opts: { now?: Date } = {}) {
  return listQuotes(db, sql`q.user_id = ${userId}`, opts.now ?? new Date());
}

export async function myBulkQuote(
  db: Database,
  userId: string,
  id: string,
  opts: { now?: Date } = {},
) {
  return loadQuote(db, id, { now: opts.now ?? new Date(), withStock: false, userId });
}

export async function adminBulkQuotes(
  ctx: AdminContext,
  opts: { status?: 'open' | 'all' | 'due'; now?: Date } = {},
) {
  assertCan(ctx.actor, 'bulk.manage');
  const where =
    opts.status === 'all'
      ? sql`true`
      : opts.status === 'due'
        ? sql`q.on_account and q.status = 'accepted'`
        : sql`q.status in ('requested', 'quoted')`;
  return listQuotes(ctx.db, where, opts.now ?? new Date());
}

export async function adminBulkQuote(ctx: AdminContext, id: string, opts: { now?: Date } = {}) {
  assertCan(ctx.actor, 'bulk.manage');
  return loadQuote(ctx.db, id, { now: opts.now ?? new Date(), withStock: true });
}

/** Requests waiting for a price (dashboard notice). */
export async function openBulkRequests(ctx: AdminContext): Promise<number> {
  if (!can(ctx.actor, 'bulk.manage')) return 0;
  const [r] = (await ctx.db.execute(sql`
    select count(*)::int as n from ${schema.bulkQuotes} where status = 'requested'`)) as unknown as {
    n: number;
  }[];
  return Number(r?.n ?? 0);
}

/** An admin prices a request (or re-prices a quote not yet accepted) and tells the institution. */
export async function quoteBulk(ctx: AdminContext, raw: BulkQuoteInput, opts: { now?: Date } = {}) {
  assertCan(ctx.actor, 'bulk.manage');
  const input = bulkQuoteSchema.parse(raw);
  const now = opts.now ?? new Date();
  if (input.validUntil < istParts(now).date) throw invalid('valid until must be today or later');
  await loadLocation(ctx.db, input.locationId);
  return withServiceTx(ctx.db, async (tx) => {
    const [q] = (await tx.execute(sql`
      select id, quote_no, user_id, status from ${schema.bulkQuotes} where id = ${input.quoteId} for update`)) as unknown as {
      id: string;
      quote_no: string;
      user_id: string;
      status: BulkStatus;
    }[];
    if (!q) throw notFound('quote');
    if (q.status !== 'requested' && q.status !== 'quoted')
      throw new DomainError('conflict', `quote ${q.quote_no} is ${q.status}`, 409);
    const items = (await tx.execute(sql`
      select id from ${schema.bulkQuoteItems} where quote_id = ${q.id}`)) as unknown as {
      id: string;
    }[];
    const given = new Map(input.lines.map((l) => [l.itemId, l]));
    if (items.length !== given.size || items.some((i) => !given.has(i.id)))
      throw invalid('price every line of the request');
    for (const l of input.lines)
      await tx.execute(sql`
        update ${schema.bulkQuoteItems} set quantity = ${l.quantity}, unit_price_paise = ${l.unitPricePaise}
         where id = ${l.itemId} and quote_id = ${q.id}`);
    if (input.onAccount) {
      const [acct] = await tx
        .select({ userId: schema.institutionAccounts.userId })
        .from(schema.institutionAccounts)
        .where(sql`${schema.institutionAccounts.userId} = ${q.user_id}`);
      if (!acct) throw invalid('set up a credit account for this institution first');
    }
    await tx.execute(sql`
      update ${schema.bulkQuotes}
         set status = 'quoted', location_id = ${input.locationId}, valid_until = ${input.validUntil}::date,
             on_account = ${input.onAccount}, admin_note = ${input.adminNote},
             quoted_by = ${ctx.actor.userId}, quoted_at = ${now.toISOString()}, updated_at = now()
       where id = ${q.id}`);
    const view = await loadQuote(tx, q.id, { now, withStock: false });
    await writeAudit(tx, {
      actorType: 'user',
      actorId: ctx.actor.userId,
      ip: ctx.ip ?? null,
      action: 'bulk.quote',
      entityType: 'bulk_quote',
      entityId: q.id,
      before: { status: q.status },
      after: {
        status: 'quoted',
        totalPaise: view.totals?.totalPaise ?? null,
        validUntil: input.validUntil,
        onAccount: input.onAccount,
        lines: input.lines.map((l) => ({
          itemId: l.itemId,
          quantity: l.quantity,
          unitPricePaise: l.unitPricePaise,
        })),
      },
    });
    await enqueueNotices(tx, [
      {
        userId: q.user_id,
        templateKey: 'bulk.quoted',
        payload: {
          quoteId: q.id,
          title: q.quote_no,
          totalPaise: view.totals?.totalPaise ?? 0,
          message: `Valid until ${input.validUntil}.`,
          path: `/account/bulk/${q.id}`,
        },
      },
    ]);
    return view;
  });
}

/** An admin declines a request (with a note the institution sees). */
export async function declineBulkQuote(ctx: AdminContext, id: string, note: string) {
  assertCan(ctx.actor, 'bulk.manage');
  await setStatus(
    ctx.db,
    id,
    ['requested', 'quoted'],
    'declined',
    ctx.actor.userId,
    note.trim().slice(0, 1000),
  );
}

/** The institution withdraws its request or a quote it does not want. */
export async function cancelMyBulkQuote(db: Database, userId: string, id: string) {
  await setStatus(db, id, ['requested', 'quoted'], 'cancelled', userId, null, userId);
}

async function setStatus(
  db: Database,
  id: string,
  from: BulkStatus[],
  to: BulkStatus,
  actorId: string,
  note: string | null,
  ownerId?: string,
) {
  await withServiceTx(db, async (tx) => {
    const [q] = (await tx.execute(sql`
      select id, status, user_id from ${schema.bulkQuotes} where id = ${id} for update`)) as unknown as {
      id: string;
      status: BulkStatus;
      user_id: string;
    }[];
    if (!q || (ownerId && q.user_id !== ownerId)) throw notFound('quote');
    if (!from.includes(q.status))
      throw new DomainError('conflict', `this quote is ${q.status}`, 409);
    await tx.execute(sql`
      update ${schema.bulkQuotes}
         set status = ${to}, admin_note = coalesce(${note}, admin_note), updated_at = now()
       where id = ${id}`);
    await writeAudit(tx, {
      actorType: 'user',
      actorId,
      action: `bulk.${to}`,
      entityType: 'bulk_quote',
      entityId: id,
      before: { status: q.status },
      after: { status: to, note },
    });
  });
}

/** Outstanding on-account balance of an institution: accepted, not cancelled, not yet paid. */
async function outstanding(db: Executor, userId: string): Promise<number> {
  const [r] = (await db.execute(sql`
    select coalesce(sum(greatest(o.total_paise - q.paid_paise, 0)), 0)::bigint as n
      from ${schema.bulkQuotes} q join ${schema.orders} o on o.id = q.order_id
     where q.user_id = ${userId} and q.on_account and q.status = 'accepted' and o.status <> 'cancelled'`)) as unknown as {
    n: string | number;
  }[];
  return Number(r?.n ?? 0);
}

export async function institutionAccount(
  db: Executor,
  userId: string,
): Promise<InstitutionAccount | null> {
  const [a] = await db
    .select()
    .from(schema.institutionAccounts)
    .where(sql`${schema.institutionAccounts.userId} = ${userId}`);
  if (!a) return null;
  const owed = await outstanding(db, userId);
  return {
    userId,
    name: a.name,
    gstin: a.gstin,
    billingAddress: a.billingAddress,
    creditLimitPaise: a.creditLimitPaise,
    creditDays: a.creditDays,
    outstandingPaise: owed,
    availablePaise: Math.max(a.creditLimitPaise - owed, 0),
  };
}

export async function listInstitutionAccounts(
  ctx: AdminContext,
): Promise<(InstitutionAccount & { phone: string | null; email: string | null })[]> {
  assertCan(ctx.actor, 'bulk.manage');
  const rows = (await ctx.db.execute(sql`
    select a.user_id, p.phone, p.email from ${schema.institutionAccounts} a
      join ${schema.profiles} p on p.id = a.user_id order by a.name`)) as unknown as {
    user_id: string;
    phone: string | null;
    email: string | null;
  }[];
  const out = [];
  for (const r of rows) {
    const a = await institutionAccount(ctx.db, r.user_id);
    if (a) out.push({ ...a, phone: r.phone, email: r.email });
  }
  return out;
}

/** Create or change an institution's credit account (admins; audited). */
export async function saveInstitutionAccount(ctx: AdminContext, raw: InstitutionAccountInput) {
  assertCan(ctx.actor, 'bulk.manage');
  const input = institutionAccountSchema.parse(raw);
  await withServiceTx(ctx.db, async (tx) => {
    const [user] = await tx
      .select({ id: schema.profiles.id })
      .from(schema.profiles)
      .where(sql`${schema.profiles.id} = ${input.userId}`);
    if (!user) throw notFound('customer');
    const [before] = await tx
      .select()
      .from(schema.institutionAccounts)
      .where(sql`${schema.institutionAccounts.userId} = ${input.userId}`);
    const values = {
      name: input.name,
      gstin: input.gstin ?? null,
      billingAddress: input.billingAddress ?? null,
      creditLimitPaise: input.creditLimitPaise,
      creditDays: input.creditDays,
    };
    await tx
      .insert(schema.institutionAccounts)
      .values({ userId: input.userId, ...values })
      .onConflictDoUpdate({
        target: schema.institutionAccounts.userId,
        set: { ...values, updatedAt: new Date() },
      });
    await writeAudit(tx, {
      actorType: 'user',
      actorId: ctx.actor.userId,
      ip: ctx.ip ?? null,
      action: 'bulk.account',
      entityType: 'institution_account',
      entityId: input.userId,
      before: before
        ? {
            creditLimitPaise: before.creditLimitPaise,
            creditDays: before.creditDays,
            name: before.name,
          }
        : null,
      after: values,
    });
  });
}

export interface AcceptedBulk {
  orderId: string;
  orderNo: string;
  totalPaise: number;
  onAccount: boolean;
  dueOn: string | null;
}

/**
 * The institution accepts a quote: one transaction prices it (agreed prices), reserves the stock
 * at the quote's store and places the order. Refused when the quote expired, prices are missing,
 * the store is short of stock, or (on account) the credit limit would be exceeded.
 */
export async function acceptBulkQuote(
  deps: FulfilmentDeps,
  actor: FulfilmentActor & { kind: 'user' },
  id: string,
  opts: { now?: Date } = {},
): Promise<AcceptedBulk> {
  const now = opts.now ?? new Date();
  const userId = actor.user.userId;
  return fulfilmentTx(
    deps,
    actor,
    async (fx) => {
      const [q] = (await fx.tx.execute(sql`
        select id, quote_no, user_id, status, location_id, valid_until::text as valid_until, on_account,
               institution_name, gstin, contact_name, phone
          from ${schema.bulkQuotes} where id = ${id} for update`)) as unknown as {
        id: string;
        quote_no: string;
        user_id: string;
        status: BulkStatus;
        location_id: string | null;
        valid_until: string | null;
        on_account: boolean;
        institution_name: string;
        gstin: string | null;
        contact_name: string;
        phone: string;
      }[];
      if (!q || q.user_id !== userId) throw notFound('quote');
      const status = effective(q.status, q.valid_until, istParts(now).date);
      if (status !== 'quoted') throw new DomainError('conflict', `this quote is ${status}`, 409);
      if (!q.location_id) throw invalid('this quote has no store');
      const loc = await loadLocation(fx.tx, q.location_id);
      const items = (await fx.tx.execute(sql`
        select sku_id, quantity, unit_price_paise from ${schema.bulkQuoteItems}
         where quote_id = ${q.id} order by sort`)) as unknown as {
        sku_id: string;
        quantity: number;
        unit_price_paise: number | null;
      }[];
      if (!items.length || items.some((i) => i.unit_price_paise == null))
        throw invalid('this quote is not priced yet');
      const lines = items.map((i) => ({ skuId: i.sku_id, quantity: Number(i.quantity) }));
      const plan = bulkPlan(loc, lines, now);
      const quote = await priceBulk(
        fx.tx,
        plan,
        new Map(items.map((i) => [i.sku_id, Number(i.unit_price_paise)])),
        userId,
        now,
      );
      const total = quote.totals.totalPaise;
      let dueOn: string | null = null;
      if (q.on_account) {
        const acct = await institutionAccount(fx.tx, userId);
        if (!acct) throw invalid('this quote needs a credit account; ask us to set it up');
        if (total > acct.availablePaise)
          throw new DomainError('credit_limit', 'this order is over your available credit', 422, {
            availablePaise: acct.availablePaise,
            totalPaise: total,
          });
        dueOn = addDaysIst(istParts(now).date, acct.creditDays);
      }
      const address = {
        name: `${q.contact_name} (${q.institution_name})`,
        phone: q.phone,
        line1: q.institution_name,
        line2: q.gstin ? `GSTIN ${q.gstin}` : null,
        landmark: null,
        city: '',
        state: loc.state,
        pincode: loc.pincode,
      };
      const [cart] = await fx.tx
        .insert(schema.carts)
        .values({ status: 'converted', guestToken: `bulk-${q.id}`, pincode: plan.pincode })
        .returning({ id: schema.carts.id });
      const [session] = await fx.tx
        .insert(schema.checkoutSessions)
        .values({
          cartId: cart!.id,
          userId,
          status: 'paid',
          pricingSnapshot: quote,
          allocationPlan: plan,
          addressSnapshot: address,
          totalPaise: total,
          paymentMode: q.on_account ? 'on_account' : 'pay_at_store',
          expiresAt: now,
          idempotencyKey: `bulk-${q.id}`,
        })
        .returning();
      const stock = await expandKitLines(
        fx.tx,
        plan.lines.map((l) => ({ skuId: l.skuId, locationId: loc.id, quantity: l.quantity })),
      );
      const la = ledgerActor(actor);
      const reserved = await reserveStock(fx.tx, {
        checkoutSessionId: session!.id,
        lines: stock,
        expiresAt: new Date(now.getTime() + 10 * 60_000),
        actor: la,
      });
      reserved.skuIds.forEach((s) => fx.skus.add(s));
      const placed = await placeOrder(fx.tx, session!, { pepper: deps.pepper, actor: la, now });
      await fx.tx.execute(sql`
        update ${schema.bulkQuotes}
           set status = 'accepted', order_id = ${placed.orderId}, accepted_at = ${now.toISOString()},
               due_on = ${dueOn}::date, updated_at = now()
         where id = ${q.id}`);
      await fx.audit({
        action: 'bulk.accept',
        entityType: 'bulk_quote',
        entityId: q.id,
        after: { orderNo: placed.orderNo, totalPaise: total, onAccount: q.on_account, dueOn },
      });
      return {
        orderId: placed.orderId,
        orderNo: placed.orderNo,
        totalPaise: total,
        onAccount: q.on_account,
        dueOn,
      };
    },
    { now },
  );
}

/** An admin records a bank transfer, cheque or UPI payment against an on-account order. */
export async function recordBulkPayment(
  ctx: AdminContext,
  raw: BulkPaymentInput,
  opts: { now?: Date } = {},
) {
  assertCan(ctx.actor, 'bulk.manage');
  const input = bulkPaymentSchema.parse(raw);
  const now = opts.now ?? new Date();
  return withServiceTx(ctx.db, async (tx) => {
    const [q] = (await tx.execute(sql`
      select q.id, q.quote_no, q.on_account, q.status, q.paid_paise, q.order_id, o.total_paise,
             o.checkout_session_id, o.status as order_status
        from ${schema.bulkQuotes} q join ${schema.orders} o on o.id = q.order_id
       where q.id = ${input.quoteId} for update of q`)) as unknown as {
      id: string;
      quote_no: string;
      on_account: boolean;
      status: BulkStatus;
      paid_paise: number;
      order_id: string;
      total_paise: number;
      checkout_session_id: string;
      order_status: string;
    }[];
    if (!q || !q.on_account || q.status !== 'accepted') throw notFound('on-account order');
    if (q.order_status === 'cancelled') throw invalid('the order was cancelled');
    const due = Number(q.total_paise) - Number(q.paid_paise);
    if (input.amountPaise > due) throw invalid(`only ${due} paise is due`);
    await tx.insert(schema.payments).values({
      checkoutSessionId: q.checkout_session_id,
      orderId: q.order_id,
      provider: 'bank',
      providerOrderId: q.quote_no,
      providerPaymentId: `bank-${input.method}-${input.reference}-${randomUUID().slice(0, 8)}`,
      status: 'captured',
      amountPaise: input.amountPaise,
      method: input.method,
      capturedAt: now,
      raw: { recordedBy: ctx.actor.userId, reference: input.reference },
    });
    await tx.execute(sql`
      update ${schema.bulkQuotes} set paid_paise = paid_paise + ${input.amountPaise}, updated_at = now()
       where id = ${q.id}`);
    await writeAudit(tx, {
      actorType: 'user',
      actorId: ctx.actor.userId,
      ip: ctx.ip ?? null,
      action: 'bulk.payment',
      entityType: 'bulk_quote',
      entityId: q.id,
      before: { paidPaise: Number(q.paid_paise) },
      after: {
        paidPaise: Number(q.paid_paise) + input.amountPaise,
        amountPaise: input.amountPaise,
        method: input.method,
        reference: input.reference,
      },
    });
    return { duePaise: due - input.amountPaise };
  });
}

/** On-account orders past their due date (dashboard notice). */
export async function overdueBulkCount(
  ctx: AdminContext,
  opts: { now?: Date } = {},
): Promise<number> {
  if (!can(ctx.actor, 'bulk.manage')) return 0;
  const today = istParts(opts.now ?? new Date()).date;
  const [r] = (await ctx.db.execute(sql`
    select count(*)::int as n from ${schema.bulkQuotes} q join ${schema.orders} o on o.id = q.order_id
     where q.on_account and q.status = 'accepted' and o.status <> 'cancelled'
       and q.due_on < ${today}::date and o.total_paise > q.paid_paise`)) as unknown as {
    n: number;
  }[];
  return Number(r?.n ?? 0);
}
