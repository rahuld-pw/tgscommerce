import { type Database, type Executor, schema, sql } from '@gk/db';
import { resolveAvailability } from '../availability';
import type { ItemAvailability } from '../availability/compute';
import { DomainError, invalid, notFound } from '../errors';
import { enqueueNotices } from '../notifications/enqueue';
import { uuidArray } from '../sql';

/**
 * "Notify me when it's back" (DECISIONS D-168). A signed-in customer asks to be told when a
 * sold-out size or item is in stock again for their pincode. The `stock-alerts` job checks
 * waiting alerts through `resolveAvailability` (the one source of availability) and sends one
 * `stock.back` message per alert, then marks it notified. Back-orders don't count as back in
 * stock. Alerts not met within 120 days expire.
 */
export type StockAlertStatus = 'waiting' | 'notified' | 'cancelled' | 'expired';
export const STOCK_ALERT_MAX = 50;
export const STOCK_ALERT_DAYS = 120;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PINCODE = /^[1-9]\d{5}$/;

export interface StockAlertView {
  id: string;
  skuId: string;
  skuCode: string;
  productName: string;
  skuTitle: string;
  slug: string;
  pincode: string;
  status: StockAlertStatus;
  createdAt: string;
  notifiedAt: string | null;
}

/** In stock now for this pincode: a pickup or delivery option that is not a back-order. */
export function inStockNow(a: ItemAvailability | undefined): boolean {
  if (!a?.serviceable) return false;
  return (
    a.pickupLocations.some((p) => !p.backorder && p.available > 0) ||
    a.deliveryOptions.some((d) => !d.backorder && d.available > 0)
  );
}

