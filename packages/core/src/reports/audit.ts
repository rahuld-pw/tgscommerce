import { schema, sql } from '@gk/db';
import type { AdminContext } from '../admin/tx';
import { assertCan } from '../authz';
import { rangeBounds } from './index';

export interface AuditFilter {
  entityType?: string | null;
  entityId?: string | null;
  /** Matches the start of the action, e.g. `order.` or `inventory.receive`. */
  action?: string | null;
  /** Actor email or phone (exact), or `system`. */
  actor?: string | null;
  from?: string | null;
  to?: string | null;
  /** Keyset cursor: only entries with a smaller id. */
  before?: number | null;
}

export interface AuditRow {
  id: number;
  createdAt: Date;
  actorType: string;
  actorId: string | null;
  actorLabel: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  before: unknown;
  after: unknown;
  ip: string | null;
}

export const AUDIT_PAGE = 50;

/** The audit log, newest first, keyset-paginated by id (append-only table, D-096). */
export async function listAudit(
  ctx: AdminContext,
  f: AuditFilter = {},
): Promise<{ rows: AuditRow[]; nextBefore: number | null; entityTypes: string[] }> {
  assertCan(ctx.actor, 'audit.read');
  const bounds = f.from && f.to ? rangeBounds({ from: f.from, to: f.to }) : null;
  const actor = f.actor?.trim();
  const where = sql.join(
    [
      sql`true`,
      f.entityType ? sql`a.entity_type = ${f.entityType}` : undefined,
      f.entityId?.trim() ? sql`a.entity_id = ${f.entityId.trim()}` : undefined,
      f.action?.trim()
        ? sql`a.action like ${`${f.action.trim().replace(/[%_\\]/g, '\\$&')}%`}`
        : undefined,
      actor === 'system'
        ? sql`a.actor_type <> 'user'`
        : actor
          ? sql`a.actor_id in (select id from ${schema.profiles} where email = ${actor} or phone = ${actor})`
          : undefined,
      bounds
        ? sql`a.created_at >= ${bounds.start}::timestamptz and a.created_at < ${bounds.end}::timestamptz`
        : undefined,
      f.before ? sql`a.id < ${f.before}` : undefined,
    ].filter((x) => x !== undefined),
    sql` and `,
  );
  const rows = (await ctx.db.execute(sql`
    select a.id::int as id, a.created_at as "createdAt", a.actor_type::text as "actorType",
           a.actor_id as "actorId", coalesce(p.email::text, p.phone, p.full_name) as "actorLabel",
           a.action, a.entity_type as "entityType", a.entity_id as "entityId",
           a.before, a.after, a.ip
      from ${schema.auditLogs} a
      left join ${schema.profiles} p on p.id = a.actor_id
     where ${where}
     order by a.id desc
     limit ${AUDIT_PAGE + 1}`)) as unknown as (AuditRow & { createdAt: string | Date })[];
  const types = (await ctx.db.execute(
    sql`select distinct entity_type from ${schema.auditLogs} order by 1`,
  )) as unknown as { entity_type: string }[];
  const page = rows.slice(0, AUDIT_PAGE).map((r) => ({ ...r, createdAt: new Date(r.createdAt) }));
  return {
    rows: page,
    nextBefore: rows.length > AUDIT_PAGE ? page.at(-1)!.id : null,
    entityTypes: types.map((t) => t.entity_type),
  };
}
