import Link from 'next/link';
import type { Route } from 'next';
import { listCredits, listSchools } from '@gk/core';
import { Badge, Card, CardTitle } from '@gk/ui';
import { issueCreditAction } from '@/app/admin/credits-actions';
import { AdminForm } from '@/components/admin/admin-form';
import { Field, Grid, Select } from '@/components/admin/fields';
import { formatInr } from '@/lib/catalog-format';
import { t } from '@/lib/i18n';
import { dateTime } from '@/lib/inventory-format';
import { pageAdmin } from '@/server/admin-page';
import { db } from '@/server/db';

const C = t.credits;

/** Gift cards and school credit notes (D-158). */
export default async function CreditsPage({ searchParams }: PageProps<'/admin/credits'>) {
  const sp = await searchParams;
  const q = typeof sp.q === 'string' ? sp.q : '';
  const { ctx } = await pageAdmin();
  const [rows, schools] = await Promise.all([listCredits(ctx, { q }), listSchools(db())]);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{C.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-500">{C.intro}</p>
      </div>
      <Card>
        <CardTitle className="mb-4">{C.issue}</CardTitle>
        <AdminForm action={issueCreditAction} submitLabel={C.issue}>
          <Grid>
            <Select
              name="kind"
              label={C.kind}
              defaultValue="gift_card"
              options={[
                { value: 'gift_card', label: C.kinds.gift_card },
                { value: 'credit_note', label: C.kinds.credit_note },
              ]}
            />
            <Field name="amount" label={C.amount} inputMode="decimal" required />
            <Field name="customer" label={C.customer} />
            <Select
              name="schoolId"
              label={C.school}
              defaultValue=""
              options={[
                { value: '', label: C.anySchool },
                ...schools.map((s) => ({ value: s.id, label: s.name })),
              ]}
            />
            <Field name="expiresAt" label={C.expires} type="date" />
            <Field name="note" label={C.note} />
          </Grid>
        </AdminForm>
      </Card>
      <form className="flex gap-2" role="search">
        <input
          name="q"
          defaultValue={q}
          aria-label={C.search}
          placeholder={C.search}
          className="h-10 w-full max-w-sm rounded-xl border border-ink-300 px-3 text-sm"
        />
      </form>
      {!rows.length ? (
        <p className="text-sm text-ink-500">{C.none}</p>
      ) : (
        <table className="w-full text-sm" data-testid="credits">
          <thead>
            <tr>
              <th className="text-left">{C.code}</th>
              <th className="text-left">{C.kind}</th>
              <th className="text-right">{C.balance}</th>
              <th className="text-right">{C.initial}</th>
              <th className="text-left">{C.note}</th>
              <th className="text-left">{C.ledger}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>
                  <Link href={`/admin/credits/${r.id}` as Route} className="font-mono underline">
                    ••••-{r.last4}
                  </Link>{' '}
                  {r.status === 'void' && <Badge tone="danger">{C.status.void}</Badge>}
                </td>
                <td>
                  {C.kinds[r.kind]}
                  {r.schoolName ? ` · ${r.schoolName}` : ''}
                  {r.customer ? ` · ${r.customer}` : ''}
                </td>
                <td className="text-right tabular-nums">{formatInr(r.balancePaise)}</td>
                <td className="text-right tabular-nums">{formatInr(r.initialPaise)}</td>
                <td>{r.note}</td>
                <td>{dateTime(r.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