/** Start waiting for a SKU (idempotent: one waiting alert per customer and SKU). */
export async function watchStock(
  db: Database,
  userId: string,
  input: { skuId: string; pincode: string },
): Promise<{ id: string; created: boolean }> {
  if (!UUID.test(input.skuId)) throw invalid('choose an item');
  if (!PINCODE.test(input.pincode)) throw invalid('choose your pincode first');
  return db.transaction(async (tx) => {
    const [sku] = (await tx.execute(sql`
      select k.id from ${schema.skus} k join ${schema.products} p on p.id = k.product_id
       where k.id = ${input.skuId} and k.active and p.status = 'active'
         and not p.kit_only`)) as unknown as {
      id: string;
    }[];
    if (!sku) throw notFound('item');
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`salert:${userId}`}))`);
    const [cur] = (await tx.execute(sql`
      select id from ${schema.stockAlerts}
       where user_id = ${userId} and sku_id = ${input.skuId} and status = 'waiting'`)) as unknown as {
      id: string;
    }[];
    if (cur) {
      await tx.execute(sql`
        update ${schema.stockAlerts} set pincode = ${input.pincode}, updated_at = now()
         where id = ${cur.id}`);
      return { id: cur.id, created: false };
    }
    const [n] = (await tx.execute(sql`
      select count(*)::int as n from ${schema.stockAlerts}
       where user_id = ${userId} and status = 'waiting'`)) as unknown as { n: number }[];
    if (Number(n?.n ?? 0) >= STOCK_ALERT_MAX)
      throw new DomainError(
        'too_many_alerts',
        `you are already waiting for ${STOCK_ALERT_MAX} items; remove some first`,
        422,
      );
    const [row] = await tx
      .insert(schema.stockAlerts)
      .values({ userId, skuId: input.skuId, pincode: input.pincode })
      .returning({ id: schema.stockAlerts.id });
    return { id: row!.id, created: true };
  });
}

/** Stop waiting. */
export async function cancelStockAlert(db: Database, userId: string, id: string): Promise<void> {
  if (!UUID.test(id)) throw notFound('alert');
  const rows = (await db.execute(sql`
    update ${schema.stockAlerts} set status = 'cancelled', updated_at = now()
     where id = ${id} and user_id = ${userId} and status = 'waiting'
    returning id`)) as unknown as { id: string }[];
  if (!rows.length) throw notFound('alert');
}

/** Which of these SKUs the customer is waiting for (product page buttons). */
export async function watchingSkus(
  db: Executor,
  userId: string,
  skuIds: readonly string[],
): Promise<string[]> {
  if (!skuIds.length) return [];
  const rows = (await db.execute(sql`
    select sku_id from ${schema.stockAlerts}
     where user_id = ${userId} and status = 'waiting' and sku_id = any(${uuidArray(skuIds)})`)) as unknown as {
    sku_id: string;
  }[];
  return rows.map((r) => r.sku_id);
}

/** The customer's alerts: waiting first, then the last 30 days of the rest. */
export async function myStockAlerts(db: Executor, userId: string): Promise<StockAlertView[]> {
  const rows = (await db.execute(sql`
    select a.id, a.sku_id, k.sku_code, p.name as product_name, k.title as sku_title, p.slug,
           a.pincode, a.status, a.created_at, a.notified_at
      from ${schema.stockAlerts} a
      join ${schema.skus} k on k.id = a.sku_id
      join ${schema.products} p on p.id = k.product_id
     where a.user_id = ${userId}
       and (a.status = 'waiting' or a.updated_at > now() - interval '30 days')
     order by a.status = 'waiting' desc, a.created_at desc
     limit 100`)) as unknown as Record<string, unknown>[];
  return rows.map((r) => ({
    id: r.id as string,
    skuId: r.sku_id as string,
    skuCode: r.sku_code as string,
    productName: r.product_name as string,
    skuTitle: r.sku_title as string,
    slug: r.slug as string,
    pincode: String(r.pincode),
    status: r.status as StockAlertStatus,
    createdAt: new Date(r.created_at as string).toISOString(),
    notifiedAt: r.notified_at ? new Date(r.notified_at as string).toISOString() : null,
  }));
}

/**
 * Job `stock-alerts`: tell customers whose item is back in stock for their pincode. Each alert
 * is claimed (waiting → notified) and its message queued in one transaction, so it is sent
 * exactly once. Inactive items and alerts older than `STOCK_ALERT_DAYS` expire.
 */
export async function runStockAlerts(
  db: Database,
  opts: { now?: Date; skuIds?: readonly string[]; limit?: number } = {},
): Promise<{ checked: number; notified: number; expired: number }> {
  const now = opts.now ?? new Date();
  const expired = (await db.execute(sql`
    update ${schema.stockAlerts} a set status = 'expired', updated_at = now()
      from ${schema.skus} k join ${schema.products} p on p.id = k.product_id
     where k.id = a.sku_id and a.status = 'waiting'
       and (a.created_at < ${new Date(now.getTime() - STOCK_ALERT_DAYS * 86_400_000).toISOString()}
            or not k.active or p.status <> 'active')
    returning a.id`)) as unknown as { id: string }[];
  const waiting = (await db.execute(sql`
    select a.id, a.user_id, a.sku_id, a.pincode, k.sku_code, k.title as sku_title,
           p.name as product_name, p.slug
      from ${schema.stockAlerts} a
      join ${schema.skus} k on k.id = a.sku_id
      join ${schema.products} p on p.id = k.product_id
     where a.status = 'waiting'
       ${opts.skuIds?.length ? sql`and a.sku_id = any(${uuidArray(opts.skuIds)})` : sql``}
     order by a.created_at
     limit ${opts.limit ?? 2000}`)) as unknown as {
    id: string;
    user_id: string;
    sku_id: string;
    pincode: string;
    sku_code: string;
    sku_title: string;
    product_name: string;
    slug: string;
  }[];
  let notified = 0;
  const byPincode = Map.groupBy(waiting, (a) => String(a.pincode));
  for (const [pincode, alerts] of byPincode) {
    const skuIds = [...new Set(alerts.map((a) => a.sku_id))];
    const res = await resolveAvailability(
      db,
      skuIds.map((skuId) => ({ skuId, quantity: 1 })),
      pincode,
      { fresh: true, now },
    );
    const back = new Set(res.items.filter(inStockNow).map((i) => i.skuId));
    const due = alerts.filter((a) => back.has(a.sku_id));
    for (const a of due) {
      const sent = await db.transaction(async (tx) => {
        const claimed = (await tx.execute(sql`
          update ${schema.stockAlerts} set status = 'notified', notified_at = ${now.toISOString()},
                 updated_at = now()
           where id = ${a.id} and status = 'waiting' returning id`)) as unknown as { id: string }[];
        if (!claimed.length) return false;
        const title =
          a.sku_title && a.sku_title !== a.product_name
            ? `${a.product_name} (${a.sku_title})`
            : a.product_name;
        await enqueueNotices(tx, [
          {
            userId: a.user_id,
            templateKey: 'stock.back',
            payload: {
              title,
              skuId: a.sku_id,
              path: `/p/${a.slug}?sku=${encodeURIComponent(a.sku_code)}`,
            },
          },
        ]);
        return true;
      });
      if (sent) notified++;
    }
  }
  return { checked: waiting.length, notified, expired: expired.length };
}
