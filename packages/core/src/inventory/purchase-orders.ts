import { isAdmin, managerLocationIds } from '@gk/auth/roles';
import { schema, sql, type Tx } from '@gk/db';
import {
  type PoCreateInput,
  poCreateSchema,
  type PoReceiveInput,
  poReceiveSchema,
  type PoStatus,
} from '@gk/validators';
import type { AdminContext } from '../admin/tx';
import { DomainError, forbidden, invalid, notFound } from '../errors';
import { uuidArray } from '../sql';
import { addDaysIst, istParts } from '../time';
import { assertAtLocation, canAtLocation, inventoryTx } from './ledger';
import { assertLocation, receiveLines } from './stock';

/**
 * Purchase orders to suppliers (DECISIONS D-178). A store's needs (low stock, waiting
 * back-orders, minus what is already on order) are grouped by brand, and so by the brand's
 * supplier, into suggested orders. A manager saves one as a draft, sends it (PDF or email to the
 * supplier) and books goods against it as they arrive: each delivery is a normal purchase
 * receipt with `po_id`, so stock, back-orders and average cost work as for any receipt.
 */

export interface PoSuggestionLine {
  skuId: string;
  skuCode: string;
  title: string;
  productName: string;
  available: number;
  reorderLevel: number;
  backorderUnits: number;
  onOrder: number;
  suggestedQty: number;
  unitCostPaise: number;
}

export interface PoSuggestion {
  brandId: string | null;
  brandName: string | null;
  supplierName: string | null;
  supplierEmail: string | null;
  supplierPhone: string | null;
  supplierGstin: string | null;
  leadTimeDays: number | null;
  lines: PoSuggestionLine[];
  totalPaise: number;
}

/** Units on open purchase orders (sent or partly received) per SKU at a store. */
function onOrderSql(locationId: string) {
  return sql`(select poi.sku_id, sum(greatest(poi.quantity - poi.received_qty, 0))::int as units
      from ${schema.purchaseOrderItems} poi
      join ${schema.purchaseOrders} po on po.id = poi.po_id
     where po.location_id = ${locationId} and po.status in ('draft', 'sent', 'partly_received')
     group by poi.sku_id)`;
}

/**
 * What to order for one store, grouped by brand (= supplier). A SKU needs
 * `max(2 × reorder level − available − in transit, 0) + back-ordered units − on order`.
 */
