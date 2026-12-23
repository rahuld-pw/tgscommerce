import { type Database, type Executor, schema, sql } from '@gk/db';
import type { AdminContext } from '../admin/tx';
import { DomainError, invalid, notFound } from '../errors';
import { assertAtLocation } from '../inventory/ledger';
import { istParts } from '../time';

/**
 * Pickup desk queue tokens (DECISIONS D-164). Each store numbers tokens from 1 every IST day.
 * A parent whose pickup is ready takes one from the order page when they arrive; the desk issues
 * them for walk-ins. Staff call the next token, then mark it served or skipped; handing over a
 * pickup marks its token served. Tokens carry no codes: the pickup code is still checked.
 */
export type QueueStatus = 'waiting' | 'called' | 'served' | 'skipped';

export interface QueueToken {
  id: string;
  tokenNo: number;
  status: QueueStatus;
  source: 'customer' | 'desk';
  name: string | null;
  orderNo: string | null;
  shipmentNo: string | null;
  counter: string | null;
  createdAt: string;
  calledAt: string | null;
}

export interface QueueBoard {
  date: string;
  locationId: string;
  locationName: string;
  /** Called and not yet finished, latest first. */
  serving: QueueToken[];
  waiting: QueueToken[];
  /** Finished today, latest first (at most 20). */
  done: QueueToken[];
  servedCount: number;
  /** Average minutes from token to being called, for tokens called today. */
  avgWaitMinutes: number | null;
}

export interface MyQueueToken {
  id: string;
  tokenNo: number;
  status: QueueStatus;
  counter: string | null;
  /** Tokens waiting before this one. */
  ahead: number;
  /** The token being served most recently (for "now serving"). */
  nowServing: number | null;
}

const today = (now: Date) => istParts(now).date;
const iso = (v: string | Date | null) => (v == null ? null : new Date(v).toISOString());

interface Row {
  id: string;
  token_no: number;
  status: QueueStatus;
  source: 'customer' | 'desk';
  name: string | null;
  order_no: string | null;
  shipment_no: string | null;
  counter: string | null;
  created_at: string | Date;
  called_at: string | Date | null;
}
const view = (r: Row): QueueToken => ({
  id: r.id,
  tokenNo: Number(r.token_no),
  status: r.status,
  source: r.source,
  name: r.name,
  orderNo: r.order_no,
  shipmentNo: r.shipment_no,
  counter: r.counter,
  createdAt: iso(r.created_at)!,
  calledAt: iso(r.called_at),
});
const tokenSelect = sql`
  select q.id, q.token_no, q.status, q.source, q.name, q.counter, q.created_at, q.called_at,
         o.order_no, s.shipment_no
    from ${schema.queueTokens} q
    left join ${schema.shipments} s on s.id = q.shipment_id
    left join ${schema.orders} o on o.id = s.order_id`;

