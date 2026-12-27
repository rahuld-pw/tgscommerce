import { isAdmin, managerLocationIds } from '@gk/auth/roles';
import { schema, sql } from '@gk/db';
import { type WriteOffInput, writeOffInputSchema, type WriteOffReason } from '@gk/validators';
import { approvalLimits, overLimit, requestApproval } from '../admin/approval-base';
import type { AdminContext } from '../admin/tx';
import { DomainError, forbidden, invalid, notFound } from '../errors';
import { uuidArray } from '../sql';
import { istMidnight } from '../time';
import { assertAtLocation, canAtLocation, type InvTx, inventoryTx, loadSkus } from './ledger';
import { assertLocation } from './stock';

/**
 * Stock write-offs (DECISIONS D-179). Staff record damaged, lost, expired or obsolete stock with a
 * reason; a store manager (or admin) approves it, which removes the units with a `damage` ledger
 * row and snapshots the weighted-average cost, or rejects it. A manager's own write-off is
 * approved straight away. Units held for orders cannot be written off.
 */
export interface WriteOffRow {
  id: string;
  locationId: string;
  skuId: string;
  skuCode: string;
  title: string;
  productName: string;
  quantity: number;
  reason: WriteOffReason;
  note: string;
  status: 'pending' | 'approved' | 'rejected';
  unitCostPaise: number | null;
  valuePaise: number | null;
  requestedByName: string | null;
  decidedByName: string | null;
  createdAt: string;
  decidedAt: string | null;
  decisionNote: string | null;
}

async function applyWriteOff(
  inv: InvTx,
  id: string,
  locationId: string,
  skuId: string,
  quantity: number,
  reason: string,
  now: Date,
) {
  const { tx, move } = inv;
  const [cost] = (await tx.execute(sql`
    select avg_cost_paise from ${schema.skuLocationCosts}
     where sku_id = ${skuId} and location_id = ${locationId}`)) as unknown as {
    avg_cost_paise: number;
  }[];
  try {
    await move([
      {
        skuId,
        locationId,
        type: 'damage',
        onHand: -quantity,
        refType: 'write_off',
        refId: id,
        reason: `write-off: ${reason}`,
      },
    ]);
  } catch (e) {
    if (e instanceof DomainError && e.code === 'insufficient_stock')
      throw invalid('not enough free stock to write off (units held for orders stay)');
    throw e;
  }
  await tx.execute(sql`
    update ${schema.stockWriteOffs}
       set status = 'approved', unit_cost_paise = ${Number(cost?.avg_cost_paise ?? 0)},
           decided_by = ${inv.actorId}, decided_at = ${now.toISOString()}, updated_at = now()
     where id = ${id}`);
}

/**
 * Big write-offs (D-193): worth more than the approval limit at cost, they stay pending and an
 * approval request goes to the admins. Returns the request id, or null when no approval is needed.
 */
async function holdForApproval(
  inv: InvTx,
  w: { id: string; locationId: string; skuId: string; quantity: number; reason: string },
): Promise<string | null> {
  const limits = await approvalLimits(inv.tx);
  if (limits.writeOffPaise <= 0) return null;
  const [c] = (await inv.tx.execute(sql`
    select coalesce(c.avg_cost_paise, k.price_paise, 0)::int as cost, k.sku_code, l.code as loc
      from ${schema.skus} k
      join ${schema.locations} l on l.id = ${w.locationId}
      left join ${schema.skuLocationCosts} c on c.sku_id = k.id and c.location_id = l.id
     where k.id = ${w.skuId}`)) as unknown as { cost: number; sku_code: string; loc: string }[];
  const value = Number(c?.cost ?? 0) * w.quantity;
  if (!overLimit(value, limits.writeOffPaise)) return null;
  // Refuse now rather than after the approval if the units are not there to write off.
  const [lvl] = (await inv.tx.execute(sql`
    select on_hand - reserved as free from ${schema.inventoryLevels}
     where sku_id = ${w.skuId} and location_id = ${w.locationId}`)) as unknown as {
    free: number;
  }[];
  if (Number(lvl?.free ?? 0) < w.quantity)
    throw invalid('not enough free stock to write off (units held for orders stay)');
  return requestApproval(inv.tx, {
    kind: 'write_off',
    entityId: w.id,
    summary: `Write off ${w.quantity} × ${c?.sku_code ?? 'item'} at ${c?.loc ?? 'store'} (${w.reason})`,
    amountPaise: value,
    requestedBy: inv.actorId,
  });
}

