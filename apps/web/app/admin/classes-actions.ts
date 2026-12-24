'use server';

import { getClassLevels, saveClassLevels } from '@gk/core';
import { bool, type FormState, int, runAdmin, str } from '@/server/admin-action';
import { classLevelsChanged } from '@/server/classes';
import { db } from '@/server/db';
import { t } from '@/lib/i18n';

// Class names show across the shop, admin forms and class lists.
const REVALIDATE = ['/'];

/** Rename, show/hide and remove class levels (D-186). */
export async function saveClassLevelsAction(_: FormState, fd: FormData): Promise<FormState> {
  return runAdmin(async (ctx) => {
    const current = await getClassLevels(db());
    const next = current
      .filter((l) => !bool(fd, `remove_${l.grade}`))
      .map((l) => ({
        grade: l.grade,
        label: str(fd, `label_${l.grade}`) ?? l.label,
        active: bool(fd, `active_${l.grade}`),
      }));
    await saveClassLevels(ctx, next);
    classLevelsChanged();
    return t.admin.classesPage.saved;
  }, REVALIDATE);
}

/** Add a class level at a free position. */
export async function addClassLevelAction(_: FormState, fd: FormData): Promise<FormState> {
  return runAdmin(async (ctx) => {
    const current = await getClassLevels(db());
    await saveClassLevels(ctx, [
      ...current,
      { grade: int(fd, 'grade') ?? Number.NaN, label: str(fd, 'label') ?? '', active: true },
    ]);
    classLevelsChanged();
    return t.admin.classesPage.added;
  }, REVALIDATE);
}
