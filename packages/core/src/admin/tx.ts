import type { HasRoles } from '@gk/auth/roles';
import { type AuditEntry, type Database, type Tx, withUserContext, writeAudit } from '@gk/db';
import { assertCan, type Permission } from '../authz';
import { conflict, DomainError, forbidden, invalid } from '../errors';

export interface Actor extends HasRoles {
  userId: string;
}

/** Who is acting, plus request metadata for the audit log. */
export interface AdminContext {
  db: Database;
  actor: Actor;
  ip?: string | null;
  userAgent?: string | null;
}

export type Audit = (
  entry: Pick<AuditEntry, 'action' | 'entityType' | 'entityId' | 'before' | 'after'>,
) => Promise<void>;

/**
 * Run an admin write: server-side permission check, then a transaction under the actor's RLS
 * context (so the database re-checks the role), with an `audit` helper bound to the actor.
 * Postgres constraint errors become DomainErrors.
 */
export async function adminTx<T>(
  ctx: AdminContext,
  permission: Permission,
  fn: (tx: Tx, audit: Audit) => Promise<T>,
): Promise<T> {
  assertCan(ctx.actor, permission);
  try {
    return await withUserContext(ctx.db, { userId: ctx.actor.userId }, (tx) =>
      fn(tx, (e) =>
        writeAudit(tx, {
          ...e,
          actorType: 'user',
          actorId: ctx.actor.userId,
          ip: ctx.ip ?? null,
          userAgent: ctx.userAgent ?? null,
        }),
      ),
    );
  } catch (e) {
    throw mapDbError(e);
  }
}

interface PgErrorLike {
  code?: string;
  constraint_name?: string;
  constraint?: string;
  detail?: string;
  message?: string;
}

/** Translate Postgres errors (possibly wrapped by Drizzle) into DomainErrors; pass others through. */
export function mapDbError(e: unknown): unknown {
  if (e instanceof DomainError) return e;
  const pg = ((e as { cause?: unknown })?.cause ?? e) as PgErrorLike;
  const constraint = pg.constraint_name ?? pg.constraint;
  switch (pg.code) {
    case '23505':
      return conflict(constraint ? `duplicate value (${constraint})` : 'duplicate value');
    case '23503':
      return invalid('referenced record does not exist or is still in use', { constraint });
    case '23514':
    case '22P02':
      return invalid(pg.message ?? 'constraint violated', { constraint });
    case '42501':
      return forbidden('not allowed by row-level security');
    default:
      return e;
  }
}