/** Record a write-off; approved at once when a manager (or admin) of the store records it. */
export async function requestWriteOff(
  ctx: AdminContext,
  raw: WriteOffInput,
  opts: { now?: Date } = {},
) {
  const input = writeOffInputSchema.parse(raw);
  assertAtLocation(ctx.actor, input.locationId, 'staff');
  if (input.reason === 'other' && input.note.length < 3) throw invalid('say what happened');
  const now = opts.now ?? new Date();
  const manager = canAtLocation(ctx.actor, input.locationId, 'manager');
  return inventoryTx(ctx, async (inv) => {
    await assertLocation(inv.tx, input.locationId);
    const [sku] = await loadSkus(inv.tx, { ids: [input.skuId] });
    if (!sku) throw notFound('item');
    if (sku.kind === 'virtual_kit') throw invalid('virtual kits hold no stock of their own');
    const [row] = await inv.tx
      .insert(schema.stockWriteOffs)
      .values({
        locationId: input.locationId,
        skuId: input.skuId,
        quantity: input.quantity,
        reason: input.reason,
        note: input.note,
        requestedBy: ctx.actor.userId,
      })
      .returning({ id: schema.stockWriteOffs.id });
    const held = manager
      ? await holdForApproval(inv, {
          id: row!.id,
          locationId: input.locationId,
          skuId: sku.id,
          quantity: input.quantity,
          reason: input.reason,
        })
      : null;
    if (manager && !held)
      await applyWriteOff(
        inv,
        row!.id,
        input.locationId,
        sku.id,
        input.quantity,
        input.reason,
        now,
      );
    await inv.audit({
      action: manager && !held ? 'inventory.write_off' : 'inventory.write_off_request',
      entityType: 'stock_write_off',
      entityId: row!.id,
      after: {
        sku: sku.code,
        locationId: input.locationId,
        quantity: input.quantity,
        reason: input.reason,
        note: input.note,
      },
    });
    return {
      id: row!.id,
      status: manager && !held ? ('approved' as const) : ('pending' as const),
      approvalId: held,
    };
  });
}

/** A manager approves or rejects a pending write-off. */
export async function decideWriteOff(
  ctx: AdminContext,
  id: string,
  decision: { approve: boolean; note?: string | null },
  opts: {
    now?: Date;
    /** Set only by `decideApproval` once a second admin agreed. */ approved?: boolean;
  } = {},
): Promise<{ approvalId: string | null }> {
  const now = opts.now ?? new Date();
  return inventoryTx(ctx, async (inv) => {
    const [w] = (await inv.tx.execute(sql`
      select id, location_id, sku_id, quantity, reason, status from ${schema.stockWriteOffs}
       where id = ${id} for update`)) as unknown as {
      id: string;
      location_id: string;
      sku_id: string;
      quantity: number;
      reason: string;
      status: string;
    }[];
    if (!w) throw notFound('write-off');
    assertAtLocation(ctx.actor, w.location_id, 'manager');
    if (w.status !== 'pending')
      throw new DomainError('conflict', `this write-off is already ${w.status}`, 409);
    const note = decision.note?.trim().slice(0, 300) || null;
    if (decision.approve && !opts.approved) {
      const held = await holdForApproval(inv, {
        id: w.id,
        locationId: w.location_id,
        skuId: w.sku_id,
        quantity: Number(w.quantity),
        reason: w.reason,
      });
      if (held) {
        await inv.audit({
          action: 'inventory.write_off_escalate',
          entityType: 'stock_write_off',
          entityId: id,
          after: { approvalId: held, note },
        });
        return { approvalId: held };
      }
    }
    if (decision.approve)
      await applyWriteOff(inv, w.id, w.location_id, w.sku_id, Number(w.quantity), w.reason, now);
    else
      await inv.tx.execute(sql`
        update ${schema.stockWriteOffs}
           set status = 'rejected', decided_by = ${ctx.actor.userId}, decided_at = ${now.toISOString()}, updated_at = now()
         where id = ${id}`);
    if (note)
      await inv.tx.execute(
        sql`update ${schema.stockWriteOffs} set decision_note = ${note} where id = ${id}`,
      );
    await inv.audit({
      action: decision.approve ? 'inventory.write_off' : 'inventory.write_off_reject',
      entityType: 'stock_write_off',
      entityId: id,
      before: { status: 'pending' },
      after: { status: decision.approve ? 'approved' : 'rejected', note },
    });
    return { approvalId: null };
  });
}

