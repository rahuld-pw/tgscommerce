import {
  type AuditEntry,
  type Executor,
  schema,
  sql,
  type Tx,
  withServiceTx,
  writeAudit,
} from '@gk/db';
import { canActAtLocation, isAdmin } from '@gk/auth/roles';
import type { MovementType } from '@gk/validators';
import { invalidateServiceable, invalidateStock } from '../availability';
import { DomainError, forbidden, invalid } from '../errors';
import { type AdminContext, type Audit, mapDbError } from '../admin/tx';
import { uuidArray } from '../sql';

export type LedgerRef =
  | 'order'
  | 'checkout'
  | 'transfer'
  | 'receipt'
  | 'count'
  | 'kit_assembly'
  | 'return'
  | 'exchange'
  | 'preorder'
  | 'adjustment'
  | 'write_off';

/** One stock change at one (sku, location). Deltas default to 0. */
export interface Move {
  skuId: string;
  locationId: string;
  type: MovementType;
  onHand?: number;
  reserved?: number;
  /** in_transit_in is derived from transfers, so it is not a ledger column (PLAN §D). */
  inTransit?: number;
  refType: LedgerRef;
  refId?: string | null;
  reason?: string | null;
}

export interface LevelAfter {
  skuId: string;
  locationId: string;
  onHand: number;
  reserved: number;
  inTransitIn: number;
}

export interface LedgerActor {
  actorType: 'user' | 'system' | 'job' | 'provider_webhook';
  actorId?: string | null;
}

export const insufficientStock = (details: unknown, message = 'not enough stock') =>
  new DomainError('insufficient_stock', message, 409, details);

/**
 * The only code path that changes inventory_levels. Applies the moves in (sku_id, location_id)
 * order (deadlock-free locking, CLAUDE.md rule 2) with a conditional UPDATE that keeps
 * on_hand ≥ reserved ≥ 0, and appends a ledger row for every on-hand/reserved change.
 * Returns the level after each move, in the caller's order.
 */
export async function applyMoves(
  tx: Tx,
  moves: readonly Move[],
  actor: LedgerActor,
): Promise<LevelAfter[]> {
  const order = moves
    .map((m, i) => ({ m, i }))
    .sort(
      (a, b) =>
        a.m.skuId.localeCompare(b.m.skuId) ||
        a.m.locationId.localeCompare(b.m.locationId) ||
        a.i - b.i,
    );
  const out = new Array<LevelAfter>(moves.length);
  const ledger: (typeof schema.inventoryMovements.$inferInsert)[] = [];

  for (const { m, i } of order) {
    const dOn = m.onHand ?? 0;
    const dRes = m.reserved ?? 0;
    const dTr = m.inTransit ?? 0;
    for (const d of [dOn, dRes, dTr]) {
      if (!Number.isSafeInteger(d)) throw invalid('quantity must be a whole number');
    }
    await tx.execute(sql`
      insert into ${schema.inventoryLevels} (sku_id, location_id)
      values (${m.skuId}, ${m.locationId}) on conflict do nothing`);
    const rows = (await tx.execute<{
      on_hand: number;
      reserved: number;
      in_transit_in: number;
    }>(sql`
      update ${schema.inventoryLevels}
         set on_hand = on_hand + ${dOn}::int,
             reserved = reserved + ${dRes}::int,
             in_transit_in = in_transit_in + ${dTr}::int,
             version = version + 1,
             updated_at = now()
       where sku_id = ${m.skuId} and location_id = ${m.locationId}
         and on_hand + ${dOn}::int >= 0
         and reserved + ${dRes}::int >= 0
         and reserved + ${dRes}::int <= on_hand + ${dOn}::int
         and in_transit_in + ${dTr}::int >= 0
      returning on_hand, reserved, in_transit_in`)) as unknown as {
      on_hand: number;
      reserved: number;
      in_transit_in: number;
    }[];
    const row = rows[0];
    if (!row) {
      const [cur] = (await tx.execute<{ code: string; on_hand: number; reserved: number }>(sql`
        select s.sku_code as code, coalesce(l.on_hand, 0)::int as on_hand, coalesce(l.reserved, 0)::int as reserved
        from ${schema.skus} s
        left join ${schema.inventoryLevels} l on l.sku_id = s.id and l.location_id = ${m.locationId}
        where s.id = ${m.skuId}`)) as unknown as {
        code: string;
        on_hand: number;
        reserved: number;
      }[];
      throw insufficientStock(
        {
          skuId: m.skuId,
          skuCode: cur?.code,
          locationId: m.locationId,
          onHand: cur?.on_hand ?? 0,
          reserved: cur?.reserved ?? 0,
          requested: { onHand: dOn, reserved: dRes },
        },
        `not enough stock for ${cur?.code ?? m.skuId} (on hand ${cur?.on_hand ?? 0}, reserved ${cur?.reserved ?? 0})`,
      );
    }
    out[i] = {
      skuId: m.skuId,
      locationId: m.locationId,
      onHand: row.on_hand,
      reserved: row.reserved,
      inTransitIn: row.in_transit_in,
    };
    if (dOn !== 0 || dRes !== 0) {
      ledger.push({
        skuId: m.skuId,
        locationId: m.locationId,
        type: m.type,
        qtyOnHandDelta: dOn,
        qtyReservedDelta: dRes,
        refType: m.refType,
        refId: m.refId ?? null,
        reason: m.reason ?? null,
        actorType: actor.actorType,
        actorId: actor.actorId ?? null,
      });
    }
  }
  if (ledger.length) await tx.insert(schema.inventoryMovements).values(ledger);
  return out;
}

