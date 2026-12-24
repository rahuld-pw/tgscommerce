import { fillBackorders } from '../fulfilment/backorders';
import { schema, sql, type Tx } from '@gk/db';
import {
  type AdjustInput,
  adjustInputSchema,
  type ReceiveInput,
  receiveInputSchema,
  type ReorderLevelInput,
  reorderLevelInputSchema,
} from '@gk/validators';
import { invalid, notFound } from '../errors';
import type { AdminContext } from '../admin/tx';
import { assertAtLocation, inventoryTx, type InvTx, loadSkus, resolveStockLines } from './ledger';

export async function assertLocation(tx: Tx, id: string) {
  const [loc] = await tx
    .select({ id: schema.locations.id, active: schema.locations.active })
    .from(schema.locations)
    .where(sql`${schema.locations.id} = ${id}`);
  if (!loc) throw notFound('location');
  return loc;
}

/**
 * Goods received from a supplier (purchase receipt). Store manager or admin.
 * Updates the weighted-average cost per (sku, location).
 */
export async function receiveStock(ctx: AdminContext, raw: ReceiveInput) {
  const input = receiveInputSchema.parse(raw);
  assertAtLocation(ctx.actor, input.locationId, 'manager');
  return inventoryTx(ctx, async (inv) => {
    await assertLocation(inv.tx, input.locationId);
    const lines = await resolveStockLines(inv.tx, input.lines);
    return receiveLines(inv, {
      locationId: input.locationId,
      supplierName: input.supplierName,
      invoiceNo: input.invoiceNo ?? null,
      invoiceDate: input.invoiceDate ?? null,
      notes: input.notes ?? null,
      poId: null,
      lines: lines.map((l) => ({
        skuId: l.sku.id,
        skuCode: l.sku.code,
        quantity: l.quantity,
        unitCostPaise: l.unitCostPaise,
      })),
    });
  });
}

export interface ReceiveLine {
  skuId: string;
  skuCode: string;
  quantity: number;
  unitCostPaise: number;
}

/**
 * Book a supplier receipt inside an inventory transaction: receipt rows, `receipt` ledger moves,
 * waiting back-orders filled first, weighted-average cost, audit. The caller checks roles.
 */
export async function receiveLines(
  inv: InvTx,
  r: {
    locationId: string;
    supplierName: string;
    invoiceNo: string | null;
    invoiceDate: string | null;
    notes: string | null;
    poId: string | null;
    lines: ReceiveLine[];
  },
) {
  const { tx, actorId, move, audit } = inv;
  const lines = r.lines.filter((l) => l.quantity > 0);
  if (!lines.length) throw invalid('nothing to receive');
  const [receipt] = await tx
    .insert(schema.purchaseReceipts)
    .values({
      locationId: r.locationId,
      supplierName: r.supplierName,
      poId: r.poId,
      invoiceNo: r.invoiceNo,
      invoiceDate: r.invoiceDate,
      notes: r.notes,
      receivedBy: actorId,
    })
    .returning();
  await tx.insert(schema.purchaseReceiptItems).values(
    lines.map((l) => ({
      receiptId: receipt!.id,
      skuId: l.skuId,
      quantity: l.quantity,
      unitCostPaise: l.unitCostPaise,
    })),
  );
  const after = await move(
    lines.map((l) => ({
      skuId: l.skuId,
      locationId: r.locationId,
      type: 'receipt' as const,
      onHand: l.quantity,
      refType: 'receipt' as const,
      refId: receipt!.id,
      reason: r.supplierName,
    })),
  );
  // New stock goes to waiting back-orders first, oldest first (D-160).
  await fillBackorders(inv, {
    locationIds: [r.locationId],
    skuIds: lines.map((l) => l.skuId),
  });
  // Weighted-average cost: (old avg × units before + cost × received) ÷ units after.
  for (const [i, l] of lines.entries()) {
    const before = Math.max(after[i]!.onHand - l.quantity, 0);
    await tx.execute(sql`
      insert into ${schema.skuLocationCosts} (sku_id, location_id, avg_cost_paise)
      values (${l.skuId}, ${r.locationId}, ${l.unitCostPaise})
      on conflict (sku_id, location_id) do update
        set avg_cost_paise = round(
              (${schema.skuLocationCosts.avgCostPaise}::numeric * ${before} + ${l.unitCostPaise}::numeric * ${l.quantity})
              / nullif(${before + l.quantity}, 0))::int,
            updated_at = now()`);
  }
  await audit({
    action: 'inventory.receive',
    entityType: 'purchase_receipt',
    entityId: receipt!.id,
    after: {
      locationId: r.locationId,
      supplierName: r.supplierName,
      invoiceNo: r.invoiceNo,
      poId: r.poId,
      lines: lines.map((l) => ({
        sku: l.skuCode,
        quantity: l.quantity,
        unitCostPaise: l.unitCostPaise,
      })),
    },
  });
  return { receiptId: receipt!.id, lines: lines.length };
}