const rowSql = sql`
  select w.id, w.location_id, w.sku_id, k.sku_code, k.title, p.name as product_name, w.quantity,
         w.reason, w.note, w.status, w.unit_cost_paise, w.created_at, w.decided_at, w.decision_note,
         r.full_name as requested_by_name, d.full_name as decided_by_name
    from ${schema.stockWriteOffs} w
    join ${schema.skus} k on k.id = w.sku_id
    join ${schema.products} p on p.id = k.product_id
    left join ${schema.profiles} r on r.id = w.requested_by
    left join ${schema.profiles} d on d.id = w.decided_by`;

type Raw = {
  id: string;
  location_id: string;
  sku_id: string;
  sku_code: string;
  title: string;
  product_name: string;
  quantity: number;
  reason: WriteOffReason;
  note: string;
  status: WriteOffRow['status'];
  unit_cost_paise: number | null;
  created_at: Date | string;
  decided_at: Date | string | null;
  decision_note: string | null;
  requested_by_name: string | null;
  decided_by_name: string | null;
};

const toRow = (r: Raw): WriteOffRow => ({
  id: r.id,
  locationId: r.location_id,
  skuId: r.sku_id,
  skuCode: r.sku_code,
  title: r.title,
  productName: r.product_name,
  quantity: Number(r.quantity),
  reason: r.reason,
  note: r.note,
  status: r.status,
  unitCostPaise: r.unit_cost_paise == null ? null : Number(r.unit_cost_paise),
  valuePaise: r.unit_cost_paise == null ? null : Number(r.unit_cost_paise) * Number(r.quantity),
  requestedByName: r.requested_by_name,
  decidedByName: r.decided_by_name,
  createdAt: new Date(r.created_at).toISOString(),
  decidedAt: r.decided_at ? new Date(r.decided_at).toISOString() : null,
  decisionNote: r.decision_note,
});

/** A store's write-offs: pending first, then the latest decided ones. */
export async function listWriteOffs(ctx: AdminContext, locationId: string): Promise<WriteOffRow[]> {
  assertAtLocation(ctx.actor, locationId, 'staff');
  const rows = (await ctx.db.execute(sql`
    ${rowSql}
     where w.location_id = ${locationId}
     order by (w.status = 'pending') desc, w.created_at desc limit 200`)) as unknown as Raw[];
  return rows.map(toRow);
}

export interface WriteOffReport {
  month: string;
  byReason: { reason: WriteOffReason; units: number; valuePaise: number; count: number }[];
  byLocation: { locationId: string; locationName: string; units: number; valuePaise: number }[];
  rows: (WriteOffRow & { locationName: string })[];
  totalUnits: number;
  totalPaise: number;
}

/** Approved write-offs in one IST month (`YYYY-MM`), by reason and store, at cost. */
export async function writeOffReport(
  ctx: AdminContext,
  opts: { month: string; locationId?: string },
): Promise<WriteOffReport> {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(opts.month)) throw invalid('invalid month');
  let locations: string[] | null = null;
  if (opts.locationId) {
    assertAtLocation(ctx.actor, opts.locationId, 'manager');
    locations = [opts.locationId];
  } else if (!isAdmin(ctx.actor)) {
    locations = managerLocationIds(ctx.actor);
    if (!locations.length) throw forbidden('managers only');
  }
  const [y, m] = opts.month.split('-').map(Number) as [number, number];
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  const from = istMidnight(`${opts.month}-01`).toISOString();
  const to = istMidnight(`${next}-01`).toISOString();
  const rows = (await ctx.db.execute(sql`
    select x.*, l.name as location_name from (${rowSql}
     where w.status = 'approved' and w.decided_at >= ${from} and w.decided_at < ${to}
       ${locations ? sql`and w.location_id = any(${uuidArray(locations)})` : sql``}) x
    join ${schema.locations} l on l.id = x.location_id
    order by x.decided_at desc`)) as unknown as (Raw & { location_name: string })[];
  const list = rows.map((r) => ({ ...toRow(r), locationName: r.location_name }));
  const byReason = new Map<WriteOffReason, { units: number; valuePaise: number; count: number }>();
  const byLoc = new Map<string, { locationName: string; units: number; valuePaise: number }>();
  for (const r of list) {
    const a = byReason.get(r.reason) ?? { units: 0, valuePaise: 0, count: 0 };
    a.units += r.quantity;
    a.valuePaise += r.valuePaise ?? 0;
    a.count += 1;
    byReason.set(r.reason, a);
    const b = byLoc.get(r.locationId) ?? { locationName: r.locationName, units: 0, valuePaise: 0 };
    b.units += r.quantity;
    b.valuePaise += r.valuePaise ?? 0;
    byLoc.set(r.locationId, b);
  }
  return {
    month: opts.month,
    byReason: [...byReason]
      .map(([reason, v]) => ({ reason, ...v }))
      .sort((a, b) => b.valuePaise - a.valuePaise),
    byLocation: [...byLoc]
      .map(([locationId, v]) => ({ locationId, ...v }))
      .sort((a, b) => b.valuePaise - a.valuePaise),
    rows: list,
    totalUnits: list.reduce((a, r) => a + r.quantity, 0),
    totalPaise: list.reduce((a, r) => a + (r.valuePaise ?? 0), 0),
  };
}

