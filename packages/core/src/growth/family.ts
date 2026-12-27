import { type Database, type Executor, schema, sql } from '@gk/db';
import { GRADE_MAX, GRADE_MIN } from '@gk/validators';
import { invalid, notFound } from '../errors';

/**
 * Family accounts (D-135): one parent account holds several children, each with a school,
 * class and section. The shop uses them to show each child's booklist and to pre-fill name
 * labels. Rows are the parent's own (RLS own_all); services filter by user explicitly.
 */
export interface Child {
  id: string;
  name: string;
  schoolId: string | null;
  schoolName: string | null;
  schoolSlug: string | null;
  grade: number | null;
  section: string | null;
  /** YYYY-MM-DD (D-190). */
  birthDate: string | null;
}

export interface ChildInput {
  name: string;
  schoolId?: string | null;
  grade?: number | null;
  section?: string | null;
  birthDate?: string | null;
}

const MAX_CHILDREN = 8;

export async function listChildren(db: Executor, userId: string): Promise<Child[]> {
  const rows = (await db.execute(sql`
    select c.id, c.name, c.school_id, s.name as school_name, s.slug as school_slug, c.grade, c.section,
           to_char(c.birth_date, 'YYYY-MM-DD') as birth_date
      from ${schema.studentProfiles} c left join ${schema.schools} s on s.id = c.school_id
     where c.user_id = ${userId} order by c.created_at, c.name`)) as unknown as {
    id: string;
    name: string;
    school_id: string | null;
    school_name: string | null;
    school_slug: string | null;
    grade: number | null;
    section: string | null;
    birth_date: string | null;
  }[];
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    schoolId: r.school_id,
    schoolName: r.school_name,
    schoolSlug: r.school_slug,
    grade: r.grade === null ? null : Number(r.grade),
    section: r.section,
    birthDate: r.birth_date,
  }));
}

function clean(input: ChildInput) {
  const name = input.name.trim().replace(/\s+/g, ' ');
  if (name.length < 1 || name.length > 60) throw invalid('name must be 1 to 60 characters');
  const grade = input.grade ?? null;
  if (grade !== null && (!Number.isInteger(grade) || grade < GRADE_MIN || grade > GRADE_MAX))
    throw invalid('unknown class');
  const section = input.section?.trim().toUpperCase() || null;
  if (section && !/^[A-Z0-9]{1,4}$/.test(section)) throw invalid('section is 1 to 4 letters');
  const birthDate = input.birthDate?.trim() || null;
  if (birthDate) {
    const d = new Date(`${birthDate}T00:00:00Z`);
    const today = new Date();
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(birthDate) ||
      Number.isNaN(d.getTime()) ||
      d.toISOString().slice(0, 10) !== birthDate ||
      d > today ||
      today.getUTCFullYear() - d.getUTCFullYear() > 30
    )
      throw invalid('birth date must be a real date in the last 30 years');
  }
  return { name, schoolId: input.schoolId || null, grade, section, birthDate };
}

export async function saveChild(
  db: Database,
  userId: string,
  input: ChildInput & { id?: string | null },
): Promise<string> {
  const v = clean(input);
  return db.transaction(async (tx) => {
    if (v.schoolId) {
      const [s] = await tx
        .select({ id: schema.schools.id })
        .from(schema.schools)
        .where(sql`${schema.schools.id} = ${v.schoolId} and ${schema.schools.active}`);
      if (!s) throw invalid('unknown school');
    }
    if (input.id) {
      const rows = await tx
        .update(schema.studentProfiles)
        .set({ ...v, updatedAt: new Date() })
        .where(
          sql`${schema.studentProfiles.id} = ${input.id} and ${schema.studentProfiles.userId} = ${userId}`,
        )
        .returning({ id: schema.studentProfiles.id });
      if (!rows[0]) throw notFound('child');
      return rows[0].id;
    }
    await tx.execute(sql`select id from ${schema.profiles} where id = ${userId} for update`);
    const [n] = (await tx.execute(
      sql`select count(*)::int as n from ${schema.studentProfiles} where user_id = ${userId}`,
    )) as unknown as { n: number }[];
    if ((n?.n ?? 0) >= MAX_CHILDREN) throw invalid(`at most ${MAX_CHILDREN} children`);
    const [row] = await tx
      .insert(schema.studentProfiles)
      .values({ userId, ...v })
      .returning({ id: schema.studentProfiles.id });
    return row!.id;
  });
}

export async function removeChild(db: Database, userId: string, id: string): Promise<void> {
  const rows = await db
    .delete(schema.studentProfiles)
    .where(
      sql`${schema.studentProfiles.id} = ${id} and ${schema.studentProfiles.userId} = ${userId}`,
    )
    .returning({ id: schema.studentProfiles.id });
  if (!rows[0]) throw notFound('child');
}

/** Label text for a child: "Aarav K · 5B". */
export function childLabel(c: Pick<Child, 'name' | 'grade' | 'section'>): string {
  const cls =
    c.grade === null
      ? ''
      : c.grade === -2
        ? 'Nursery'
        : c.grade === -1
          ? 'LKG'
          : c.grade === 0
            ? 'UKG'
            : String(c.grade);
  const tail = `${cls}${c.section ?? ''}`;
  return tail ? `${c.name} · ${tail}` : c.name;
}
