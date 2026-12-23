import { fillBackorders } from '../fulfilment/backorders';
import { schema, sql, type Tx } from '@gk/db';
import type { z } from 'zod';
import {
  countAddItemSchema,
  countDecisionSchema,
  type CountRecordInput,
  countRecordSchema,
  type CountStartInput,
  countStartSchema,
} from '@gk/validators';
import { conflict, invalid, notFound } from '../errors';
import type { AdminContext } from '../admin/tx';
import { assertAtLocation, inventoryTx, type Move, resolveStockLines } from './ledger';
import { assertLocation } from './stock';

type Count = typeof schema.stockCounts.$inferSelect;

/**
 * Cycle counts (PLAN §D): draft → submitted → approved | rejected.
 * Starting a count snapshots on-hand as `system_qty`. On approval each counted line posts an
 * `adjustment` of (counted − snapshot), so sales made while counting are not double-counted.
 */
async function lockCount(tx: Tx, id: string): Promise<Count> {
  const [c] = await tx
    .select()
    .from(schema.stockCounts)
    .where(sql`${schema.stockCounts.id} = ${id}`)
    .for('update');
  if (!c) throw notFound('stock count');
  return c;
}

function expectStatus(c: Count, status: Count['status']) {
  if (c.status !== status) throw conflict(`this count is ${c.status}; expected ${status}`);
}

export async function startCount(ctx: AdminContext, raw: CountStartInput) {
  const input = countStartSchema.parse(raw);
  assertAtLocation(ctx.actor, input.locationId, 'staff');
  return inventoryTx(ctx, async ({ tx, actorId, audit }) => {
    await assertLocation(tx, input.locationId);
    let scope = 'All items';
    let categoryFilter = sql`true`;
    if (input.categoryId) {
      const [cat] = await tx
        .select({ path: schema.categories.path, name: schema.categories.name })
        .from(schema.categories)
        .where(sql`${schema.categories.id} = ${input.categoryId}`);
      if (!cat) throw notFound('category');
      scope = cat.name;
      categoryFilter = sql`exists (select 1 from ${schema.categories} c
        where c.id = p.category_id and (c.path = ${cat.path} or c.path like ${`${cat.path}/%`}))`;
    }
    const [count] = await tx
      .insert(schema.stockCounts)
      .values({
        locationId: input.locationId,
        scopeNote: input.note ? `${scope} — ${input.note}` : scope,
        countedBy: actorId,
      })
      .returning();
    // Every stockable SKU with a level row here (zero included); inactive SKUs only if stocked.
    const inserted = await tx.execute(sql`
      insert into ${schema.stockCountItems} (count_id, sku_id, system_qty)
      select ${count!.id}, l.sku_id, l.on_hand
      from ${schema.inventoryLevels} l
      join ${schema.skus} s on s.id = l.sku_id
      join ${schema.products} p on p.id = s.product_id
      left join ${schema.kits} k on k.sku_id = s.id
      where l.location_id = ${input.locationId}
        and (k.sku_id is null or k.stock_mode <> 'virtual')
        and (s.active or l.on_hand <> 0)
        and ${categoryFilter}`);
    await audit({
      action: 'count.start',
      entityType: 'stock_count',
      entityId: count!.id,
      after: { locationId: input.locationId, scope, items: inserted.count },
    });
    return { id: count!.id, items: inserted.count };
  });
}

export async function addCountItem(ctx: AdminContext, raw: z.infer<typeof countAddItemSchema>) {
  const input = countAddItemSchema.parse(raw);
  return inventoryTx(ctx, async ({ tx }) => {
    const c = await lockCount(tx, input.countId);
    assertAtLocation(ctx.actor, c.locationId, 'staff');
    expectStatus(c, 'draft');
    const [line] = await resolveStockLines(tx, [{ skuCode: input.skuCode, quantity: 1 }], {
      allowPreassembledKits: true,
    });
    const [row] = await tx.execute<{ id: string }>(sql`
      insert into ${schema.stockCountItems} (count_id, sku_id, system_qty)
      values (${c.id}, ${line!.sku.id}, coalesce((select on_hand from ${schema.inventoryLevels}
        where sku_id = ${line!.sku.id} and location_id = ${c.locationId}), 0))
      on conflict (count_id, sku_id) do nothing
      returning id`);
    if (!row) throw conflict(`${line!.sku.code} is already on this count`);
    return { itemId: (row as { id: string }).id };
  });
}

