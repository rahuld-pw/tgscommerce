import { releaseCreditHolds } from '../credits';
import { type Database, type Executor, schema, sql, type Tx } from '@gk/db';
import { invalid } from '../errors';
import { uuidArray } from '../sql';
import { applyMoves, type LedgerActor, loadSkus, type Move, stockChanged } from './ledger';

/**
 * Stock reservations (SPEC §6, PLAN §E.4): `active → committed | released | expired`.
 * reserve/release run inside the caller's transaction (checkout, Phase 4); the caller calls
 * `stockChanged(result.skuIds)` after commit. Expiry is a job (reservation-expiry).
 */
export interface ReserveLine {
  skuId: string;
  locationId: string;
  quantity: number;
}

export interface KitLine extends ReserveLine {
  /** Optional components the customer removed (virtual kits only). */
  deselectedComponentSkuIds?: readonly string[];
}

const DEFAULT_TTL_MINUTES = 15;

export async function reservationTtlMinutes(db: Executor): Promise<number> {
  const [row] = await db
    .select({ value: schema.settings.value })
    .from(schema.settings)
    .where(sql`${schema.settings.key} = 'reservation_ttl_minutes'`);
  const v = Number(row?.value);
  return Number.isInteger(v) && v > 0 && v <= 24 * 60 ? v : DEFAULT_TTL_MINUTES;
}

/**
 * Turn cart lines into stock lines: a virtual kit becomes its (selected) components, everything
 * else stays as is. Duplicate (sku, location) pairs are merged.
 */
export async function expandKitLines(
  db: Executor,
  lines: readonly KitLine[],
): Promise<ReserveLine[]> {
  const ids = [...new Set(lines.map((l) => l.skuId))];
  const kinds = new Map((await loadSkus(db, { ids })).map((s) => [s.id, s.kind]));
  const virtual = ids.filter((id) => kinds.get(id) === 'virtual_kit');
  const comps = virtual.length
    ? await db
        .select({
          kitSkuId: schema.kitComponents.kitSkuId,
          skuId: schema.kitComponents.componentSkuId,
          qty: schema.kitComponents.quantity,
          optional: schema.kitComponents.optional,
        })
        .from(schema.kitComponents)
        .where(sql`${schema.kitComponents.kitSkuId} = any(${uuidArray(virtual)})`)
    : [];
  const out = new Map<string, ReserveLine>();
  const add = (skuId: string, locationId: string, quantity: number) => {
    const key = `${skuId}|${locationId}`;
    const prev = out.get(key);
    if (prev) prev.quantity += quantity;
    else out.set(key, { skuId, locationId, quantity });
  };
  for (const l of lines) {
    const kind = kinds.get(l.skuId);
    if (!kind) throw invalid(`unknown SKU ${l.skuId}`);
    if (kind !== 'virtual_kit') {
      add(l.skuId, l.locationId, l.quantity);
      continue;
    }
    const removed = new Set(l.deselectedComponentSkuIds ?? []);
    for (const c of comps.filter((c) => c.kitSkuId === l.skuId)) {
      if (removed.has(c.skuId)) {
        if (!c.optional) throw invalid('a required kit component cannot be removed');
        continue;
      }
      add(c.skuId, l.locationId, c.qty * l.quantity);
    }
  }
  return [...out.values()];
}

/**
 * Reserve stock for a checkout session. All or nothing: throws `insufficient_stock` (and the
 * caller's transaction rolls back) if any line cannot be covered. Lines must be stock lines
 * (see expandKitLines).
 */
export async function reserveStock(
  tx: Tx,
  args: {
    checkoutSessionId: string;
    lines: readonly ReserveLine[];
    expiresAt: Date;
    actor: LedgerActor;
  },
): Promise<{ reservationIds: string[]; skuIds: string[] }> {
  if (!args.lines.length) return { reservationIds: [], skuIds: [] };
  for (const l of args.lines) {
    if (!Number.isInteger(l.quantity) || l.quantity <= 0)
      throw invalid('quantity must be positive');
  }
  const kinds = await loadSkus(tx, { ids: args.lines.map((l) => l.skuId) });
  if (kinds.some((k) => k.kind === 'virtual_kit')) {
    throw invalid('expand virtual kits into components before reserving');
  }
  const moves: Move[] = args.lines.map((l) => ({
    skuId: l.skuId,
    locationId: l.locationId,
    type: 'reservation',
    reserved: l.quantity,
    refType: 'checkout',
    refId: args.checkoutSessionId,
  }));
  await applyMoves(tx, moves, args.actor);
  const rows = await tx
    .insert(schema.stockReservations)
    .values(
      args.lines.map((l) => ({
        checkoutSessionId: args.checkoutSessionId,
        skuId: l.skuId,
        locationId: l.locationId,
        quantity: l.quantity,
        expiresAt: args.expiresAt,
      })),
    )
    .returning({ id: schema.stockReservations.id });
  return { reservationIds: rows.map((r) => r.id), skuIds: args.lines.map((l) => l.skuId) };
}