export async function poSuggestions(
  ctx: AdminContext,
  locationId: string,
): Promise<PoSuggestion[]> {
  assertAtLocation(ctx.actor, locationId, 'manager');
  const rows = (await ctx.db.execute(sql`
    with bo as (
      select coalesce(si.component_sku_id, oi.sku_id) as sku_id,
             sum(si.quantity - si.held_qty)::int as units
        from ${schema.shipmentItems} si
        join ${schema.shipments} s on s.id = si.shipment_id
        join ${schema.orderItems} oi on oi.id = si.order_item_id
       where s.status = 'awaiting_stock' and si.held_qty < si.quantity and s.location_id = ${locationId}
       group by 1
    ), oo as ${onOrderSql(locationId)},
    need as (
      select k.id as sku_id,
             coalesce(l.on_hand - l.reserved, 0)::int as available,
             coalesce(l.reorder_level, 0)::int as reorder_level,
             coalesce(bo.units, 0)::int as backorder_units,
             coalesce(oo.units, 0)::int as on_order,
             (case when coalesce(l.reorder_level, 0) > 0
                        and coalesce(l.on_hand - l.reserved, 0) <= l.reorder_level
                   then greatest(2 * l.reorder_level - (l.on_hand - l.reserved) - l.in_transit_in, 0)
                   else 0 end + coalesce(bo.units, 0) - coalesce(oo.units, 0))::int as suggested
        from ${schema.skus} k
        left join ${schema.inventoryLevels} l on l.sku_id = k.id and l.location_id = ${locationId}
        left join bo on bo.sku_id = k.id
        left join oo on oo.sku_id = k.id
       where (l.sku_id is not null or bo.sku_id is not null)
    )
    select n.*, k.sku_code, k.title, p.name as product_name,
           coalesce(c.avg_cost_paise, 0)::int as unit_cost,
           b.id as brand_id, b.name as brand_name,
           bs.supplier_name, bs.email as supplier_email, bs.phone as supplier_phone,
           bs.gstin as supplier_gstin, bs.lead_time_days
      from need n
      join ${schema.skus} k on k.id = n.sku_id
      join ${schema.products} p on p.id = k.product_id
      left join ${schema.skuLocationCosts} c on c.sku_id = k.id and c.location_id = ${locationId}
      left join ${schema.brands} b on b.id = p.brand_id
      left join ${schema.brandSuppliers} bs on bs.brand_id = b.id
     where n.suggested > 0 and k.active and p.status = 'active'
       and not exists (select 1 from ${schema.kits} kt where kt.sku_id = k.id and kt.stock_mode = 'virtual')
     order by b.name nulls last, p.name, k.sku_code`)) as unknown as {
    sku_id: string;
    available: number;
    reorder_level: number;
    backorder_units: number;
    on_order: number;
    suggested: number;
    sku_code: string;
    title: string;
    product_name: string;
    unit_cost: number;
    brand_id: string | null;
    brand_name: string | null;
    supplier_name: string | null;
    supplier_email: string | null;
    supplier_phone: string | null;
    supplier_gstin: string | null;
    lead_time_days: number | null;
  }[];
  const groups = new Map<string, PoSuggestion>();
  for (const r of rows) {
    const key = r.brand_id ?? '-';
    let g = groups.get(key);
    if (!g) {
      g = {
        brandId: r.brand_id,
        brandName: r.brand_name,
        supplierName: r.supplier_name,
        supplierEmail: r.supplier_email,
        supplierPhone: r.supplier_phone,
        supplierGstin: r.supplier_gstin,
        leadTimeDays: r.lead_time_days == null ? null : Number(r.lead_time_days),
        lines: [],
        totalPaise: 0,
      };
      groups.set(key, g);
    }
    const line = {
      skuId: r.sku_id,
      skuCode: r.sku_code,
      title: r.title,
      productName: r.product_name,
      available: Number(r.available),
      reorderLevel: Number(r.reorder_level),
      backorderUnits: Number(r.backorder_units),
      onOrder: Number(r.on_order),
      suggestedQty: Number(r.suggested),
      unitCostPaise: Number(r.unit_cost),
    };
    g.lines.push(line);
    g.totalPaise += line.suggestedQty * line.unitCostPaise;
  }
  return [...groups.values()];
}

async function nextPoNo(tx: Tx): Promise<string> {
  const [r] = (await tx.execute(
    sql`select 'PO-' || lpad(nextval('public.purchase_order_no_seq')::text, 6, '0') as no`,
  )) as unknown as { no: string }[];
  return r!.no;
}

