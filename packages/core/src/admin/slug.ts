import { schema, sql } from '@gk/db';
import { slugify } from '@gk/validators';
import { invalid } from '../errors';
import type { AdminContext } from './tx';

const TABLES = {
  category: schema.categories,
  product: schema.products,
  school: schema.schools,
  brand: schema.brands,
} as const;

/**
 * A free slug made from `name` for a new or edited row: `maths-book`, then `maths-book-2`, ….
 * Used when the admin leaves the slug empty. Kits are products, so they share product slugs.
 */
export async function autoSlug(
  ctx: AdminContext,
  kind: keyof typeof TABLES,
  name: string,
  excludeId?: string,
): Promise<string> {
  const base = slugify(name, 70);
  if (!base) throw invalid('slug: add a slug (the name has no letters or digits to use)');
  const table = TABLES[kind];
  const rows = await ctx.db
    .select({ slug: table.slug })
    .from(table)
    .where(
      sql`(${table.slug} = ${base} or ${table.slug} like ${`${base}-%`})${
        excludeId ? sql` and ${table.id} <> ${excludeId}` : sql``
      }`,
    );
  const taken = new Set(rows.map((r) => r.slug));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
}
