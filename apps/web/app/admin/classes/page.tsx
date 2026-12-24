import { classLevelUse, freeClassPositions, getClassLevels } from '@gk/core';
import { Card, CardTitle } from '@gk/ui';
import { GRADE_MAX, GRADE_MIN } from '@gk/validators';
import { addClassLevelAction, saveClassLevelsAction } from '@/app/admin/classes-actions';
import { AdminForm } from '@/components/admin/admin-form';
import { Field, Select } from '@/components/admin/fields';
import { format, t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';
import { db } from '@/server/db';

/** Class level names, order and visibility (D-186). */
export default async function ClassesPage() {
  await pageAdmin();
  const [levels, use] = await Promise.all([getClassLevels(db()), classLevelUse(db())]);
  const free = freeClassPositions(levels, GRADE_MIN, GRADE_MAX);
  const C = t.admin.classesPage;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{C.title}</h1>
        <p className="mt-1 text-sm text-ink-500">{C.hint}</p>
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <Card className="min-w-0">
          <CardTitle>{C.levels}</CardTitle>
          <p className="mt-1 mb-3 text-sm text-ink-500">{C.levelsHint}</p>
          <AdminForm action={saveClassLevelsAction} submitLabel={C.save}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm" data-testid="class-levels">
                <thead>
                  <tr>
                    <th className="text-left">{C.position}</th>
                    <th className="text-left">{C.name}</th>
                    <th>{C.shown}</th>
                    <th className="text-right">{C.used}</th>
                    <th>{C.remove}</th>
                  </tr>
                </thead>
                <tbody>
                  {levels.map((l, i) => {
                    const n = use.get(l.grade) ?? 0;
                    return (
                      <tr key={l.grade} data-testid="class-level">
                        <td className="text-ink-500">{i + 1}</td>
                        <td>
                          <input
                            name={`label_${l.grade}`}
                            defaultValue={l.label}
                            aria-label={`${C.name} ${i + 1}`}
                            required
                            maxLength={40}
                            className="w-full min-w-32 rounded-lg border border-ink-300 px-2 py-1.5"
                          />
                        </td>
                        <td className="text-center">
                          <input
                            type="checkbox"
                            name={`active_${l.grade}`}
                            defaultChecked={l.active}
                            aria-label={`${C.shown}: ${l.label}`}
                            className="size-4 accent-brand-600"
                          />
                        </td>
                        <td className="text-right tabular-nums">{n}</td>
                        <td className="text-center">
                          {n ? (
                            <span className="text-xs text-ink-500">{C.inUse}</span>
                          ) : (
                            <input
                              type="checkbox"
                              name={`remove_${l.grade}`}
                              aria-label={`${C.remove}: ${l.label}`}
                              className="size-4 accent-red-600"
                            />
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </AdminForm>
        </Card>
        <Card>
          <CardTitle>{C.add}</CardTitle>
          <p className="mt-1 mb-3 text-sm text-ink-500">{C.addHint}</p>
          {free.length ? (
            <AdminForm action={addClassLevelAction} submitLabel={C.addButton}>
              <Field name="label" label={C.name} required />
              <Select
                name="grade"
                label={C.where}
                defaultValue={String(free[free.length - 1]!.grade)}
                options={free.map((f) => ({
                  value: String(f.grade),
                  label:
                    f.before && f.after
                      ? format(C.between, { a: f.after, b: f.before })
                      : f.before
                        ? format(C.before, { name: f.before })
                        : format(C.after, { name: f.after ?? '' }),
                }))}
              />
            </AdminForm>
          ) : (
            <p className="text-sm text-ink-500">{C.noRoom}</p>
          )}
        </Card>
      </div>
    </div>
  );
}
