import { type Database, schema, sql, withServiceTx, writeAudit } from '@gk/db';
import {
  type ClassLevel,
  classLevelsSchema,
  DEFAULT_CLASS_LEVELS,
  gradeLabel,
} from '@gk/validators';
import type { AdminContext } from '../admin/tx';
import { assertCan } from '../authz';
import { DomainError, invalid } from '../errors';

export const CLASS_LEVELS_KEY = 'class_levels';

/** The admin's class levels (D-186), or the built-in Nursery … Class 12. */
export async function getClassLevels(db: Database): Promise<ClassLevel[]> {
  const [row] = await db
    .select({ value: schema.settings.value })
    .from(schema.settings)
    .where(sql`${schema.settings.key} = ${CLASS_LEVELS_KEY}`);
  const parsed = classLevelsSchema.safeParse(row?.value ?? null);
  return parsed.success ? parsed.data : [...DEFAULT_CLASS_LEVELS];
}

/** How many products, kits, class lists and children use each grade. */
export async function classLevelUse(db: Database): Promise<Map<number, number>> {
  const rows = (await db.execute(sql`
    select grade, count(*)::int as n from (
      select grade from product_grades
      union all select grade from kits where grade is not null
      union all select grade from booklists
      union all select grade from student_profiles where grade is not null
    ) g group by grade`)) as unknown as { grade: number; n: number }[];
  return new Map(rows.map((r) => [Number(r.grade), Number(r.n)]));
}

/**
 * Save the class levels: rename, hide, add, or remove ones nothing uses (`catalog.write`,
 * audited). A level in use can be hidden but not removed, so old orders and lists keep a name.
 */
export async function saveClassLevels(ctx: AdminContext, input: unknown): Promise<ClassLevel[]> {
  assertCan(ctx.actor, 'catalog.write');
  const parsed = classLevelsSchema.safeParse(input);
  if (!parsed.success)
    throw invalid('class levels are not valid', {
      reasons: parsed.error.issues.map((i) => i.message),
    });
  const next = parsed.data;
  if (!next.some((l) => l.active)) throw invalid('keep at least one class shown');
  const prev = await getClassLevels(ctx.db);
  const removed = prev.filter((p) => !next.some((n) => n.grade === p.grade));
  if (removed.length) {
    const use = await classLevelUse(ctx.db);
    const busy = removed.filter((r) => (use.get(r.grade) ?? 0) > 0);
    if (busy.length)
      throw new DomainError(
        'class_in_use',
        `${busy.map((b) => b.label).join(', ')} is in use; hide it instead`,
        409,
      );
  }
  return withServiceTx(ctx.db, async (tx) => {
    await tx
      .insert(schema.settings)
      .values({
        key: CLASS_LEVELS_KEY,
        value: next,
        description: 'Class level names, order and visibility (D-186)',
        updatedBy: ctx.actor.userId,
      })
      .onConflictDoUpdate({
        target: schema.settings.key,
        set: { value: next, updatedBy: ctx.actor.userId, updatedAt: sql`now()` },
      });
    await writeAudit(tx, {
      actorType: 'user',
      actorId: ctx.actor.userId,
      action: 'class_levels.update',
      entityType: 'setting',
      entityId: null,
      before: prev,
      after: next,
      ip: ctx.ip ?? null,
      userAgent: ctx.userAgent ?? null,
    });
    return next;
  });
}

/** Free positions for a new level, with a hint of where each sits ("before Nursery"). */
/**
 * One place per gap where a new class can go, in order: before the first class,
 * between two classes that have a free number between them, after the last.
 * `grade` is the free number next to the neighbouring class, so the new class
 * sits right beside it (D-186).
 */
export function freeClassPositions(levels: readonly ClassLevel[], min: number, max: number) {
  const sorted = [...levels].sort((a, b) => a.grade - b.grade);
  const out: { grade: number; before: string | null; after: string | null }[] = [];
  const name = (l: ClassLevel) => gradeLabelOf(sorted, l.grade);
  if (!sorted.length)
    return min <= max ? [{ grade: Math.max(min, 1), before: null, after: null }] : out;
  const first = sorted[0]!;
  if (first.grade - 1 >= min)
    out.push({ grade: first.grade - 1, before: name(first), after: null });
  for (let i = 0; i + 1 < sorted.length; i++) {
    const a = sorted[i]!;
    const b = sorted[i + 1]!;
    if (b.grade - a.grade > 1) out.push({ grade: a.grade + 1, before: name(b), after: name(a) });
  }
  const last = sorted[sorted.length - 1]!;
  if (last.grade + 1 <= max) out.push({ grade: last.grade + 1, before: null, after: name(last) });
  return out;
}
const gradeLabelOf = (levels: readonly ClassLevel[], g: number) =>
  levels.find((l) => l.grade === g)?.label ?? gradeLabel(g);
