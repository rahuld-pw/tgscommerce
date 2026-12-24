import { randomInt } from 'node:crypto';
import { type Database, schema, sql, type Tx, writeAudit } from '@gk/db';
import type { AdminContext } from '../admin/tx';
import { assertCan, can } from '../authz';
import { DomainError, forbidden, invalid, notFound } from '../errors';
import { canAtLocation } from '../inventory/ledger';
import { enqueueNotices } from '../notifications/enqueue';

/**
 * Help requests on orders (DECISIONS D-174). A customer raises a problem with an order (one
 * shipment of it when there are several); the store that fulfilled that shipment answers, and
 * admins see every store. Messages are plain text. Staff replies reach the customer as the
 * `help.reply` notice; the customer's own messages put the request back in the store's queue.
 */
export const HELP_TOPICS = [
  'missing_item',
  'wrong_item',
  'damaged',
  'late',
  'payment',
  'other',
] as const;
export type HelpTopic = (typeof HELP_TOPICS)[number];
export type HelpStatus = 'open' | 'answered' | 'resolved';

const MAX_BODY = 2000;
const MAX_OPEN_PER_ORDER = 3;
const MAX_NEW_PER_DAY = 10;
const MAX_MESSAGES = 40;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface HelpMessage {
  id: string;
  fromStaff: boolean;
  /** Staff: their first name (shown to staff) or the store name (shown to customers). */
  author: string;
  body: string;
  createdAt: string;
}

export interface HelpThread {
  id: string;
  requestNo: string;
  orderNo: string;
  topic: HelpTopic;
  status: HelpStatus;
  shipmentNo: string | null;
  storeName: string;
  createdAt: string;
  lastMessageAt: string;
  messages: HelpMessage[];
}

export interface HelpQueueRow {
  id: string;
  requestNo: string;
  orderNo: string;
  topic: HelpTopic;
  status: HelpStatus;
  storeName: string;
  locationId: string;
  customer: string;
  createdAt: string;
  lastMessageAt: string;
  messages: number;
  lastMessage: string;
  lastFromStaff: boolean;
}

function cleanBody(body: string): string {
  const b = body.replace(/\r\n/g, '\n').trim();
  if (!b) throw invalid('write a message');
  if (b.length > MAX_BODY) throw invalid(`keep the message under ${MAX_BODY} characters`);
  return b;
}

function isTopic(t: string): t is HelpTopic {
  return (HELP_TOPICS as readonly string[]).includes(t);
}

async function newRequestNo(tx: Tx): Promise<string> {
  for (let i = 0; i < 8; i += 1) {
    const no = `HR-${Array.from({ length: 6 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('')}`;
    const [hit] = (await tx.execute(
      sql`select 1 from ${schema.helpRequests} where request_no = ${no}`,
    )) as unknown as unknown[];
    if (!hit) return no;
  }
  throw new Error('could not make a request number');
}

const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : '');

async function threadsWhere(
  db: Database | Tx,
  where: ReturnType<typeof sql>,
  forStaff: boolean,
): Promise<HelpThread[]> {
  const rows = (await db.execute(sql`
    select r.id, r.request_no, o.order_no, r.topic, r.status, s.shipment_no, l.name as store_name,
           r.created_at, r.last_message_at
      from ${schema.helpRequests} r
      join ${schema.orders} o on o.id = r.order_id
      join ${schema.locations} l on l.id = r.location_id
      left join ${schema.shipments} s on s.id = r.shipment_id
     where ${where}
     order by r.created_at desc limit 50`)) as unknown as {
    id: string;
    request_no: string;
    order_no: string;
    topic: HelpTopic;
    status: HelpStatus;
    shipment_no: string | null;
    store_name: string;
    created_at: string | Date;
    last_message_at: string | Date;
  }[];
  if (!rows.length) return [];
  const msgs = (await db.execute(sql`
    select m.id, m.request_id, m.from_staff, m.body, m.created_at,
           split_part(coalesce(nullif(trim(p.full_name), ''), 'Staff'), ' ', 1) as first_name
      from ${schema.helpMessages} m
      left join ${schema.profiles} p on p.id = m.author_id
     where m.request_id = any(${`{${rows.map((r) => r.id).join(',')}}`}::uuid[])
     order by m.created_at, m.id`)) as unknown as {
    id: string;
    request_id: string;
    from_staff: boolean;
    body: string;
    created_at: string | Date;
    first_name: string;
  }[];
  return rows.map((r) => ({
    id: r.id,
    requestNo: r.request_no,
    orderNo: r.order_no,
    topic: r.topic,
    status: r.status,
    shipmentNo: r.shipment_no,
    storeName: r.store_name,
    createdAt: iso(r.created_at),
    lastMessageAt: iso(r.last_message_at),
    messages: msgs
      .filter((m) => m.request_id === r.id)
      .map((m) => ({
        id: m.id,
        fromStaff: m.from_staff,
        author: m.from_staff
          ? forStaff
            ? m.first_name
            : r.store_name
          : forStaff
            ? 'Customer'
            : 'You',
        body: m.body,
        createdAt: iso(m.created_at),
      })),
  }));
}