/** Save a purchase order as a draft (store managers and admins; audited). */
export async function createPurchaseOrder(ctx: AdminContext, raw: PoCreateInput) {
  const input = poCreateSchema.parse(raw);
  assertAtLocation(ctx.actor, input.locationId, 'manager');
  const merged = new Map<string, { quantity: number; unitCostPaise: number }>();
  for (const l of input.lines) {
    const prev = merged.get(l.skuId);
    merged.set(l.skuId, {
      quantity: (prev?.quantity ?? 0) + l.quantity,
      unitCostPaise: l.unitCostPaise,
    });
  }
  return inventoryTx(ctx, async ({ tx, audit }) => {
    await assertLocation(tx, input.locationId);
    const ids = [...merged.keys()];
    const found = (await tx.execute(sql`
      select k.id from ${schema.skus} k
       where k.id = any(${uuidArray(ids)})
         and not exists (select 1 from ${schema.kits} kt where kt.sku_id = k.id and kt.stock_mode = 'virtual')`)) as unknown as {
      id: string;
    }[];
    if (found.length !== ids.length)
      throw invalid('an item cannot be ordered (unknown or a virtual kit)');
    const poNo = await nextPoNo(tx);
    const [po] = await tx
      .insert(schema.purchaseOrders)
      .values({
        poNo,
        locationId: input.locationId,
        brandId: input.brandId ?? null,
        supplierName: input.supplierName,
        supplierEmail: input.supplierEmail ?? null,
        supplierPhone: input.supplierPhone ?? null,
        supplierGstin: input.supplierGstin ?? null,
        expectedOn: input.expectedOn ?? null,
        notes: input.notes,
        createdBy: ctx.actor.userId,
      })
      .returning({ id: schema.purchaseOrders.id });
    await tx
      .insert(schema.purchaseOrderItems)
      .values([...merged].map(([skuId, l]) => ({ poId: po!.id, skuId, ...l })));
    await audit({
      action: 'purchase_order.create',
      entityType: 'purchase_order',
      entityId: po!.id,
      after: { poNo, supplierName: input.supplierName, lines: merged.size },
    });
    return { id: po!.id, poNo };
  });
}

interface PoRow {
  id: string;
  poNo: string;
  locationId: string;
  status: PoStatus;
  supplierName: string;
  leadTimeDays: number | null;
}

async function lockPo(ctx: AdminContext, tx: Tx, id: string): Promise<PoRow> {
  const [po] = (await tx.execute(sql`
    select po.id, po.po_no as "poNo", po.location_id as "locationId", po.status,
           po.supplier_name as "supplierName", bs.lead_time_days as "leadTimeDays"
      from ${schema.purchaseOrders} po
      left join ${schema.brandSuppliers} bs on bs.brand_id = po.brand_id
     where po.id = ${id} for update of po`)) as unknown as PoRow[];
  if (!po) throw notFound('purchase order');
  assertAtLocation(ctx.actor, po.locationId, 'manager');
  return po;
}

function expectStatus(po: PoRow, allowed: PoStatus[]) {
  if (!allowed.includes(po.status))
    throw new DomainError(
      'conflict',
      `purchase order ${po.poNo} is ${po.status.replace('_', ' ')}`,
      409,
    );
}

/** Mark a draft as sent to the supplier; the expected date defaults to today + lead time. */
export async function sendPurchaseOrder(
  ctx: AdminContext,
  id: string,
  opts: { expectedOn?: string | null; now?: Date } = {},
) {
  const now = opts.now ?? new Date();
  return inventoryTx(ctx, async ({ tx, audit }) => {
    const po = await lockPo(ctx, tx, id);
    expectStatus(po, ['draft']);
    const expected =
      opts.expectedOn ??
      (po.leadTimeDays != null ? addDaysIst(istParts(now).date, po.leadTimeDays) : null);
    await tx.execute(sql`
      update ${schema.purchaseOrders}
         set status = 'sent', sent_at = ${now.toISOString()}, sent_by = ${ctx.actor.userId},
             expected_on = coalesce(${expected}::date, expected_on), updated_at = now()
       where id = ${id}`);
    await audit({
      action: 'purchase_order.send',
      entityType: 'purchase_order',
      entityId: id,
      before: { status: po.status },
      after: { status: 'sent', expectedOn: expected },
    });
  });
}

/**
 * Cancel a purchase order with nothing received, or close one that was partly received (the
 * rest will not come). Received stock stays.
 */
export async function closePurchaseOrder(ctx: AdminContext, id: string, opts: { now?: Date } = {}) {
  const now = opts.now ?? new Date();
  return inventoryTx(ctx, async ({ tx, audit }) => {
    const po = await lockPo(ctx, tx, id);
    expectStatus(po, ['draft', 'sent', 'partly_received']);
    const to = po.status === 'partly_received' ? 'received' : 'cancelled';
    await tx.execute(sql`
      update ${schema.purchaseOrders} set status = ${to}, closed_at = ${now.toISOString()}, updated_at = now()
       where id = ${id}`);
    await audit({
      action: to === 'received' ? 'purchase_order.close' : 'purchase_order.cancel',
      entityType: 'purchase_order',
      entityId: id,
      before: { status: po.status },
      after: { status: to },
    });
    return { status: to };
  });
}

