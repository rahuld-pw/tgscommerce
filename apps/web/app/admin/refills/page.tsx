import { adminCategories, adminSchools, listRefillReminders } from '@gk/core';
import { Badge, Card, CardTitle } from '@gk/ui';
import { cancelRefillAction, saveRefillAction } from '@/app/admin/growth-actions';
import { AdminForm } from '@/components/admin/admin-form';
import { Field, Grid, Select } from '@/components/admin/fields';
import { gradeOptions } from '@/components/admin/product-fields';
import { format, t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';
import { classesReady } from '@/server/classes';

const R = t.growth.refills;
const TONE = { scheduled: 'info', sent: 'success', cancelled: 'neutral' } as const;

/** Mid-year refill reminders (D-133). */
export default async function RefillsPage() {
  await classesReady();
  const { ctx } = await pageAdmin();
  const [rows, cats, schools] = await Promise.all([
    listRefillReminders(ctx),
    adminCategories(ctx),
    adminSchools(ctx),
  ]);
  const anyGrade = [{ value: '', label: R.anyGrade }, ...gradeOptions()];
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{R.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-500">{R.intro}</p>
      </div>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_28rem]">
        <section className="min-w-0 space-y-3">
          {rows.length === 0 && (
            <Card>
              <p className="text-sm text-ink-500">{R.empty}</p>
            </Card>
          )}
          {rows.map((r) => (
            <Card key={r.id} className="space-y-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold">{r.title}</p>
                  <p className="text-xs text-ink-500">
                    {r.sendOn} · {r.link}
                  </p>
                </div>
                <Badge tone={TONE[r.status as keyof typeof TONE] ?? 'neutral'}>
                  {R.statuses[r.status as keyof typeof R.statuses] ?? r.status}
                </Badge>
              </div>
              <p className="text-sm text-ink-700">{r.message}</p>
              <p className="text-xs text-ink-500">
                {[
                  cats.find((c) => c.id === r.categoryId)?.name,
                  schools.find((s) => s.id === r.schoolId)?.name,
                  r.gradeMin !== null || r.gradeMax !== null
                    ? `${r.gradeMin ?? '…'}–${r.gradeMax ?? '…'}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
                {r.status === 'sent' && ` · ${format(R.sentTo, { n: r.sentCount ?? 0 })}`}
              </p>
              {r.status === 'scheduled' && (
                <AdminForm
                  action={cancelRefillAction.bind(null, r.id)}
                  submitLabel={R.cancel}
                  variant="secondary"
                >
                  {null}
                </AdminForm>
              )}
            </Card>
          ))}
        </section>
        <Card>
          <CardTitle className="mb-4">{R.new}</CardTitle>
          <AdminForm action={saveRefillAction} resetOnSuccess submitLabel={R.save}>
            <Field name="title" label={R.reminderTitle} required />
            <div className="space-y-1.5">
              <label htmlFor="f-message" className="text-sm font-medium">
                {R.message}
              </label>
              <textarea
                id="f-message"
                name="message"
                rows={3}
                maxLength={300}
                required
                className="w-full rounded-xl border border-ink-300 p-2.5 text-sm"
              />
              <p className="text-xs text-ink-500">{R.messageHint}</p>
            </div>
            <Field
              name="link"
              label={R.link}
              hint={R.linkHint}
              defaultValue="/booklists"
              required
            />
            <Select
              name="categoryId"
              label={R.category}
              options={[
                { value: '', label: R.anyCategory },
                ...cats.map((c) => ({ value: c.id, label: c.name })),
              ]}
            />
            <Select
              name="schoolId"
              label={R.school}
              options={[
                { value: '', label: R.anySchool },
                ...schools.map((s) => ({ value: s.id, label: s.name })),
              ]}
            />
            <Grid>
              <Select name="gradeMin" label={R.gradeMin} options={anyGrade} />
              <Select name="gradeMax" label={R.gradeMax} options={anyGrade} />
            </Grid>
            <Field name="sendOn" label={R.sendOn} type="date" required />
          </AdminForm>
        </Card>
      </div>
    </div>
  );
}