export async function recordCounts(ctx: AdminContext, raw: CountRecordInput) {
  const input = countRecordSchema.parse(raw);
  return inventoryTx(ctx, async ({ tx }) => {
    const c = await lockCount(tx, input.countId);
    assertAtLocation(ctx.actor, c.locationId, 'staff');
    expectStatus(c, 'draft');
    let updated = 0;
    for (const l of input.lines) {
      const res = await tx
        .update(schema.stockCountItems)
        .set({ countedQty: l.countedQty })
        .where(
          sql`${schema.stockCountItems.id} = ${l.itemId} and ${schema.stockCountItems.countId} = ${c.id}`,
        );
      updated += res.count;
    }
    if (updated !== input.lines.length) throw invalid('unknown count line');
    return { updated };
  });
}

export async function submitCount(ctx: AdminContext, countId: string) {
  return inventoryTx(ctx, async ({ tx, audit }) => {
    const c = await lockCount(tx, countId);
    assertAtLocation(ctx.actor, c.locationId, 'staff');
    expectStatus(c, 'draft');
    const [stats] = (await tx.execute(sql`
      select count(counted_qty)::int as counted, count(*)::int as total,
             count(*) filter (where counted_qty is not null and counted_qty <> system_qty)::int as variances
      from ${schema.stockCountItems} where count_id = ${c.id}`)) as unknown as {
      counted: number;
      total: number;
      variances: number;
    }[];
    if (!stats || stats.counted === 0) throw invalid('enter at least one counted quantity');
    await tx
      .update(schema.stockCounts)
      .set({ status: 'submitted', submittedAt: sql`now()`, updatedAt: sql`now()` })
      .where(sql`${schema.stockCounts.id} = ${c.id}`);
    await audit({
      action: 'count.submit',
      entityType: 'stock_count',
      entityId: c.id,
      before: { status: c.status },
      after: { status: 'submitted', ...stats },
    });
    return stats;
  });
}

/** Manager decision on a submitted count. Approval posts the variances as adjustments. */
export async function decideCount(ctx: AdminContext, raw: z.infer<typeof countDecisionSchema>) {
  const input = countDecisionSchema.parse(raw);
  return inventoryTx(ctx, async (inv) => {
    const { tx, actorId, move, audit } = inv;
    const c = await lockCount(tx, input.countId);
    assertAtLocation(ctx.actor, c.locationId, 'manager');
    expectStatus(c, 'submitted');
    let adjusted = 0;
    if (input.approve) {
      const items = await tx
        .select()
        .from(schema.stockCountItems)
        .where(
          sql`${schema.stockCountItems.countId} = ${c.id} and ${schema.stockCountItems.countedQty} is not null and ${schema.stockCountItems.countedQty} <> ${schema.stockCountItems.systemQty}`,
        );
      const moves: Move[] = items.map((i) => ({
        skuId: i.skuId,
        locationId: c.locationId,
        type: 'adjustment',
        onHand: i.countedQty! - i.systemQty,
        refType: 'count',
        refId: c.id,
        reason: `Stock count: counted ${i.countedQty}, expected ${i.systemQty}`,
      }));
      await move(moves);
      adjusted = moves.length;
      const up = moves.filter((m) => (m.onHand ?? 0) > 0).map((m) => m.skuId);
      if (up.length) await fillBackorders(inv, { locationIds: [c.locationId], skuIds: up });
    }
    const status = input.approve ? 'approved' : 'rejected';
    await tx
      .update(schema.stockCounts)
      .set({
        status,
        approvedBy: actorId,
        approvedAt: sql`now()`,
        scopeNote: input.reason
          ? sql`concat_ws(E'\n', ${schema.stockCounts.scopeNote}, ${`${status}: ${input.reason}`}::text)`
          : schema.stockCounts.scopeNote,
        updatedAt: sql`now()`,
      })
      .where(sql`${schema.stockCounts.id} = ${c.id}`);
    await audit({
      action: input.approve ? 'count.approve' : 'count.reject',
      entityType: 'stock_count',
      entityId: c.id,
      before: { status: c.status },
      after: { status, adjustedLines: adjusted, reason: input.reason ?? null },
    });
    return { status, adjusted };
  });
}