/** Book goods that arrived against a sent purchase order (no more than is still due). */
export async function receivePurchaseOrder(
  ctx: AdminContext,
  raw: PoReceiveInput,
  opts: { now?: Date } = {},
) {
  const input = poReceiveSchema.parse(raw);
  const now = opts.now ?? new Date();
  return inventoryTx(ctx, async (inv) => {
    const { tx, audit } = inv;
    const po = await lockPo(ctx, tx, input.poId);
    expectStatus(po, ['sent', 'partly_received']);
    const items = (await tx.execute(sql`
      select i.id, i.sku_id, k.sku_code, i.quantity, i.received_qty, i.unit_cost_paise
        from ${schema.purchaseOrderItems} i join ${schema.skus} k on k.id = i.sku_id
       where i.po_id = ${po.id} for update of i`)) as unknown as {
      id: string;
      sku_id: string;
      sku_code: string;
      quantity: number;
      received_qty: number;
      unit_cost_paise: number;
    }[];
    const byId = new Map(items.map((i) => [i.id, i]));
    const lines = [];
    for (const l of input.lines) {
      if (!l.quantity) continue;
      const it = byId.get(l.itemId);
      if (!it) throw invalid('an item is not on this purchase order');
      const due = it.quantity - it.received_qty;
      if (l.quantity > due) throw invalid(`${it.sku_code}: only ${due} still due on this order`);
      lines.push({
        itemId: it.id,
        skuId: it.sku_id,
        skuCode: it.sku_code,
        quantity: l.quantity,
        unitCostPaise: l.unitCostPaise ?? Number(it.unit_cost_paise),
      });
    }
    if (!lines.length) throw invalid('enter the quantities that arrived');
    const res = await receiveLines(inv, {
      locationId: po.locationId,
      supplierName: po.supplierName,
      invoiceNo: input.invoiceNo ?? null,
      invoiceDate: input.invoiceDate ?? null,
      notes: input.notes ?? `Against ${po.poNo}`,
      poId: po.id,
      lines,
    });
    for (const l of lines)
      await tx.execute(sql`
        update ${schema.purchaseOrderItems}
           set received_qty = received_qty + ${l.quantity}, unit_cost_paise = ${l.unitCostPaise}
         where id = ${l.itemId}`);
    const [left] = (await tx.execute(sql`
      select coalesce(sum(quantity - received_qty), 0)::int as n
        from ${schema.purchaseOrderItems} where po_id = ${po.id}`)) as unknown as { n: number }[];
    const status: PoStatus = Number(left?.n ?? 0) > 0 ? 'partly_received' : 'received';
    await tx.execute(sql`
      update ${schema.purchaseOrders}
         set status = ${status}, first_received_at = coalesce(first_received_at, ${now.toISOString()}),
             closed_at = case when ${status} = 'received' then ${now.toISOString()}::timestamptz else null end,
             updated_at = now()
       where id = ${po.id}`);
    await audit({
      action: 'purchase_order.receive',
      entityType: 'purchase_order',
      entityId: po.id,
      before: { status: po.status },
      after: { status, receiptId: res.receiptId, units: lines.reduce((a, l) => a + l.quantity, 0) },
    });
    return { ...res, status };
  });
}

export interface PoListRow {
  id: string;
  poNo: string;
  locationId: string;
  locationName: string;
  supplierName: string;
  status: PoStatus;
  lines: number;
  orderedUnits: number;
  receivedUnits: number;
  totalPaise: number;
  createdAt: string;
  sentAt: string | null;
  expectedOn: string | null;
  late: boolean;
}

