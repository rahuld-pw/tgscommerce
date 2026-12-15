import { type Executor, schema, sql } from '@gk/db';

/** Read one setting; falls back when missing or when `valid` rejects the stored value. */
export async function readSetting<T>(
  db: Executor,
  key: string,
  fallback: T,
  valid: (v: unknown) => v is T,
): Promise<T> {
  const [row] = await db
    .select({ value: schema.settings.value })
    .from(schema.settings)
    .where(sql`${schema.settings.key} = ${key}`);
  return row && valid(row.value) ? row.value : fallback;
}

export const isPositiveInt = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v > 0;
export const isNonNegativeInt = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0;
export const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
