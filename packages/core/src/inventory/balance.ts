import { schema, sql } from '@gk/db';
import type { AdminContext } from '../admin/tx';
import { isAdmin } from '@gk/auth/roles';
import { forbidden, invalid } from '../errors';
import { uuidArray } from '../sql';
import { canAtLocation } from './ledger';
import { requestTransfer } from './transfers';

/**
 * Stock balancing between stores (D-175). Within a city, stores that will not sell what they
 * hold send it to stores that are running out, before anyone buys more. Suggestions come from
 * the ledger (sales speed over the last `lookbackDays`), open back-orders, and stock already on
 * its way; accepting one creates an ordinary transfer request.
 */

export interface BalanceStockRow {
  skuId: string;
  locationId: string;
  city: string;
  /** on hand − reserved */
  free: number;
  /** units sold here in the look-back window */
  sold: number;
  /** units on open back-orders here (owed to customers, nothing reserved) */
  backorder: number;
  /** units already on their way in (approved or dispatched transfers) */
  incoming: number;
}

export interface BalanceOptions {
  lookbackDays: number;
  /** How many days of sales a store should hold after the move. */
  targetDays: number;
  /** A sending store always keeps at least this many units (shelf stock). */
  minKeep: number;
}

export interface BalanceMove {
  skuId: string;
  fromLocationId: string;
  toLocationId: string;
  quantity: number;
  /** 'backorder' when the receiving store owes the units to customers already. */
  reason: 'backorder' | 'low_cover';
}

const cover = (r: BalanceStockRow, o: BalanceOptions) => {
  const rate = r.sold / o.lookbackDays;
  return Math.ceil(rate * o.targetDays);
};

/** What a store needs to reach the target (back-orders first), counting stock on its way. */
export function needOf(r: BalanceStockRow, o: BalanceOptions): number {
  return Math.max(0, cover(r, o) + r.backorder - r.free - r.incoming);
}

/** What a store can spare and still hold the target (and the shelf minimum). */
export function surplusOf(r: BalanceStockRow, o: BalanceOptions): number {
  if (r.backorder > 0) return 0;
  return Math.max(0, r.free - Math.max(cover(r, o), o.minKeep));
}

/**
 * Pure planner: per SKU and city, the neediest store (back-orders, then fewest days of cover)
 * takes from the store with the most to spare, until one side runs out. Deterministic.
 */
export function planBalance(rows: BalanceStockRow[], o: BalanceOptions): BalanceMove[] {
  const groups = new Map<string, BalanceStockRow[]>();
  for (const r of rows) {
    const k = `${r.skuId}|${r.city.toLowerCase()}`;
    const g = groups.get(k);
    if (g) g.push(r);
    else groups.set(k, [r]);
  }
  const moves: BalanceMove[] = [];
  for (const g of [...groups.keys()].sort()) {
    const list = groups.get(g)!;
    const takers = list
      .map((r) => ({ r, need: needOf(r, o) }))
      .filter((x) => x.need > 0)
      .sort(
        (a, b) =>
          b.r.backorder - a.r.backorder ||
          a.r.free / Math.max(a.r.sold, 0.01) - b.r.free / Math.max(b.r.sold, 0.01) ||
          a.r.locationId.localeCompare(b.r.locationId),
      );
    const givers = list
      .map((r) => ({ r, spare: surplusOf(r, o) }))
      .filter((x) => x.spare > 0)
      .sort((a, b) => b.spare - a.spare || a.r.locationId.localeCompare(b.r.locationId));
    for (const t of takers) {
      for (const giver of givers) {
        if (t.need <= 0) break;
        if (giver.spare <= 0 || giver.r.locationId === t.r.locationId) continue;
        const q = Math.min(t.need, giver.spare);
        moves.push({
          skuId: t.r.skuId,
          fromLocationId: giver.r.locationId,
          toLocationId: t.r.locationId,
          quantity: q,
          reason: t.r.backorder > 0 ? 'backorder' : 'low_cover',
        });
        t.need -= q;
        giver.spare -= q;
      }
    }
  }
  return moves;
}

export interface BalanceSuggestionLine {
  skuId: string;
  skuCode: string;
  title: string;
  quantity: number;
  reason: 'backorder' | 'low_cover';
  from: { free: number; soldPerWeek: number; coverDays: number | null };
  to: { free: number; soldPerWeek: number; coverDays: number | null; backorder: number };
}

/** One suggested transfer: all lines going from one store to another. */
export interface BalanceSuggestion {
  fromLocationId: string;
  fromName: string;
  toLocationId: string;
  toName: string;
  city: string;
  units: number;
  lines: BalanceSuggestionLine[];
}