/** Purchase orders of a store (or all, for admins), newest first. */
export async function listPurchaseOrders(
  ctx: AdminContext,
  opts: { locationId?: string; status?: PoStatus | 'open'; now?: Date } = {},
): Promise<PoListRow[]> {
  if (opts.locationId) assertAtLocation(ctx.actor, opts.locationId, 'staff');
  else if (!isAdmin(ctx.actor)) throw forbidden('choose a store');
  const today = istParts(opts.now ?? new Date()).date;
  const rows = (await ctx.db.execute(sql`
    select po.id, po.po_no, po.location_id, l.name as location_name, po.supplier_name, po.status,
           po.created_at, po.sent_at, po.expected_on::text as expected_on,
           count(i.id)::int as lines, coalesce(sum(i.quantity), 0)::int as ordered,
           coalesce(sum(i.received_qty), 0)::int as received,
           coalesce(sum(i.quantity * i.unit_cost_paise), 0)::bigint as total
      from ${schema.purchaseOrders} po
      join ${schema.locations} l on l.id = po.location_id
      left join ${schema.purchaseOrderItems} i on i.po_id = po.id
     where true
       ${opts.locationId ? sql`and po.location_id = ${opts.locationId}` : sql``}
       ${
         opts.status === 'open'
           ? sql`and po.status in ('draft', 'sent', 'partly_received')`
           : opts.status
             ? sql`and po.status = ${opts.status}`
             : sql``
       }
     group by po.id, l.name
     order by po.created_at desc limit 300`)) as unknown as {
    id: string;
    po_no: string;
    location_id: string;
    location_name: string;
    supplier_name: string;
    status: PoStatus;
    created_at: Date | string;
    sent_at: Date | string | null;
    expected_on: string | null;
    lines: number;
    ordered: number;
    received: number;
    total: string | number;
  }[];
  return rows.map((r) => ({
    id: r.id,
    poNo: r.po_no,
    locationId: r.location_id,
    locationName: r.location_name,
    supplierName: r.supplier_name,
    status: r.status,
    lines: Number(r.lines),
    orderedUnits: Number(r.ordered),
    receivedUnits: Number(r.received),
    totalPaise: Number(r.total),
    createdAt: new Date(r.created_at).toISOString(),
    sentAt: r.sent_at ? new Date(r.sent_at).toISOString() : null,
    expectedOn: r.expected_on,
    late:
      !!r.expected_on &&
      r.expected_on < today &&
      (r.status === 'sent' || r.status === 'partly_received'),
  }));
}

export interface PoDetail {
  id: string;
  poNo: string;
  status: PoStatus;
  locationId: string;
  location: {
    name: string;
    code: string;
    address: string;
    city: string;
    state: string;
    pincode: string;
    phone: string | null;
    gstin: string | null;
  };
  brandId: string | null;
  brandName: string | null;
  supplierName: string;
  supplierEmail: string | null;
  supplierPhone: string | null;
  supplierGstin: string | null;
  expectedOn: string | null;
  notes: string;
  createdAt: string;
  createdByName: string | null;
  sentAt: string | null;
  sentByName: string | null;
  closedAt: string | null;
  items: {
    id: string;
    skuId: string;
    skuCode: string;
    title: string;
    productName: string;
    quantity: number;
    receivedQty: number;
    unitCostPaise: number;
  }[];
  receipts: {
    id: string;
    createdAt: string;
    invoiceNo: string | null;
    units: number;
    receivedByName: string | null;
  }[];
  totalPaise: number;
  canManage: boolean;
}

