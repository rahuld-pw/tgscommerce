import { type Executor, schema, sql } from '@gk/db';
import { listProducts, type ProductCard } from '../catalog/queries';
import { type BooklistSummary, publishedBooklists } from './booklists';

/**
 * Kit finder (D-187): school → class → that class's published lists and kits. Classes are the
 * ones with a published list or an active kit for the school, so no step leads nowhere.
 */
export async function finderClasses(
  db: Executor,
  schoolId: string,
): Promise<{ grade: number; lists: number; kits: number }[]> {
  const rows = (await db.execute(sql`
    with l as (
      select b.grade, count(*)::int as n from ${schema.booklists} b
      where b.school_id = ${schoolId} and b.status = 'published' group by b.grade
    ), k as (
      select pg.grade, count(distinct p.id)::int as n
      from ${schema.products} p
      join ${schema.productSchools} ps on ps.product_id = p.id
      join ${schema.productGrades} pg on pg.product_id = p.id
      where ps.school_id = ${schoolId} and p.type = 'kit' and p.status = 'active'
      group by pg.grade
    )
    select coalesce(l.grade, k.grade)::int as grade, coalesce(l.n, 0) as lists, coalesce(k.n, 0) as kits
    from l full join k on k.grade = l.grade
    order by 1`)) as unknown as { grade: number; lists: number; kits: number }[];
  return [...rows];
}

export interface FinderResult {
  school: { id: string; name: string; slug: string; city: string };
  grade: number;
  lists: BooklistSummary[];
  kits: ProductCard[];
}

/** What a school's class needs: its lists and kits (kits priced and filtered for the pincode). */
export async function finderResult(
  db: Executor,
  input: { schoolSlug: string; grade: number; pincode?: string | null },
): Promise<FinderResult | null> {
  const [school] = await db
    .select({
      id: schema.schools.id,
      name: schema.schools.name,
      slug: schema.schools.slug,
      city: schema.schools.city,
    })
    .from(schema.schools)
    .where(sql`${schema.schools.slug} = ${input.schoolSlug} and ${schema.schools.active}`)
    .limit(1);
  if (!school) return null;
  const [lists, kits] = await Promise.all([
    publishedBooklists(db, { schoolId: school.id, grade: input.grade }),
    listProducts(
      db,
      { type: 'kit', schoolSlug: school.slug, grade: input.grade, pageSize: 12 },
      { pincode: input.pincode ?? null },
    ),
  ]);
  return { school, grade: input.grade, lists, kits: kits.items };
}

/** An active school by slug, for the finder steps. */
export async function finderSchool(db: Executor, slug: string) {
  const [school] = await db
    .select({
      id: schema.schools.id,
      name: schema.schools.name,
      slug: schema.schools.slug,
      city: schema.schools.city,
    })
    .from(schema.schools)
    .where(sql`${schema.schools.slug} = ${slug} and ${schema.schools.active}`)
    .limit(1);
  return school ?? null;
}