/** The customer's help requests on one order, with their messages. */
export async function myHelpRequests(
  db: Database,
  userId: string,
  orderNo: string,
): Promise<HelpThread[]> {
  return threadsWhere(db, sql`r.user_id = ${userId} and o.order_no = ${orderNo}`, false);
}

/** Raise a help request on one of the customer's own orders. */
export async function openHelpRequest(
  db: Database,
  userId: string,
  input: { orderNo: string; shipmentId?: string | null; topic: string; message: string },
): Promise<{ id: string; requestNo: string }> {
  if (!isTopic(input.topic)) throw invalid('choose what the problem is about');
  const body = cleanBody(input.message);
  return db.transaction(async (tx) => {
    const [o] = await tx
      .select({ id: schema.orders.id, userId: schema.orders.userId })
      .from(schema.orders)
      .where(sql`${schema.orders.orderNo} = ${input.orderNo}`)
      .for('update');
    if (!o || o.userId !== userId) throw notFound('order');
    const ships = await tx
      .select({ id: schema.shipments.id, locationId: schema.shipments.locationId })
      .from(schema.shipments)
      .where(sql`${schema.shipments.orderId} = ${o.id}`)
      .orderBy(schema.shipments.shipmentNo);
    const ship = input.shipmentId ? ships.find((s) => s.id === input.shipmentId) : ships[0];
    if (!ship) throw notFound('shipment');
    const [counts] = (await tx.execute(sql`
      select (select count(*)::int from ${schema.helpRequests}
               where order_id = ${o.id} and status <> 'resolved') as open_here,
             (select count(*)::int from ${schema.helpRequests}
               where user_id = ${userId} and created_at > now() - interval '1 day') as today`)) as unknown as {
      open_here: number;
      today: number;
    }[];
    if (Number(counts!.open_here) >= MAX_OPEN_PER_ORDER)
      throw new DomainError(
        'too_many_open',
        'this order already has open help requests; reply on one of them',
        409,
      );
    if (Number(counts!.today) >= MAX_NEW_PER_DAY)
      throw new DomainError(
        'rate_limited',
        'too many help requests today; try again tomorrow',
        429,
      );
    const requestNo = await newRequestNo(tx);
    const [r] = await tx
      .insert(schema.helpRequests)
      .values({
        requestNo,
        orderId: o.id,
        shipmentId: ship.id,
        userId,
        locationId: ship.locationId,
        topic: input.topic,
        status: 'open',
      })
      .returning({ id: schema.helpRequests.id });
    await tx
      .insert(schema.helpMessages)
      .values({ requestId: r!.id, authorId: userId, fromStaff: false, body });
    await writeAudit(tx, {
      actorType: 'user',
      actorId: userId,
      action: 'help.open',
      entityType: 'help_request',
      entityId: r!.id,
      after: { requestNo, orderNo: input.orderNo, topic: input.topic },
    });
    return { id: r!.id, requestNo };
  });
}

async function lockRequest(tx: Tx, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw notFound('help request');
  const [r] = await tx
    .select()
    .from(schema.helpRequests)
    .where(sql`${schema.helpRequests.id} = ${id}`)
    .for('update');
  if (!r) throw notFound('help request');
  const [{ n }] = (await tx.execute(
    sql`select count(*)::int as n from ${schema.helpMessages} where request_id = ${id}`,
  )) as unknown as [{ n: number }];
  return { r, messages: Number(n) };
}