export async function purchaseOrderDetail(ctx: AdminContext, id: string): Promise<PoDetail> {
  const [po] = (await ctx.db.execute(sql`
    select po.*, l.name as l_name, l.code as l_code, l.address_line as l_address, l.city as l_city,
           l.state as l_state, l.pincode as l_pincode, l.phone as l_phone, l.gstin as l_gstin,
           b.name as brand_name, c.full_name as created_by_name, s.full_name as sent_by_name
      from ${schema.purchaseOrders} po
      join ${schema.locations} l on l.id = po.location_id
      left join ${schema.brands} b on b.id = po.brand_id
      left join ${schema.profiles} c on c.id = po.created_by
      left join ${schema.profiles} s on s.id = po.sent_by
     where po.id = ${id}`)) as unknown as Record<string, unknown>[];
  if (!po) throw notFound('purchase order');
  const locationId = po.location_id as string;
  assertAtLocation(ctx.actor, locationId, 'staff');
  const [items, receipts] = await Promise.all([
    ctx.db.execute(sql`
      select i.id, i.sku_id, k.sku_code, k.title, p.name as product_name, i.quantity, i.received_qty,
             i.unit_cost_paise
        from ${schema.purchaseOrderItems} i
        join ${schema.skus} k on k.id = i.sku_id join ${schema.products} p on p.id = k.product_id
       where i.po_id = ${id} order by p.name, k.sku_code`) as unknown as Promise<
      {
        id: string;
        sku_id: string;
        sku_code: string;
        title: string;
        product_name: string;
        quantity: number;
        received_qty: number;
        unit_cost_paise: number;
      }[]
    >,
    ctx.db.execute(sql`
      select r.id, r.created_at, r.invoice_no, pr.full_name as received_by_name,
             (select coalesce(sum(ri.quantity), 0) from ${schema.purchaseReceiptItems} ri where ri.receipt_id = r.id)::int as units
        from ${schema.purchaseReceipts} r
        left join ${schema.profiles} pr on pr.id = r.received_by
       where r.po_id = ${id} order by r.created_at`) as unknown as Promise<
      {
        id: string;
        created_at: Date | string;
        invoice_no: string | null;
        received_by_name: string | null;
        units: number;
      }[]
    >,
  ]);
  const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
  const list = items.map((i) => ({
    id: i.id,
    skuId: i.sku_id,
    skuCode: i.sku_code,
    title: i.title,
    productName: i.product_name,
    quantity: Number(i.quantity),
    receivedQty: Number(i.received_qty),
    unitCostPaise: Number(i.unit_cost_paise),
  }));
  return {
    id,
    poNo: po.po_no as string,
    status: po.status as PoStatus,
    locationId,
    location: {
      name: po.l_name as string,
      code: po.l_code as string,
      address: (po.l_address as string) ?? '',
      city: (po.l_city as string) ?? '',
      state: (po.l_state as string) ?? '',
      pincode: (po.l_pincode as string) ?? '',
      phone: (po.l_phone as string | null) ?? null,
      gstin: (po.l_gstin as string | null) ?? null,
    },
    brandId: (po.brand_id as string | null) ?? null,
    brandName: (po.brand_name as string | null) ?? null,
    supplierName: po.supplier_name as string,
    supplierEmail: (po.supplier_email as string | null) ?? null,
    supplierPhone: (po.supplier_phone as string | null) ?? null,
    supplierGstin: (po.supplier_gstin as string | null) ?? null,
    expectedOn: po.expected_on ? String(po.expected_on).slice(0, 10) : null,
    notes: (po.notes as string) ?? '',
    createdAt: iso(po.created_at)!,
    createdByName: (po.created_by_name as string | null) ?? null,
    sentAt: iso(po.sent_at),
    sentByName: (po.sent_by_name as string | null) ?? null,
    closedAt: iso(po.closed_at),
    items: list,
    receipts: receipts.map((r) => ({
      id: r.id,
      createdAt: new Date(r.created_at).toISOString(),
      invoiceNo: r.invoice_no,
      units: Number(r.units),
      receivedByName: r.received_by_name,
    })),
    totalPaise: list.reduce((a, i) => a + i.quantity * i.unitCostPaise, 0),
    canManage: canAtLocation(ctx.actor, locationId, 'manager'),
  };
}

export interface SupplierPerformanceRow {
  supplierName: string;
  orders: number;
  late: number;
  /** Average days from sending to the first goods arriving. */
  avgLeadDays: number | null;
  /** Share of first deliveries on or before the expected date, in basis points. */
  onTimeBp: number | null;
  /** Received ÷ ordered units on closed orders, in basis points. */
  fillBp: number | null;
  promisedLeadDays: number | null;
}

