import { randomBytes } from 'node:crypto';
import { type Database, schema, sql, type Tx, writeAudit } from '@gk/db';
import type { AdminContext } from '../admin/tx';
import { DomainError, notFound } from '../errors';
import { applyMoves, assertAtLocation, inventoryTx, stockChanged } from '../inventory/ledger';
import { isPositiveInt, readSetting } from '../settings';
import { uuidArray } from '../sql';

/**
 * Pack ahead (DECISIONS D-170). Before the season, the school's own store packs a bag for each
 * pre-order and sets the stock aside, so the first days are a hand-over, not a scramble. A bag
 * is packed only when everything in it is free at the store (no part-packed bags). The hold
 * ends when the family orders (it moves to their cart's pickup at this store), the pre-order is
 * cancelled, staff unpack it, or `preorder_hold_days` after the family was told stock is in.
 */
export const PREORDER_HOLD_DAYS = 14;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
type Actor = { actorType: 'user' | 'job' | 'system'; actorId?: string | null };

export interface PackPickLine {
  skuId: string;
  skuCode: string;
  title: string;
  /** Units in bags not packed yet. */
  toPack: number;
  /** Units already set aside in packed bags. */
  packed: number;
  /** Free at the store now. */
  free: number;
  short: number;
}

export interface PackBag {
  preorderId: string;
  status: 'open' | 'notified';
  childName: string | null;
  parentName: string;
  phoneHint: string | null;
  createdAt: string;
  items: { skuId: string; title: string; quantity: number; free: number }[];
  pack: { id: string; packNo: string; packedAt: string } | null;
  /** Everything is free at the store, so it can be packed now. */
  ready: boolean;
}

export interface PackList {
  booklistId: string;
  title: string;
  grade: number;
  academicYear: string;
  pick: PackPickLine[];
  bags: PackBag[];
}

export interface PackBoard {
  lists: PackList[];
  totals: { bags: number; packed: number; ready: number };
}

const newPackNo = () => `PK-${Array.from(randomBytes(6), (x) => CHARS[x % CHARS.length]).join('')}`;

export const holdDays = (db: Database | Tx) =>
  readSetting(db, 'preorder_hold_days', PREORDER_HOLD_DAYS, isPositiveInt);

/** Open pre-orders of the lists of schools served by this store, with the pick list. */
export async function packAheadBoard(ctx: AdminContext, locationId: string): Promise<PackBoard> {
  assertAtLocation(ctx.actor, locationId, 'staff');
  const rows = (await ctx.db.execute(sql`
    select b.id as booklist_id, b.title as list_title, b.grade, b.academic_year,
           p.id as preorder_id, p.status, p.created_at, st.name as child_name,
           pr.full_name, pr.phone,
           i.sku_id, i.quantity, sk.sku_code, prod.name || ' ' || sk.title as title,
           coalesce((select greatest(il.on_hand - il.reserved, 0) from ${schema.inventoryLevels} il
                      where il.sku_id = i.sku_id and il.location_id = ${locationId}), 0)::int as free,
           pk.id as pack_id, pk.pack_no, pk.packed_at
      from ${schema.booklists} b
      join ${schema.schools} s on s.id = b.school_id
      join ${schema.preorders} p on p.booklist_id = b.id and p.status in ('open', 'notified')
      join ${schema.profiles} pr on pr.id = p.user_id
      left join ${schema.studentProfiles} st on st.id = p.student_id
      join ${schema.preorderItems} i on i.preorder_id = p.id
      join ${schema.skus} sk on sk.id = i.sku_id
      join ${schema.products} prod on prod.id = sk.product_id
      left join ${schema.preorderPacks} pk on pk.preorder_id = p.id and pk.status = 'packed'
     where s.location_id = ${locationId} and b.status = 'published'
     order by b.grade, b.title, p.created_at, prod.name`)) as unknown as {
    booklist_id: string;
    list_title: string;
    grade: number;
    academic_year: string;
    preorder_id: string;
    status: 'open' | 'notified';
    created_at: string | Date;
    child_name: string | null;
    full_name: string | null;
    phone: string | null;
    sku_id: string;
    quantity: number;
    sku_code: string;
    title: string;
    free: number;
    pack_id: string | null;
    pack_no: string | null;
    packed_at: string | Date | null;
  }[];
  const lists = new Map<string, PackList>();
  const bags = new Map<string, PackBag>();
  const picks = new Map<string, Map<string, PackPickLine>>();
  for (const r of rows) {
    let list = lists.get(r.booklist_id);
    if (!list) {
      list = {
        booklistId: r.booklist_id,
        title: r.list_title,
        grade: Number(r.grade),
        academicYear: r.academic_year,
        pick: [],
        bags: [],
      };
      lists.set(r.booklist_id, list);
      picks.set(r.booklist_id, new Map());
    }
    let bag = bags.get(r.preorder_id);
    if (!bag) {
      bag = {
        preorderId: r.preorder_id,
        status: r.status,
        childName: r.child_name,
        parentName: (r.full_name ?? '').trim().split(/\s+/)[0] || '—',
        phoneHint: r.phone ? `••${r.phone.slice(-4)}` : null,
        createdAt: new Date(r.created_at).toISOString(),
        items: [],
        pack: r.pack_id
          ? { id: r.pack_id, packNo: r.pack_no!, packedAt: new Date(r.packed_at!).toISOString() }
          : null,
        ready: false,
      };
      bags.set(r.preorder_id, bag);
      list.bags.push(bag);
    }
    const qty = Number(r.quantity);
    bag.items.push({ skuId: r.sku_id, title: r.title, quantity: qty, free: Number(r.free) });
    const pick = picks.get(r.booklist_id)!;
    const line = pick.get(r.sku_id) ?? {
      skuId: r.sku_id,
      skuCode: r.sku_code,
      title: r.title,
      toPack: 0,
      packed: 0,
      free: Number(r.free),
      short: 0,
    };
    if (bag.pack) line.packed += qty;
    else line.toPack += qty;
    pick.set(r.sku_id, line);
  }
  for (const bag of bags.values())
    bag.ready = !bag.pack && bag.items.every((i) => i.free >= i.quantity);
  for (const list of lists.values()) {
    list.pick = [...picks.get(list.booklistId)!.values()].map((l) => ({
      ...l,
      short: Math.max(0, l.toPack - l.free),
    }));
  }
  const all = [...bags.values()];
  return {
    lists: [...lists.values()],
    totals: {
      bags: all.length,
      packed: all.filter((b) => b.pack).length,
      ready: all.filter((b) => b.ready).length,
    },
  };
}

