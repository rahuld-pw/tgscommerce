import { isAdmin } from '@gk/auth/roles';
import { type Database, type Tx, writeAudit } from '@gk/db';
import type { PaymentProvider } from '@gk/payments';
import type { Shipping } from '@gk/shipping';
import type { Actor } from '../admin/tx';
import { mapDbError } from '../admin/tx';
import { type LedgerActor, stockChanged } from '../inventory/ledger';
import type { Who } from './machine';

/** What fulfilment services need from the outside world (real or fake adapters). */
export interface FulfilmentDeps {
  db: Database;
  payments: PaymentProvider;
  /** CODE_PEPPER: hashes pickup codes and delivery OTPs. */
  pepper: string;
  /** Courier providers (Phase 7). Courier actions refuse when absent. */
  shipping?: Shipping;
}

/** A person (with roles) or the system (jobs, webhooks, internal follow-ups). */
export type FulfilmentActor =
  | { kind: 'user'; user: Actor; ip?: string | null; userAgent?: string | null }
  | { kind: 'system'; actorType: 'system' | 'job' | 'provider_webhook' };

export const systemActor = (
  actorType: 'system' | 'job' | 'provider_webhook' = 'system',
): FulfilmentActor => ({
  kind: 'system',
  actorType,
});

export function ledgerActor(a: FulfilmentActor): LedgerActor {
  return a.kind === 'user'
    ? { actorType: 'user', actorId: a.user.userId }
    : { actorType: a.actorType, actorId: null };
}

/**
 * Who the actor is relative to one shipment. Admin and store roles come from role grants; the
 * agent role needs both the delivery_agent grant at the location and the assignment.
 */
export function rolesFor(
  a: FulfilmentActor,
  s: { locationId: string; agentId: string | null },
  orderUserId: string,
): Set<Who> {
  if (a.kind === 'system') return new Set<Who>(['system']);
  const out = new Set<Who>();
  const u = a.user;
  if (isAdmin(u)) out.add('admin');
  for (const g of u.roles) {
    if (g.locationId !== s.locationId) continue;
    if (g.role === 'store_staff' || g.role === 'store_manager') out.add('staff');
    if (g.role === 'store_manager') out.add('manager');
    if (g.role === 'delivery_agent' && s.agentId === u.userId) out.add('agent');
  }
  if (u.userId === orderUserId) out.add('customer');
  return out;
}

/** Collected inside the transaction, acted on after commit. */
export interface FxContext {
  tx: Tx;
  actor: FulfilmentActor;
  now: Date;
  /** SKUs whose stock changed (availability caches dropped after commit). */
  skus: Set<string>;
  /** Refund rows to send to the payment provider after commit. */
  refunds: string[];
  audit: (e: {
    action: string;
    entityType: string;
    entityId: string;
    before?: unknown;
    after?: unknown;
  }) => Promise<void>;
}

export interface FxResult<T> {
  value: T;
  refunds: string[];
}

/**
 * Run a fulfilment write on the service path. Callers check permissions explicitly (rolesFor /
 * transition) before writing; every change is audited. After commit: availability caches are
 * dropped and new refunds are sent to the provider (failures are retried by the refund job).
 */
export async function fulfilmentTx<T>(
  deps: FulfilmentDeps,
  actor: FulfilmentActor,
  fn: (fx: FxContext) => Promise<T>,
  opts: { now?: Date } = {},
): Promise<T> {
  const skus = new Set<string>();
  const refunds: string[] = [];
  const now = opts.now ?? new Date();
  let value: T;
  try {
    value = await deps.db.transaction(async (tx) =>
      fn({
        tx,
        actor,
        now,
        skus,
        refunds,
        audit: (e) =>
          writeAudit(tx, {
            action: e.action,
            entityType: e.entityType,
            entityId: e.entityId,
            before: e.before ?? null,
            after: e.after ?? null,
            ...(actor.kind === 'user'
              ? {
                  actorType: 'user' as const,
                  actorId: actor.user.userId,
                  ip: actor.ip ?? null,
                  userAgent: actor.userAgent ?? null,
                }
              : { actorType: actor.actorType, actorId: null }),
          }),
      }),
    );
  } catch (e) {
    throw mapDbError(e);
  }
  stockChanged(skus);
  if (refunds.length) {
    const { processRefund } = await import('./refunds');
    for (const id of refunds) await processRefund(deps, id, { now });
  }
  return value;
}