/** How suppliers deliver: lead time, on-time share and fill rate over the last `days`. */
export async function supplierPerformance(
  ctx: AdminContext,
  opts: { days?: number; locationId?: string; now?: Date } = {},
): Promise<SupplierPerformanceRow[]> {
  if (opts.locationId) assertAtLocation(ctx.actor, opts.locationId, 'manager');
  else if (!isAdmin(ctx.actor) && !managerLocationIds(ctx.actor).length)
    throw forbidden('managers only');
  const locations = opts.locationId
    ? [opts.locationId]
    : isAdmin(ctx.actor)
      ? null
      : managerLocationIds(ctx.actor);
  const now = opts.now ?? new Date();
  const since = new Date(now.getTime() - (opts.days ?? 180) * 86_400_000).toISOString();
  const today = istParts(now).date;
  const rows = (await ctx.db.execute(sql`
    with po as (
      select po.*, (select coalesce(sum(quantity), 0) from ${schema.purchaseOrderItems} i where i.po_id = po.id) as ordered,
             (select coalesce(sum(received_qty), 0) from ${schema.purchaseOrderItems} i where i.po_id = po.id) as received
        from ${schema.purchaseOrders} po
       where po.sent_at >= ${since} and po.status <> 'cancelled'
         ${locations ? sql`and po.location_id = any(${uuidArray(locations)})` : sql``}
    )
    select po.supplier_name,
           count(*)::int as orders,
           count(*) filter (where po.status in ('sent', 'partly_received') and po.expected_on < ${today}::date)::int as late,
           round(avg(extract(epoch from (po.first_received_at - po.sent_at)) / 86400)
                 filter (where po.first_received_at is not null)::numeric, 1)::float as avg_lead,
           (10000 * count(*) filter (where po.first_received_at is not null and po.expected_on is not null
                                           and (po.first_received_at at time zone 'Asia/Kolkata')::date <= po.expected_on)
              / nullif(count(*) filter (where po.first_received_at is not null and po.expected_on is not null), 0))::int as on_time,
           (10000 * sum(po.received) filter (where po.status = 'received')
              / nullif(sum(po.ordered) filter (where po.status = 'received'), 0))::int as fill,
           max(bs.lead_time_days)::int as promised
      from po left join ${schema.brandSuppliers} bs on bs.brand_id = po.brand_id
     group by po.supplier_name
     order by count(*) desc, po.supplier_name`)) as unknown as {
    supplier_name: string;
    orders: number;
    late: number;
    avg_lead: number | null;
    on_time: number | null;
    fill: number | null;
    promised: number | null;
  }[];
  return rows.map((r) => ({
    supplierName: r.supplier_name,
    orders: Number(r.orders),
    late: Number(r.late),
    avgLeadDays: r.avg_lead == null ? null : Number(r.avg_lead),
    onTimeBp: r.on_time == null ? null : Number(r.on_time),
    fillBp: r.fill == null ? null : Number(r.fill),
    promisedLeadDays: r.promised == null ? null : Number(r.promised),
  }));
}

/** Purchase orders sent but late (expected date passed), for the dashboard and store pages. */
export async function latePurchaseOrders(
  ctx: AdminContext,
  opts: { locationId?: string; now?: Date } = {},
): Promise<number> {
  const today = istParts(opts.now ?? new Date()).date;
  if (opts.locationId && !canAtLocation(ctx.actor, opts.locationId, 'staff')) return 0;
  if (!opts.locationId && !isAdmin(ctx.actor)) return 0;
  const [r] = (await ctx.db.execute(sql`
    select count(*)::int as n from ${schema.purchaseOrders}
     where status in ('sent', 'partly_received') and expected_on < ${today}::date
       ${opts.locationId ? sql`and location_id = ${opts.locationId}` : sql``}`)) as unknown as {
    n: number;
  }[];
  return Number(r?.n ?? 0);
}
