import { type Database, type Executor, schema, sql } from '@gk/db';
import { resolveAvailability } from '../availability';
import { addToCart, type CartOwner } from '../cart';
import { DomainError, invalid, notFound } from '../errors';
import { type BooklistSummary, publishedBooklists } from './booklists';
import { listChildren } from './family';

/**
 * "Buy it again" (D-154). A past order's lines go back into the cart as ids and quantities only:
 * the cart re-prices and re-checks them like any add (rule 1), so old prices are never reused.
 * For a sibling, `forChildName` replaces the name on personalised lines (name labels).
 */
export interface ReorderResult {
  added: number;
  /** Products that cannot be ordered at the pincode now (out of stock or not sold). */
  missing: string[];
}

export async function reorderToCart(
  db: Database,
  owner: CartOwner,
  input: {
    userId: string;
    orderNo: string;
    pincode: string | null;
    prefer?: 'pickup' | 'delivery';
    forChildName?: string | null;
    now?: Date;
  },
): Promise<ReorderResult> {
  if (!input.pincode) throw new DomainError('location_required', 'choose your location first', 422);
  const rows = (await db.execute(sql`
    select oi.sku_id, oi.quantity, oi.product_name, oi.kit_components_snapshot, oi.personalisation,
           p.personalised, s.active and p.status = 'active' and not (p.kit_only and p.type = 'standard') as sellable
      from ${schema.orderItems} oi
      join ${schema.orders} o on o.id = oi.order_id
      join ${schema.skus} s on s.id = oi.sku_id
      join ${schema.products} p on p.id = s.product_id
     where o.order_no = ${input.orderNo} and o.user_id = ${input.userId}
     order by oi.created_at, oi.id`)) as unknown as {
    sku_id: string;
    quantity: number;
    product_name: string;
    kit_components_snapshot: { skuId: string; selected: boolean }[] | null;
    personalisation: string | null;
    personalised: boolean;
    sellable: boolean;
  }[];
  if (!rows.length) throw notFound('order');
  const lines = rows.map((r) => ({
    skuId: r.sku_id,
    quantity: Number(r.quantity),
    name: r.product_name,
    deselectedComponentIds: (r.kit_components_snapshot ?? [])
      .filter((c) => !c.selected)
      .map((c) => c.skuId),
    personalisation: r.personalised
      ? input.forChildName?.trim() || r.personalisation || null
      : null,
    sellable: r.sellable,
  }));
  const sellable = lines.filter((l) => l.sellable);
  const avail = sellable.length
    ? await resolveAvailability(
        db,
        sellable.map((l) => ({
          skuId: l.skuId,
          quantity: l.quantity,
          deselectedComponentIds: l.deselectedComponentIds,
        })),
        input.pincode,
        { now: input.now },
      )
    : { items: [] };
  const missing: string[] = [];
  let added = 0;
  for (const [i, l] of sellable.entries()) {
    const a = avail.items[i];
    if (!a?.serviceable || a.maxQuantity < l.quantity) {
      missing.push(l.name);
      continue;
    }
    const pickup = a.pickupLocations.find((p) => p.available >= l.quantity);
    const usePickup = !!pickup && (input.prefer === 'pickup' || a.deliveryOptions.length === 0);
    try {
      await addToCart(db, owner, {
        skuId: l.skuId,
        quantity: l.quantity,
        deselectedComponentIds: l.deselectedComponentIds,
        fulfilment: usePickup ? 'pickup' : 'delivery',
        pickupLocationId: usePickup ? pickup!.locationId : null,
        personalisation: l.personalisation,
      });
    } catch (e) {
      // Already holding all there is (D-207): report it like any missing item.
      if (
        e instanceof DomainError &&
        (e.code === 'out_of_stock' || e.code === 'not_enough_stock')
      ) {
        missing.push(l.name);
        continue;
      }
      throw e;
    }
    added += 1;
  }
  for (const l of lines) if (!l.sellable) missing.push(l.name);
  if (!added && !missing.length) throw invalid('nothing to add');
  return { added, missing: [...new Set(missing)] };
}

/** Each child's list for this class and, once published, for the class after (D-154). */
export interface ChildLists {
  childId: string;
  current: BooklistSummary | null;
  next: BooklistSummary | null;
}

export async function childBooklists(db: Executor, userId: string): Promise<ChildLists[]> {
  const [kids, lists] = await Promise.all([listChildren(db, userId), publishedBooklists(db)]);
  // Newest academic year first, so a new session's list wins over last year's.
  const newest = (schoolId: string, grade: number) =>
    lists
      .filter((b) => b.schoolId === schoolId && b.grade === grade)
      .sort((a, b) => (a.academicYear < b.academicYear ? 1 : -1))[0] ?? null;
  return kids.map((k) => ({
    childId: k.id,
    current: k.schoolId && k.grade !== null ? newest(k.schoolId, k.grade) : null,
    next: k.schoolId && k.grade !== null && k.grade < 12 ? newest(k.schoolId, k.grade + 1) : null,
  }));
}