type Reservation = typeof schema.stockReservations.$inferSelect;

async function releaseRows(
  tx: Tx,
  rows: Reservation[],
  status: 'released' | 'expired',
  actor: LedgerActor,
) {
  if (!rows.length) return;
  await applyMoves(
    tx,
    rows.map((r) => ({
      skuId: r.skuId,
      locationId: r.locationId,
      type: 'release' as const,
      reserved: -r.quantity,
      refType: 'checkout' as const,
      refId: r.checkoutSessionId,
      reason: status === 'expired' ? 'reservation expired' : 'reservation released',
    })),
    actor,
  );
  await tx
    .update(schema.stockReservations)
    .set({ status, updatedAt: sql`now()` })
    .where(sql`${schema.stockReservations.id} = any(${uuidArray(rows.map((r) => r.id))})`);
}

/** Release a session's active reservations (payment failed or cancelled). Idempotent. */
export async function releaseReservations(
  tx: Tx,
  checkoutSessionId: string,
  actor: LedgerActor,
): Promise<{ released: number; skuIds: string[] }> {
  const rows = await tx
    .select()
    .from(schema.stockReservations)
    .where(
      sql`${schema.stockReservations.checkoutSessionId} = ${checkoutSessionId} and ${schema.stockReservations.status} = 'active'`,
    )
    .orderBy(schema.stockReservations.skuId, schema.stockReservations.locationId)
    .for('update');
  await releaseRows(tx, rows, 'released', actor);
  return { released: rows.length, skuIds: rows.map((r) => r.skuId) };
}

/**
 * Expire active reservations past `expires_at` unless their checkout session is paid. Batches
 * use `FOR UPDATE SKIP LOCKED`, so concurrent runs (cron + worker) never double-release.
 * Open/payment-pending sessions that lost their hold are marked expired.
 */
export async function expireReservations(
  db: Database,
  opts: { now?: Date; batchSize?: number; maxBatches?: number } = {},
): Promise<{ expired: number; sessions: number }> {
  const now = opts.now ?? new Date();
  const batchSize = opts.batchSize ?? 200;
  const actor: LedgerActor = { actorType: 'job' };
  let expired = 0;
  const sessions = new Set<string>();
  for (let b = 0; b < (opts.maxBatches ?? 50); b++) {
    const { rows, skuIds } = await db.transaction(async (tx) => {
      const rows = (await tx.execute(sql`
        select r.* from ${schema.stockReservations} r
        left join ${schema.checkoutSessions} c on c.id = r.checkout_session_id
        where r.status = 'active' and r.expires_at <= ${now.toISOString()}::timestamptz
          and coalesce(c.status::text, 'open') <> 'paid'
        order by r.sku_id, r.location_id
        limit ${batchSize}
        for update of r skip locked`)) as unknown as Record<string, unknown>[];
      const mapped: Reservation[] = rows.map((r) => ({
        id: r.id as string,
        checkoutSessionId: r.checkout_session_id as string,
        skuId: r.sku_id as string,
        locationId: r.location_id as string,
        quantity: Number(r.quantity),
        status: r.status as Reservation['status'],
        expiresAt: new Date(r.expires_at as string),
        orderItemId: (r.order_item_id as string | null) ?? null,
        createdAt: new Date(r.created_at as string),
        updatedAt: new Date(r.updated_at as string),
      }));
      await releaseRows(tx, mapped, 'expired', actor);
      const ids = [...new Set(mapped.map((r) => r.checkoutSessionId))];
      if (ids.length) {
        await tx.execute(sql`
          update ${schema.checkoutSessions} set status = 'expired', updated_at = now()
          where id = any(${uuidArray(ids)}) and status in ('open', 'payment_pending')
            and expires_at <= ${now.toISOString()}::timestamptz`);
        // Gift card / credit note holds of the lapsed sessions go back too (D-158).
        await releaseCreditHolds(tx, ids);
      }
      return { rows: mapped, skuIds: mapped.map((r) => r.skuId) };
    });
    stockChanged(skuIds);
    expired += rows.length;
    for (const r of rows) sessions.add(r.checkoutSessionId);
    if (rows.length < batchSize) break;
  }
  return { expired, sessions: sessions.size };
}