/** The customer writes again; a solved request opens again. */
export async function replyToHelpRequest(
  db: Database,
  userId: string,
  requestId: string,
  message: string,
): Promise<void> {
  const body = cleanBody(message);
  await db.transaction(async (tx) => {
    const { r, messages } = await lockRequest(tx, requestId);
    if (r.userId !== userId) throw notFound('help request');
    if (messages >= MAX_MESSAGES)
      throw new DomainError(
        'too_many_messages',
        'this conversation is full; open a new request',
        409,
      );
    await tx
      .insert(schema.helpMessages)
      .values({ requestId: r.id, authorId: userId, fromStaff: false, body });
    await tx
      .update(schema.helpRequests)
      .set({
        status: 'open',
        lastMessageAt: sql`now()`,
        resolvedAt: null,
        resolvedBy: null,
        updatedAt: sql`now()`,
      })
      .where(sql`${schema.helpRequests.id} = ${r.id}`);
  });
}

/** The customer marks their request solved. */
export async function resolveMyHelpRequest(
  db: Database,
  userId: string,
  requestId: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    const { r } = await lockRequest(tx, requestId);
    if (r.userId !== userId) throw notFound('help request');
    if (r.status === 'resolved') return;
    await tx
      .update(schema.helpRequests)
      .set({
        status: 'resolved',
        resolvedAt: sql`now()`,
        resolvedBy: userId,
        updatedAt: sql`now()`,
      })
      .where(sql`${schema.helpRequests.id} = ${r.id}`);
    await writeAudit(tx, {
      actorType: 'user',
      actorId: userId,
      action: 'help.resolve',
      entityType: 'help_request',
      entityId: r.id,
      after: { by: 'customer' },
    });
  });
}

function assertStaffFor(ctx: AdminContext, locationId: string) {
  if (!canAtLocation(ctx.actor, locationId, 'staff') && !can(ctx.actor, 'help.manage'))
    throw forbidden('you do not work at this store');
}

/**
 * The help queue: one store's (its staff, or admins) or every store's (admins). Waiting on the
 * store first (oldest first), then waiting on the customer, then solved (newest first).
 */
export async function helpQueue(
  ctx: AdminContext,
  opts: { locationId?: string | null; status?: HelpStatus | 'all' } = {},
): Promise<HelpQueueRow[]> {
  const loc = opts.locationId ?? null;
  if (loc) assertStaffFor(ctx, loc);
  else assertCan(ctx.actor, 'help.manage');
  const status = opts.status ?? 'all';
  const rows = (await ctx.db.execute(sql`
    select r.id, r.request_no, o.order_no, r.topic, r.status, l.name as store_name, r.location_id,
           coalesce(nullif(trim(p.full_name), ''), '••' || right(p.phone, 4), 'Customer') as customer,
           r.created_at, r.last_message_at,
           (select count(*)::int from ${schema.helpMessages} m where m.request_id = r.id) as messages,
           lm.body as last_message, lm.from_staff as last_from_staff
      from ${schema.helpRequests} r
      join ${schema.orders} o on o.id = r.order_id
      join ${schema.locations} l on l.id = r.location_id
      join ${schema.profiles} p on p.id = r.user_id
      left join lateral (select m.body, m.from_staff from ${schema.helpMessages} m
                          where m.request_id = r.id order by m.created_at desc, m.id desc limit 1) lm on true
     where (${loc}::uuid is null or r.location_id = ${loc}::uuid)
       and (${status} = 'all' or r.status = ${status})
       and (${status} <> 'all' or r.status <> 'resolved' or r.resolved_at > now() - interval '14 days')
     order by case r.status when 'open' then 0 when 'answered' then 1 else 2 end,
              case when r.status = 'resolved' then 0 else extract(epoch from r.last_message_at) end,
              r.last_message_at desc
     limit 200`)) as unknown as {
    id: string;
    request_no: string;
    order_no: string;
    topic: HelpTopic;
    status: HelpStatus;
    store_name: string;
    location_id: string;
    customer: string;
    created_at: string | Date;
    last_message_at: string | Date;
    messages: number;
    last_message: string | null;
    last_from_staff: boolean | null;
  }[];
  return rows.map((r) => ({
    id: r.id,
    requestNo: r.request_no,
    orderNo: r.order_no,
    topic: r.topic,
    status: r.status,
    storeName: r.store_name,
    locationId: r.location_id,
    customer: r.customer,
    createdAt: iso(r.created_at),
    lastMessageAt: iso(r.last_message_at),
    messages: Number(r.messages),
    lastMessage: (r.last_message ?? '').slice(0, 140),
    lastFromStaff: !!r.last_from_staff,
  }));
}

export interface HelpDetail extends HelpThread {
  locationId: string;
  customer: { name: string | null; phoneHint: string | null };
  items: { title: string; quantity: number }[];
}

