import { sql, type SQL } from '@gk/db';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Bind a list of UUIDs as ONE `uuid[]` parameter. Drizzle expands JS arrays in `sql``…``
 * into `($1, $2, …)`, which `= any(...)` cannot take; this passes a Postgres array literal.
 */
export function uuidArray(ids: readonly string[]): SQL {
  for (const id of ids) if (!UUID_RE.test(id)) throw new TypeError(`Not a UUID: ${id}`);
  return sql`${`{${ids.join(',')}}`}::uuid[]`;
}

/** Bind a list of strings as ONE `text[]` parameter (elements are quoted and escaped). */
export function textArray(values: readonly string[]): SQL {
  const lit = values.map((v) => `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`).join(',');
  return sql`${`{${lit}}`}::text[]`;
}