/** Next number for the store's day, under a lock so two arrivals never share one. */
async function insertToken(
  tx: Executor,
  v: {
    locationId: string;
    date: string;
    shipmentId: string | null;
    userId: string | null;
    name: string | null;
    source: 'customer' | 'desk';
    createdBy: string | null;
  },
): Promise<string> {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext(${`queue:${v.locationId}:${v.date}`}))`,
  );
  const [n] = (await tx.execute(sql`
    select coalesce(max(token_no), 0) + 1 as n from ${schema.queueTokens}
     where location_id = ${v.locationId} and business_date = ${v.date}`)) as unknown as {
    n: number;
  }[];
  const [row] = await tx
    .insert(schema.queueTokens)
    .values({
      locationId: v.locationId,
      businessDate: v.date,
      tokenNo: Number(n!.n),
      shipmentId: v.shipmentId,
      userId: v.userId,
      name: v.name,
      source: v.source,
      createdBy: v.createdBy,
    })
    .returning({ id: schema.queueTokens.id });
  return row!.id;
}

/** The live (waiting or called) token for a shipment today, if any. */
async function liveTokenFor(db: Executor, shipmentId: string, date: string) {
  const [r] = (await db.execute(sql`
    select id from ${schema.queueTokens}
     where shipment_id = ${shipmentId} and business_date = ${date}
       and status in ('waiting', 'called')
     order by token_no desc limit 1`)) as unknown as { id: string }[];
  return r?.id ?? null;
}

/** Where a token stands: how many wait before it and who is being served. */
export async function queuePosition(db: Executor, tokenId: string): Promise<MyQueueToken | null> {
  const [r] = (await db.execute(sql`
    select q.id, q.token_no, q.status, q.counter,
           (select count(*)::int from ${schema.queueTokens} w
             where w.location_id = q.location_id and w.business_date = q.business_date
               and w.status = 'waiting' and w.token_no < q.token_no) as ahead,
           (select c.token_no from ${schema.queueTokens} c
             where c.location_id = q.location_id and c.business_date = q.business_date
               and c.called_at is not null
             order by c.called_at desc limit 1) as now_serving
      from ${schema.queueTokens} q where q.id = ${tokenId}`)) as unknown as {
    id: string;
    token_no: number;
    status: QueueStatus;
    counter: string | null;
    ahead: number;
    now_serving: number | null;
  }[];
  if (!r) return null;
  return {
    id: r.id,
    tokenNo: Number(r.token_no),
    status: r.status,
    counter: r.counter,
    ahead: r.status === 'waiting' ? Number(r.ahead) : 0,
    nowServing: r.now_serving == null ? null : Number(r.now_serving),
  };
}

/**
 * A parent at the store takes a token for their ready pickup. Taking it again the same day
 * returns the same token while it is live.
 */
export async function takeQueueToken(
  db: Database,
  input: { userId: string; shipmentId: string; now?: Date },
): Promise<MyQueueToken> {
  const date = today(input.now ?? new Date());
  const id = await db.transaction(async (tx) => {
    const [s] = (await tx.execute(sql`
      select s.id, s.location_id, s.status::text as status, s.mode::text as mode
        from ${schema.shipments} s join ${schema.orders} o on o.id = s.order_id
       where s.id = ${input.shipmentId} and o.user_id = ${input.userId}
       for update of s`)) as unknown as {
      id: string;
      location_id: string;
      status: string;
      mode: string;
    }[];
    if (!s) throw notFound('shipment');
    if (s.mode !== 'pickup' || s.status !== 'ready_for_pickup')
      throw new DomainError('not_ready', 'this order is not ready for pickup yet', 409);
    const live = await liveTokenFor(tx, s.id, date);
    if (live) return live;
    return insertToken(tx, {
      locationId: s.location_id,
      date,
      shipmentId: s.id,
      userId: input.userId,
      name: null,
      source: 'customer',
      createdBy: input.userId,
    });
  });
  return (await queuePosition(db, id))!;
}

/** The customer's live token for a shipment today (order page), or null. */
export async function myQueueToken(
  db: Database,
  input: { userId: string; shipmentId: string; now?: Date },
): Promise<MyQueueToken | null> {
  const date = today(input.now ?? new Date());
  const [r] = (await db.execute(sql`
    select id from ${schema.queueTokens}
     where shipment_id = ${input.shipmentId} and user_id = ${input.userId}
       and business_date = ${date}
     order by token_no desc limit 1`)) as unknown as { id: string }[];
  return r ? queuePosition(db, r.id) : null;
}

/**
 * The desk issues a token (walk-ins, or a parent without the app). An order or shipment number,
 * if given, links the token to that ready pickup at this store.
 */
export async function issueQueueToken(
  ctx: AdminContext,
  input: { locationId: string; name?: string | null; ref?: string | null; now?: Date },
): Promise<QueueToken> {
  assertAtLocation(ctx.actor, input.locationId, 'staff');
  const date = today(input.now ?? new Date());
  const name = input.name?.trim().slice(0, 60) || null;
  const ref = input.ref?.trim().toUpperCase() || null;
  const id = await ctx.db.transaction(async (tx) => {
    let shipmentId: string | null = null;
    let userId: string | null = null;
    if (ref) {
      const [s] = (await tx.execute(sql`
        select s.id, o.user_id from ${schema.shipments} s join ${schema.orders} o on o.id = s.order_id
         where s.location_id = ${input.locationId} and s.mode = 'pickup'
           and s.status = 'ready_for_pickup' and (s.shipment_no = ${ref} or o.order_no = ${ref})
         order by s.shipment_no limit 1`)) as unknown as { id: string; user_id: string }[];
      if (!s)
        throw new DomainError('not_ready', 'no ready pickup with that number at this store', 404);
      const live = await liveTokenFor(tx, s.id, date);
      if (live) return live;
      shipmentId = s.id;
      userId = s.user_id;
    }
    return insertToken(tx, {
      locationId: input.locationId,
      date,
      shipmentId,
      userId,
      name,
      source: 'desk',
      createdBy: ctx.actor.userId,
    });
  });
  const [r] = (await ctx.db.execute(sql`${tokenSelect} where q.id = ${id}`)) as unknown as Row[];
  return view(r!);
}

/** Today's queue at a store (staff of the store, admins). */
export async function queueBoard(
  ctx: AdminContext,
  locationId: string,
  opts: { now?: Date } = {},
): Promise<QueueBoard> {
  assertAtLocation(ctx.actor, locationId, 'staff');
  const date = today(opts.now ?? new Date());
  const [loc] = (await ctx.db.execute(
    sql`select name from ${schema.locations} where id = ${locationId}`,
  )) as unknown as { name: string }[];
  if (!loc) throw notFound('location');
  const rows = (
    (await ctx.db.execute(sql`${tokenSelect}
      where q.location_id = ${locationId} and q.business_date = ${date}
      order by q.token_no`)) as unknown as Row[]
  ).map(view);
  const waits = rows
    .filter((r) => r.calledAt)
    .map((r) => (Date.parse(r.calledAt!) - Date.parse(r.createdAt)) / 60_000);
  const byCalled = (a: QueueToken, b: QueueToken) =>
    (b.calledAt ?? '').localeCompare(a.calledAt ?? '') || b.tokenNo - a.tokenNo;
  return {
    date,
    locationId,
    locationName: loc.name,
    serving: rows.filter((r) => r.status === 'called').sort(byCalled),
    waiting: rows.filter((r) => r.status === 'waiting'),
    done: rows
      .filter((r) => r.status === 'served' || r.status === 'skipped')
      .sort(byCalled)
      .slice(0, 20),
    servedCount: rows.filter((r) => r.status === 'served').length,
    avgWaitMinutes: waits.length
      ? Math.round(waits.reduce((a, b) => a + b, 0) / waits.length)
      : null,
  };
}

/** Call the lowest waiting token to a counter. Returns null when nobody is waiting. */
export async function callNextToken(
  ctx: AdminContext,
  input: { locationId: string; counter?: string | null; now?: Date },
): Promise<QueueToken | null> {
  assertAtLocation(ctx.actor, input.locationId, 'staff');
  const now = input.now ?? new Date();
  const counter = input.counter?.trim().slice(0, 20) || null;
  const [r] = (await ctx.db.execute(sql`
    update ${schema.queueTokens} set status = 'called', called_at = ${now.toISOString()},
           counter = ${counter}, updated_at = now()
     where id = (select id from ${schema.queueTokens}
                  where location_id = ${input.locationId} and business_date = ${today(now)}
                    and status = 'waiting'
                  order by token_no limit 1 for update skip locked)
     returning id`)) as unknown as { id: string }[];
  if (!r) return null;
  const [row] = (await ctx.db.execute(
    sql`${tokenSelect} where q.id = ${r.id}`,
  )) as unknown as Row[];
  return view(row!);
}

/**
 * Change one token: `call` (a waiting or skipped token, again), `served`, `skipped`.
 */
export async function updateQueueToken(
  ctx: AdminContext,
  input: {
    tokenId: string;
    action: 'call' | 'served' | 'skipped';
    counter?: string | null;
    now?: Date;
  },
): Promise<QueueToken> {
  const [t] = (await ctx.db.execute(sql`
    select location_id, status from ${schema.queueTokens} where id = ${input.tokenId}`)) as unknown as {
    location_id: string;
    status: QueueStatus;
  }[];
  if (!t) throw notFound('token');
  assertAtLocation(ctx.actor, t.location_id, 'staff');
  const now = (input.now ?? new Date()).toISOString();
  const from: Record<typeof input.action, QueueStatus[]> = {
    call: ['waiting', 'skipped', 'called'],
    served: ['waiting', 'called'],
    skipped: ['waiting', 'called'],
  };
  if (!from[input.action].includes(t.status)) throw invalid(`this token is already ${t.status}`);
  const counter = input.counter?.trim().slice(0, 20) || null;
  if (input.action === 'call')
    await ctx.db.execute(sql`
      update ${schema.queueTokens} set status = 'called', called_at = ${now},
             counter = coalesce(${counter}, counter), done_at = null, updated_at = now()
       where id = ${input.tokenId}`);
  else
    await ctx.db.execute(sql`
      update ${schema.queueTokens} set status = ${input.action}, done_at = ${now},
             called_at = coalesce(called_at, ${now}), updated_at = now()
       where id = ${input.tokenId}`);
  const [row] = (await ctx.db.execute(
    sql`${tokenSelect} where q.id = ${input.tokenId}`,
  )) as unknown as Row[];
  return view(row!);
}

/** Inside the handover transaction: the shipment's live token is served. */
export async function serveTokenForShipment(tx: Executor, shipmentId: string, now: Date) {
  await tx.execute(sql`
    update ${schema.queueTokens} set status = 'served', done_at = ${now.toISOString()},
           called_at = coalesce(called_at, ${now.toISOString()}), updated_at = now()
     where shipment_id = ${shipmentId} and status in ('waiting', 'called')`);
}