/** Manual correction or write-off (damage). Store manager or admin; reason required. */
export async function adjustStock(ctx: AdminContext, raw: AdjustInput) {
  const input = adjustInputSchema.parse(raw);
  assertAtLocation(ctx.actor, input.locationId, 'manager');
  return inventoryTx(ctx, async (inv) => {
    const { tx, move, audit } = inv;
    await assertLocation(tx, input.locationId);
    const [sku] = await loadSkus(tx, { ids: [input.skuId] });
    if (!sku) throw notFound('SKU');
    if (sku.kind === 'virtual_kit') throw invalid('virtual kits hold no stock of their own');
    const [after] = await move([
      {
        skuId: sku.id,
        locationId: input.locationId,
        type: input.kind,
        onHand: input.delta,
        refType: 'adjustment',
        reason: input.reason,
      },
    ]);
    if (input.delta > 0)
      await fillBackorders(inv, { locationIds: [input.locationId], skuIds: [sku.id] });
    await audit({
      action: input.kind === 'damage' ? 'inventory.damage' : 'inventory.adjust',
      entityType: 'inventory_level',
      entityId: sku.id,
      before: { locationId: input.locationId, onHand: after!.onHand - input.delta },
      after: {
        locationId: input.locationId,
        onHand: after!.onHand,
        delta: input.delta,
        reason: input.reason,
        sku: sku.code,
      },
    });
    return after!;
  });
}

/** Low-stock threshold per (sku, location). Store manager or admin. */
export async function setReorderLevel(ctx: AdminContext, raw: ReorderLevelInput) {
  const input = reorderLevelInputSchema.parse(raw);
  assertAtLocation(ctx.actor, input.locationId, 'manager');
  return inventoryTx(ctx, async ({ tx, audit }) => {
    await assertLocation(tx, input.locationId);
    const [sku] = await loadSkus(tx, { ids: [input.skuId] });
    if (!sku) throw notFound('SKU');
    if (sku.kind === 'virtual_kit') throw invalid('virtual kits hold no stock of their own');
    const [prev] = await tx
      .select({ reorderLevel: schema.inventoryLevels.reorderLevel })
      .from(schema.inventoryLevels)
      .where(
        sql`${schema.inventoryLevels.skuId} = ${sku.id} and ${schema.inventoryLevels.locationId} = ${input.locationId}`,
      )
      .for('update');
    await tx
      .insert(schema.inventoryLevels)
      .values({ skuId: sku.id, locationId: input.locationId, reorderLevel: input.reorderLevel })
      .onConflictDoUpdate({
        target: [schema.inventoryLevels.skuId, schema.inventoryLevels.locationId],
        set: { reorderLevel: input.reorderLevel, updatedAt: sql`now()` },
      });
    await audit({
      action: 'inventory.reorder_level',
      entityType: 'inventory_level',
      entityId: sku.id,
      before: { locationId: input.locationId, reorderLevel: prev?.reorderLevel ?? 0 },
      after: { locationId: input.locationId, reorderLevel: input.reorderLevel, sku: sku.code },
    });
  });
}