export const BALANCE_DEFAULTS: BalanceOptions = { lookbackDays: 28, targetDays: 21, minKeep: 2 };

function checkOptions(o: Partial<BalanceOptions>): BalanceOptions {
  const r = { ...BALANCE_DEFAULTS, ...o };
  if (!Number.isInteger(r.lookbackDays) || r.lookbackDays < 7 || r.lookbackDays > 120)
    throw invalid('look-back must be 7 to 120 days');
  if (!Number.isInteger(r.targetDays) || r.targetDays < 3 || r.targetDays > 90)
    throw invalid('target must be 3 to 90 days');
  if (!Number.isInteger(r.minKeep) || r.minKeep < 0 || r.minKeep > 50)
    throw invalid('minimum to keep must be 0 to 50');
  return r;
}

/**
 * Suggested moves between active school stores of the same city. Admins see every city; a store
 * manager sees the moves into or out of their store (and the other store's figures for them).
 */
export async function balanceSuggestions(
  ctx: AdminContext,
  opts: Partial<BalanceOptions> & { locationId?: string | null } = {},
): Promise<BalanceSuggestion[]> {
  const loc = opts.locationId ?? null;
  if (loc) {
    if (!canAtLocation(ctx.actor, loc, 'manager')) throw forbidden('store managers only');
  } else if (!isAdmin(ctx.actor)) throw forbidden('choose a location');
  const o = checkOptions(opts);
  const since = new Date(Date.now() - o.lookbackDays * 86_400_000).toISOString();
  // Explicit checks above; the owner connection reads every store of the city (RLS would hide
  // the other store from a manager, and the suggestion needs both sides).
  const rows = (await ctx.db.execute(sql`
    with stores as (
      select id, city from ${schema.locations}
       where active and type = 'school_store'
         and (${loc}::uuid is null or lower(city) = (select lower(city) from ${schema.locations} where id = ${loc}::uuid))),
    sold as (
      select m.sku_id, m.location_id, (-sum(m.qty_on_hand_delta))::int as units
        from ${schema.inventoryMovements} m join stores st on st.id = m.location_id
       where m.type = 'sale' and m.created_at >= ${since}::timestamptz
       group by m.sku_id, m.location_id),
    owed as (
      select coalesce(si.component_sku_id, oi.sku_id) as sku_id, s.location_id,
             sum(si.quantity)::int as units
        from ${schema.shipments} s
        join ${schema.shipmentItems} si on si.shipment_id = s.id
        join ${schema.orderItems} oi on oi.id = si.order_item_id
        join stores st on st.id = s.location_id
       where s.status = 'awaiting_stock'
       group by 1, s.location_id),
    -- Transfers not yet dispatched: in_transit_in only counts dispatched ones, and a request
    -- that is not approved has reserved nothing at its source yet.
    pending as (
      select i.sku_id, t.to_location_id as location_id, sum(i.qty_requested)::int as inbound, 0 as outbound
        from ${schema.stockTransfers} t join ${schema.stockTransferItems} i on i.transfer_id = t.id
       where t.status in ('requested', 'approved') group by i.sku_id, t.to_location_id
      union all
      select i.sku_id, t.from_location_id, 0, sum(i.qty_requested)::int
        from ${schema.stockTransfers} t join ${schema.stockTransferItems} i on i.transfer_id = t.id
       where t.status = 'requested' group by i.sku_id, t.from_location_id),
    pend as (select sku_id, location_id, sum(inbound)::int as inbound, sum(outbound)::int as outbound
               from pending group by sku_id, location_id)
    select l.sku_id as "skuId", l.location_id as "locationId", st.city,
           greatest(l.on_hand - l.reserved - coalesce(pend.outbound, 0), 0)::int as free,
           coalesce(sold.units, 0) as sold, coalesce(owed.units, 0) as backorder,
           (l.in_transit_in + coalesce(pend.inbound, 0))::int as incoming
      from ${schema.inventoryLevels} l
      join stores st on st.id = l.location_id
      join ${schema.skus} k on k.id = l.sku_id and k.active
      left join sold on sold.sku_id = l.sku_id and sold.location_id = l.location_id
      left join owed on owed.sku_id = l.sku_id and owed.location_id = l.location_id
      left join pend on pend.sku_id = l.sku_id and pend.location_id = l.location_id
     where l.on_hand > 0 or sold.units > 0 or owed.units > 0`)) as unknown as BalanceStockRow[];
  const clean = rows.map((r) => ({
    ...r,
    free: Number(r.free),
    sold: Number(r.sold),
    backorder: Number(r.backorder),
    incoming: Number(r.incoming),
  }));
  let moves = planBalance(clean, o);
  if (loc) moves = moves.filter((m) => m.fromLocationId === loc || m.toLocationId === loc);
  if (!moves.length) return [];

  const skuIds = [...new Set(moves.map((m) => m.skuId))];
  const locIds = [...new Set(moves.flatMap((m) => [m.fromLocationId, m.toLocationId]))];
  const skus = (await ctx.db.execute(sql`
    select k.id, k.sku_code as "skuCode", p.name || ' · ' || k.title as title
      from ${schema.skus} k join ${schema.products} p on p.id = k.product_id
     where k.id = any(${uuidArray(skuIds)})`)) as unknown as {
    id: string;
    skuCode: string;
    title: string;
  }[];
  const names = (await ctx.db.execute(sql`
    select id, name, city from ${schema.locations}
     where id = any(${uuidArray(locIds)})`)) as unknown as {
    id: string;
    name: string;
    city: string;
  }[];
  const skuBy = new Map(skus.map((s) => [s.id, s]));
  const locBy = new Map(names.map((n) => [n.id, n]));
  const rowBy = new Map(clean.map((r) => [`${r.skuId}|${r.locationId}`, r]));
  const side = (r: BalanceStockRow | undefined) => {
    const perDay = (r?.sold ?? 0) / o.lookbackDays;
    return {
      free: r?.free ?? 0,
      soldPerWeek: Math.round(perDay * 7 * 10) / 10,
      coverDays: perDay > 0 ? Math.floor((r?.free ?? 0) / perDay) : null,
    };
  };
  const out = new Map<string, BalanceSuggestion>();
  for (const m of moves) {
    const key = `${m.fromLocationId}|${m.toLocationId}`;
    let s = out.get(key);
    if (!s) {
      s = {
        fromLocationId: m.fromLocationId,
        fromName: locBy.get(m.fromLocationId)?.name ?? '',
        toLocationId: m.toLocationId,
        toName: locBy.get(m.toLocationId)?.name ?? '',
        city: locBy.get(m.toLocationId)?.city ?? '',
        units: 0,
        lines: [],
      };
      out.set(key, s);
    }
    const to = rowBy.get(`${m.skuId}|${m.toLocationId}`);
    s.units += m.quantity;
    s.lines.push({
      skuId: m.skuId,
      skuCode: skuBy.get(m.skuId)?.skuCode ?? '',
      title: skuBy.get(m.skuId)?.title ?? '',
      quantity: m.quantity,
      reason: m.reason,
      from: side(rowBy.get(`${m.skuId}|${m.fromLocationId}`)),
      to: { ...side(to), backorder: to?.backorder ?? 0 },
    });
  }
  return [...out.values()].sort(
    (a, b) =>
      a.city.localeCompare(b.city) || b.units - a.units || a.fromName.localeCompare(b.fromName),
  );
}