/** One request for staff: the thread, who asked and what they ordered. */
export async function helpDetail(ctx: AdminContext, requestId: string): Promise<HelpDetail> {
  if (!/^[0-9a-f-]{36}$/i.test(requestId)) throw notFound('help request');
  const [r] = await ctx.db
    .select()
    .from(schema.helpRequests)
    .where(sql`${schema.helpRequests.id} = ${requestId}`);
  if (!r) throw notFound('help request');
  assertStaffFor(ctx, r.locationId);
  const [thread] = await threadsWhere(ctx.db, sql`r.id = ${requestId}`, true);
  const [who] = (await ctx.db.execute(sql`
    select full_name, phone from ${schema.profiles} where id = ${r.userId}`)) as unknown as {
    full_name: string | null;
    phone: string | null;
  }[];
  const items = (await ctx.db.execute(sql`
    select oi.product_name || ' – ' || oi.sku_title as title, oi.quantity
      from ${schema.orderItems} oi
     where oi.order_id = ${r.orderId}
       and (${r.shipmentId}::uuid is null or exists (
             select 1 from ${schema.shipmentItems} si
              where si.order_item_id = oi.id and si.shipment_id = ${r.shipmentId}::uuid))
     order by oi.product_name`)) as unknown as { title: string; quantity: number }[];
  return {
    ...thread!,
    locationId: r.locationId,
    customer: {
      name: who?.full_name ?? null,
      phoneHint: who?.phone ? `••${who.phone.slice(-4)}` : null,
    },
    items: items.map((i) => ({ title: i.title, quantity: Number(i.quantity) })),
  };
}

/** Staff answer (and may mark it solved); the customer is told. */
export async function answerHelpRequest(
  ctx: AdminContext,
  requestId: string,
  input: { message?: string | null; resolve?: boolean },
): Promise<void> {
  const text = input.message?.trim() ? cleanBody(input.message) : null;
  if (!text && !input.resolve) throw invalid('write a reply');
  await ctx.db.transaction(async (tx) => {
    const { r, messages } = await lockRequest(tx, requestId);
    assertStaffFor(ctx, r.locationId);
    if (text && messages >= MAX_MESSAGES)
      throw new DomainError('too_many_messages', 'this conversation is full', 409);
    if (text)
      await tx
        .insert(schema.helpMessages)
        .values({ requestId: r.id, authorId: ctx.actor.userId, fromStaff: true, body: text });
    const status: HelpStatus = input.resolve ? 'resolved' : 'answered';
    await tx
      .update(schema.helpRequests)
      .set({
        status,
        ...(text ? { lastMessageAt: sql`now()` } : {}),
        ...(text && !r.firstReplyAt ? { firstReplyAt: sql`now()` } : {}),
        ...(input.resolve
          ? { resolvedAt: sql`now()`, resolvedBy: ctx.actor.userId }
          : { resolvedAt: null, resolvedBy: null }),
        updatedAt: sql`now()`,
      })
      .where(sql`${schema.helpRequests.id} = ${r.id}`);
    if (text) {
      const [o] = await tx
        .select({ orderNo: schema.orders.orderNo })
        .from(schema.orders)
        .where(sql`${schema.orders.id} = ${r.orderId}`);
      await enqueueNotices(tx, [
        {
          userId: r.userId,
          templateKey: 'help.reply',
          payload: {
            orderNo: o!.orderNo,
            message: text.length > 140 ? `${text.slice(0, 137)}…` : text,
            path: `/orders/${o!.orderNo}#help`,
          },
        },
      ]);
    }
    await writeAudit(tx, {
      actorType: 'user',
      actorId: ctx.actor.userId,
      action: text ? 'help.answer' : 'help.resolve',
      entityType: 'help_request',
      entityId: r.id,
      before: { status: r.status },
      after: { status, replied: !!text },
    });
  });
}

/** Requests waiting on the store (for nav badges and the dashboard). */
export async function openHelpCount(ctx: AdminContext, locationId: string | null): Promise<number> {
  if (locationId) {
    if (!canAtLocation(ctx.actor, locationId, 'staff') && !can(ctx.actor, 'help.manage')) return 0;
  } else if (!can(ctx.actor, 'help.manage')) return 0;
  const [r] = (await ctx.db.execute(sql`
    select count(*)::int as n from ${schema.helpRequests}
     where status = 'open' and (${locationId}::uuid is null or location_id = ${locationId}::uuid)`)) as unknown as {
    n: number;
  }[];
  return Number(r?.n ?? 0);
}