/** Drop availability caches for SKUs whose stock changed (call after commit). */
export function stockChanged(skuIds: Iterable<string>): void {
  const ids = [...new Set(skuIds)];
  if (!ids.length) return;
  invalidateStock(ids);
  invalidateServiceable();
}

export interface InvTx {
  tx: Tx;
  actorId: string;
  audit: Audit;
  move: (moves: readonly Move[]) => Promise<LevelAfter[]>;
}

/**
 * Run a stock operation on the service path (CLAUDE.md: explicit permission check + audit).
 * `fn` must call `assertAtLocation` (or similar) before its first write. Availability caches
 * are invalidated after commit; Postgres errors become DomainErrors.
 */
export async function inventoryTx<T>(ctx: AdminContext, fn: (t: InvTx) => Promise<T>): Promise<T> {
  const touched = new Set<string>();
  try {
    const out = await withServiceTx(ctx.db, (tx) =>
      fn({
        tx,
        actorId: ctx.actor.userId,
        audit: (e: Pick<AuditEntry, 'action' | 'entityType' | 'entityId' | 'before' | 'after'>) =>
          writeAudit(tx, {
            ...e,
            actorType: 'user',
            actorId: ctx.actor.userId,
            ip: ctx.ip ?? null,
            userAgent: ctx.userAgent ?? null,
          }),
        move: async (moves) => {
          const res = await applyMoves(tx, moves, {
            actorType: 'user',
            actorId: ctx.actor.userId,
          });
          for (const m of moves) touched.add(m.skuId);
          return res;
        },
      }),
    );
    stockChanged(touched);
    return out;
  } catch (e) {
    throw mapDbError(e);
  }
}

export type LocationRole = 'staff' | 'manager' | 'admin';

/** Server-side role check for a store-scoped action. Admins may act anywhere. */
export function canAtLocation(
  actor: AdminContext['actor'],
  locationId: string,
  role: LocationRole,
): boolean {
  if (role === 'admin') return isAdmin(actor);
  return canActAtLocation(actor, locationId, { managerOnly: role === 'manager' });
}

export function assertAtLocation(
  actor: AdminContext['actor'],
  locationId: string,
  role: LocationRole,
): void {
  if (!canAtLocation(actor, locationId, role)) {
    throw forbidden(
      role === 'staff'
        ? 'you do not work at this location'
        : role === 'manager'
          ? 'only the store manager or an admin can do this'
          : 'only an admin can do this',
    );
  }
}

export type SkuKind = 'standard' | 'virtual_kit' | 'preassembled_kit';
export interface SkuInfo {
  id: string;
  code: string;
  title: string;
  productName: string;
  kind: SkuKind;
  active: boolean;
  /** D-204: a standard product sold only inside kits (not on its own in the shop). */
  kitOnly: boolean;
}

/** Look SKUs up by id or code. Unknown entries are simply missing from the result. */
export async function loadSkus(
  db: Executor,
  by: { ids?: readonly string[]; codes?: readonly string[] },
): Promise<SkuInfo[]> {
  const ids = by.ids ?? [];
  const codes = by.codes ?? [];
  if (!ids.length && !codes.length) return [];
  const rows = (await db.execute(sql`
    select s.id, s.sku_code as code, s.title, p.name as product_name,
           (s.active and p.status = 'active') as active,
           (p.kit_only and k.sku_id is null) as kit_only,
           case when k.sku_id is null then 'standard'
                when k.stock_mode = 'virtual' then 'virtual_kit'
                when k.stock_mode = 'packed' then 'standard'
                else 'preassembled_kit' end as kind
    from ${schema.skus} s
    join ${schema.products} p on p.id = s.product_id
    left join ${schema.kits} k on k.sku_id = s.id
    where s.id = any(${uuidArray([...ids])})
       or ${
         codes.length
           ? sql`lower(s.sku_code) in (${sql.join(
               codes.map((c) => sql`${c.toLowerCase()}`),
               sql`, `,
             )})`
           : sql`false`
       }`)) as unknown as {
    id: string;
    code: string;
    title: string;
    product_name: string;
    active: boolean;
    kit_only: boolean;
    kind: SkuKind;
  }[];
  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    title: r.title,
    productName: r.product_name,
    kind: r.kind,
    active: r.active,
    kitOnly: r.kit_only,
  }));
}

/**
 * Resolve SKU-code lines to stockable SKUs (virtual kits hold no stock of their own).
 * Merges duplicate codes; throws one `invalid` listing every bad code.
 */
export async function resolveStockLines<L extends { skuCode: string; quantity: number }>(
  db: Executor,
  lines: readonly L[],
  opts: { allowPreassembledKits?: boolean } = {},
): Promise<(L & { sku: SkuInfo })[]> {
  const skus = await loadSkus(db, { codes: lines.map((l) => l.skuCode) });
  const byCode = new Map(skus.map((s) => [s.code.toLowerCase(), s]));
  const problems: string[] = [];
  const merged = new Map<string, L & { sku: SkuInfo }>();
  for (const l of lines) {
    const sku = byCode.get(l.skuCode.toLowerCase());
    if (!sku) problems.push(`${l.skuCode}: unknown SKU code`);
    else if (sku.kind === 'virtual_kit')
      problems.push(`${l.skuCode}: virtual kits hold no stock; move the components instead`);
    else if (sku.kind === 'preassembled_kit' && !opts.allowPreassembledKits)
      problems.push(`${l.skuCode}: pre-assembled kits are built with "Assemble kits"`);
    else {
      const prev = merged.get(sku.id);
      if (prev) prev.quantity += l.quantity;
      else merged.set(sku.id, { ...l, sku });
    }
  }
  if (problems.length) throw invalid(problems.join('\n'), { problems });
  return [...merged.values()];
}