/**
 * Accept a suggestion: an ordinary transfer request (approved at once when the actor manages the
 * sending store). Quantities are re-checked against the current plan so a stale page cannot
 * move more than the sending store can spare.
 */
export async function acceptBalanceSuggestion(
  ctx: AdminContext,
  input: {
    fromLocationId: string;
    toLocationId: string;
    lines: { skuId: string; quantity: number }[];
    options?: Partial<BalanceOptions>;
  },
) {
  const scope = isAdmin(ctx.actor)
    ? null
    : canAtLocation(ctx.actor, input.fromLocationId, 'manager')
      ? input.fromLocationId
      : input.toLocationId;
  const current = await balanceSuggestions(ctx, { ...input.options, locationId: scope });
  const plan = current.find(
    (s) => s.fromLocationId === input.fromLocationId && s.toLocationId === input.toLocationId,
  );
  if (!plan) throw invalid('this move is no longer suggested; refresh the page');
  const allowed = new Map(plan.lines.map((l) => [l.skuId, l]));
  const lines = input.lines
    .filter((l) => l.quantity > 0)
    .map((l) => {
      const a = allowed.get(l.skuId);
      if (!a) throw invalid('an item is no longer suggested; refresh the page');
      if (!Number.isInteger(l.quantity) || l.quantity > a.quantity)
        throw invalid(`at most ${a.quantity} of ${a.skuCode}`);
      return { skuCode: a.skuCode, quantity: l.quantity };
    });
  if (!lines.length) throw invalid('choose at least one item');
  return requestTransfer(ctx, {
    fromLocationId: input.fromLocationId,
    toLocationId: input.toLocationId,
    notes: 'Stock balancing',
    lines,
  });
}
