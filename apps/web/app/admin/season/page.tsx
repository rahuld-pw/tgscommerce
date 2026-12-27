import type { Route } from 'next';
import Link from 'next/link';
import { adminSchools, getSeason, seasonProgress } from '@gk/core';
import { Card, CardTitle } from '@gk/ui';
import { saveSeasonAction } from '@/app/admin/season-actions';
import { AdminForm } from '@/components/admin/admin-form';
import { Check, Field } from '@/components/admin/fields';
import { SeasonProgressTable } from '@/components/season/season-progress';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';
import { classesReady } from '@/server/classes';
import { db } from '@/server/db';

const A = t.season.admin;

/** Back-to-school season (D-191): banner settings and per-school progress with nudges. */
export default async function SeasonPage({ searchParams }: PageProps<'/admin/season'>) {
  const { ctx } = await pageAdmin();
  await classesReady();
  const sp = await searchParams;
  const [season, schools] = await Promise.all([getSeason(db()), adminSchools(ctx)]);
  const active = schools.filter((s) => s.active);
  const chosen = active.find((s) => s.id === sp.school) ?? active[0];
  const progress = chosen ? await seasonProgress(db(), chosen.id, season) : null;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{A.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-500">{A.hint}</p>
      </div>
      <div className="grid gap-6 lg:grid-cols-[22rem_minmax(0,1fr)] lg:items-start">
        <Card>
          <AdminForm action={saveSeasonAction} submitLabel={A.save}>
            <Check name="enabled" label={A.enabled} defaultChecked={season.enabled} />
            <Field name="name" label={A.name} defaultValue={season.name} required />
            <Field
              name="startsOn"
              label={A.startsOn}
              type="date"
              defaultValue={season.startsOn}
              required
            />
            <Field
              name="ordersFrom"
              label={A.ordersFrom}
              type="date"
              defaultValue={season.ordersFrom}
              required
            />
            <Field name="message" label={A.message} defaultValue={season.message} />
            <Field name="path" label={A.path} defaultValue={season.path} />
          </AdminForm>
        </Card>
        <Card>
          <CardTitle>{A.progress}</CardTitle>
          <p className="mt-1 mb-3 text-xs text-ink-500">{A.progressHint}</p>
          <nav aria-label={A.school} className="mb-4 flex flex-wrap gap-2">
            {active.map((s) => (
              <Link
                key={s.id}
                href={`/admin/season?school=${s.id}` as Route}
                aria-current={s.id === chosen?.id ? 'page' : undefined}
                className={`rounded-full px-3 py-1 text-sm font-medium ring-1 ${
                  s.id === chosen?.id
                    ? 'bg-brand-600 text-white ring-brand-600'
                    : 'bg-white text-ink-700 ring-ink-300'
                }`}
              >
                {s.name}
              </Link>
            ))}
          </nav>
          {progress && chosen ? (
            <SeasonProgressTable progress={progress} schoolName={chosen.name} nudge />
          ) : null}
        </Card>
      </div>
    </div>
  );
}