async function lockPreorder(tx: Tx, preorderId: string) {
  if (!UUID.test(preorderId)) throw notFound('pre-order');
  const [row] = (await tx.execute(sql`
    select p.id, p.status, s.location_id
      from ${schema.preorders} p
      join ${schema.booklists} b on b.id = p.booklist_id
      join ${schema.schools} s on s.id = b.school_id
     where p.id = ${preorderId}
     for update of p`)) as unknown as {
    id: string;
    status: string;
    location_id: string | null;
  }[];
  if (!row) throw notFound('pre-order');
  return row;
}

/** Pack one bag: set every item aside at the school's store. */
export async function packPreorder(
  ctx: AdminContext,
  preorderId: string,
): Promise<{ packId: string; packNo: string }> {
  return inventoryTx(ctx, async (inv) => {
    const p = await lockPreorder(inv.tx, preorderId);
    if (!p.location_id)
      throw new DomainError('no_store', 'this school has no store to pack at', 422);
    assertAtLocation(ctx.actor, p.location_id, 'staff');
    if (p.status !== 'open' && p.status !== 'notified')
      throw new DomainError('not_open', 'this pre-order is no longer open', 409);
    const [live] = (await inv.tx.execute(sql`
      select id from ${schema.preorderPacks}
       where preorder_id = ${p.id} and status = 'packed'`)) as unknown as { id: string }[];
    if (live) throw new DomainError('already_packed', 'this bag is already packed', 409);
    const items = (await inv.tx.execute(sql`
      select sku_id, quantity from ${schema.preorderItems}
       where preorder_id = ${p.id} order by sku_id`)) as unknown as {
      sku_id: string;
      quantity: number;
    }[];
    if (!items.length) throw new DomainError('empty', 'this pre-order has no items', 422);
    const packNo = newPackNo();
    const [row] = await inv.tx
      .insert(schema.preorderPacks)
      .values({
        packNo,
        preorderId: p.id,
        locationId: p.location_id,
        items: items.map((i) => ({ skuId: i.sku_id, quantity: Number(i.quantity) })),
        packedBy: ctx.actor.userId,
      })
      .returning({ id: schema.preorderPacks.id });
    // Fails with insufficient_stock if any item is not free here: nothing is held then.
    await inv.move(
      items.map((i) => ({
        skuId: i.sku_id,
        locationId: p.location_id!,
        type: 'reservation' as const,
        reserved: Number(i.quantity),
        refType: 'preorder' as const,
        refId: row!.id,
        reason: packNo,
      })),
    );
    await inv.audit({
      action: 'preorder.pack',
      entityType: 'preorder',
      entityId: p.id,
      after: { packNo, locationId: p.location_id, items: items.length },
    });
    return { packId: row!.id, packNo };
  });
}

/**
 * End a bag's hold (inside the caller's transaction): the stock is free again. Returns the
 * store and SKUs it held, or null when the pre-order has no packed bag.
 */