export interface OldEditionRow {
  skuId: string;
  skuCode: string;
  title: string;
  productName: string;
  edition: string | null;
  onHand: number;
  available: number;
  /** Where it was listed before, e.g. "Class 5, Green Valley School (2026-27)". */
  oldLists: string[];
  /** What the new list has for the same school and class, if the item was replaced there. */
  newYear: string;
}

/**
 * Books a class list dropped: in stock here, on an earlier year's list for a school and class,
 * but missing from that school and class's newest published list. Candidates to return to the
 * supplier, sell off or write off as obsolete.
 */
export async function oldEditionStock(
  ctx: AdminContext,
  locationId: string,
): Promise<OldEditionRow[]> {
  assertAtLocation(ctx.actor, locationId, 'staff');
  const rows = (await ctx.db.execute(sql`
    with latest as (
      select distinct on (school_id, grade) id, school_id, grade, academic_year
        from ${schema.booklists} where status = 'published'
       order by school_id, grade, academic_year desc
    ), dropped as (
      select bi.sku_id, b.grade, sc.name as school, b.academic_year as old_year, lt.academic_year as new_year
        from ${schema.booklistItems} bi
        join ${schema.booklists} b on b.id = bi.booklist_id
        join latest lt on lt.school_id = b.school_id and lt.grade = b.grade and lt.academic_year > b.academic_year
        join ${schema.schools} sc on sc.id = b.school_id
       where b.status in ('published', 'closed')
         and not exists (select 1 from ${schema.booklistItems} x where x.booklist_id = lt.id and x.sku_id = bi.sku_id)
    )
    select k.id as sku_id, k.sku_code, k.title, p.name as product_name, p.edition,
           l.on_hand, (l.on_hand - l.reserved)::int as available,
           array_agg(distinct 'Class ' || d.grade || ', ' || d.school || ' (' || d.old_year || ')') as old_lists,
           max(d.new_year) as new_year
      from dropped d
      join ${schema.skus} k on k.id = d.sku_id
      join ${schema.products} p on p.id = k.product_id
      join ${schema.inventoryLevels} l on l.sku_id = k.id and l.location_id = ${locationId}
     where l.on_hand > 0
       and not exists (
         select 1 from ${schema.booklistItems} y join latest lt2 on lt2.id = y.booklist_id where y.sku_id = k.id)
     group by k.id, p.name, p.edition, l.on_hand, l.reserved
     order by l.on_hand desc, p.name`)) as unknown as {
    sku_id: string;
    sku_code: string;
    title: string;
    product_name: string;
    edition: string | null;
    on_hand: number;
    available: number;
    old_lists: string[];
    new_year: string;
  }[];
  return rows.map((r) => ({
    skuId: r.sku_id,
    skuCode: r.sku_code,
    title: r.title,
    productName: r.product_name,
    edition: r.edition,
    onHand: Number(r.on_hand),
    available: Number(r.available),
    oldLists: r.old_lists,
    newYear: r.new_year,
  }));
}

/** Pending write-offs at a store (badge for managers). */
export async function pendingWriteOffs(ctx: AdminContext, locationId: string): Promise<number> {
  if (!canAtLocation(ctx.actor, locationId, 'manager')) return 0;
  const [r] = (await ctx.db.execute(sql`
    select count(*)::int as n from ${schema.stockWriteOffs}
     where location_id = ${locationId} and status = 'pending'`)) as unknown as { n: number }[];
  return Number(r?.n ?? 0);
}