export async function releasePack(
  tx: Tx,
  preorderId: string,
  reason: 'unpacked' | 'cancelled' | 'ordered' | 'expired',
  actor: Actor,
): Promise<{ locationId: string; skuIds: string[] } | null> {
  const [pk] = (await tx.execute(sql`
    select id, pack_no, location_id, items from ${schema.preorderPacks}
     where preorder_id = ${preorderId} and status = 'packed'
     for update`)) as unknown as {
    id: string;
    pack_no: string;
    location_id: string;
    items: { skuId: string; quantity: number }[];
  }[];
  if (!pk) return null;
  await applyMoves(
    tx,
    pk.items.map((i) => ({
      skuId: i.skuId,
      locationId: pk.location_id,
      type: 'release' as const,
      reserved: -i.quantity,
      refType: 'preorder' as const,
      refId: pk.id,
      reason: pk.pack_no,
    })),
    { actorType: actor.actorType, actorId: actor.actorId ?? null },
  );
  await tx.execute(sql`
    update ${schema.preorderPacks}
       set status = 'released', released_at = now(), release_reason = ${reason}, updated_at = now()
     where id = ${pk.id}`);
  await writeAudit(tx, {
    action: 'preorder.unpack',
    entityType: 'preorder',
    entityId: preorderId,
    actorType: actor.actorType,
    actorId: actor.actorId ?? null,
    before: { packNo: pk.pack_no },
    after: { reason },
  });
  return { locationId: pk.location_id, skuIds: pk.items.map((i) => i.skuId) };
}

/** Staff put a packed bag's items back on the shelf. */
export async function unpackPreorder(ctx: AdminContext, preorderId: string): Promise<void> {
  await inventoryTx(ctx, async (inv) => {
    const p = await lockPreorder(inv.tx, preorderId);
    if (!p.location_id) throw notFound('bag');
    assertAtLocation(ctx.actor, p.location_id, 'staff');
    const r = await releasePack(inv.tx, p.id, 'unpacked', {
      actorType: 'user',
      actorId: ctx.actor.userId,
    });
    if (!r) throw new DomainError('not_packed', 'this bag is not packed', 409);
    stockChanged(r.skuIds);
  });
}

/** Packed store for a pre-order the family is about to order (pickup there). */
export async function packedStore(db: Database | Tx, preorderId: string): Promise<string | null> {
  if (!UUID.test(preorderId)) return null;
  const [r] = (await db.execute(sql`
    select location_id from ${schema.preorderPacks}
     where preorder_id = ${preorderId} and status = 'packed'`)) as unknown as {
    location_id: string;
  }[];
  return r?.location_id ?? null;
}

/**
 * Job (with pickup expiry): free bags whose pre-order ended, or whose family was told stock is
 * in more than `preorder_hold_days` ago and has not ordered.
 */
export async function expirePacks(db: Database, now = new Date()): Promise<number> {
  const days = await holdDays(db);
  const due = (await db.execute(sql`
    select pk.preorder_id, p.status from ${schema.preorderPacks} pk
      join ${schema.preorders} p on p.id = pk.preorder_id
     where pk.status = 'packed'
       and (p.status in ('cancelled', 'converted')
            or (p.status = 'notified'
                and p.notified_at < ${new Date(now.getTime() - days * 86_400_000).toISOString()}))
     limit 200`)) as unknown as { preorder_id: string; status: string }[];
  const skus = new Set<string>();
  let n = 0;
  for (const d of due) {
    const r = await db.transaction((tx) =>
      releasePack(
        tx,
        d.preorder_id,
        d.status === 'cancelled' ? 'cancelled' : d.status === 'converted' ? 'ordered' : 'expired',
        { actorType: 'job' },
      ),
    );
    if (r) {
      n++;
      r.skuIds.forEach((s) => skus.add(s));
    }
  }
  stockChanged(skus);
  return n;
}

/** Packed bags per pre-order, for the shopper's pre-order page ("your bag is packed"). */
export async function packedPreorders(
  db: Database | Tx,
  preorderIds: readonly string[],
): Promise<Map<string, { packNo: string; storeName: string }>> {
  if (!preorderIds.length) return new Map();
  const rows = (await db.execute(sql`
    select pk.preorder_id, pk.pack_no, l.name as store_name
      from ${schema.preorderPacks} pk join ${schema.locations} l on l.id = pk.location_id
     where pk.status = 'packed' and pk.preorder_id = any(${uuidArray(preorderIds)})`)) as unknown as {
    preorder_id: string;
    pack_no: string;
    store_name: string;
  }[];
  return new Map(rows.map((r) => [r.preorder_id, { packNo: r.pack_no, storeName: r.store_name }]));
}
