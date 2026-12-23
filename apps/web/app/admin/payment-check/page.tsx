import Link from 'next/link';
import type { Route } from 'next';
import {
  getPaymentCheck,
  listPaymentChecks,
  type PaymentCheckRow,
  type PaymentCheckSummary,
} from '@gk/core';
import { Badge, Card, CardTitle } from '@gk/ui';
import { runPaymentCheckAction } from '@/app/admin/payment-check-actions';
import { AdminForm } from '@/components/admin/admin-form';
import { Field, Grid } from '@/components/admin/fields';
import { formatInr } from '@/lib/catalog-format';
import { t } from '@/lib/i18n';
import { dateTime } from '@/lib/inventory-format';
import { pageAdmin } from '@/server/admin-page';

const P = t.paymentCheck;
const TONE = { ok: 'success', issues: 'warning', failed: 'danger', running: 'neutral' } as const;
const inr = (n: number | null | undefined) => (n == null ? '—' : formatInr(n));

/** Daily payment check (D-161): runs, totals and what needs a look. */
export default async function PaymentCheckPage({
  searchParams,
}: PageProps<'/admin/payment-check'>) {
  const sp = await searchParams;
  const { ctx } = await pageAdmin();
  const runs = await listPaymentChecks(ctx);
  const wanted = typeof sp.id === 'string' ? sp.id : null;
  const shown: PaymentCheckRow | null = wanted
    ? await getPaymentCheck(ctx, wanted).catch(() => null)
    : (runs[0] ?? null);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{P.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-500">{P.intro}</p>
      </div>
      <Card>
        <AdminForm action={runPaymentCheckAction} submitLabel={P.run}>
          <Grid>
            <Field name="date" label={P.date} type="date" hint={P.dateHint} />
          </Grid>
        </AdminForm>
      </Card>
      {shown ? <CheckDetail run={shown} /> : null}
      <Card>
        <CardTitle className="mb-4">{P.runs}</CardTitle>
        {runs.length === 0 ? (
          <p className="text-sm text-ink-500">{P.none}</p>
        ) : (
          <table data-testid="payment-checks">
            <thead>
              <tr>
                <th>{P.day}</th>
                <th>{P.when}</th>
                <th>{P.provider}</th>
                <th>{P.result}</th>
                <th>{P.found}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id}>
                  <td>{r.checkDate}</td>
                  <td>{dateTime(r.createdAt)}</td>
                  <td>{r.provider ?? '—'}</td>
                  <td>
                    <Badge tone={TONE[r.status]}>{P.statuses[r.status]}</Badge>
                  </td>
                  <td>{r.issueCount}</td>
                  <td>
                    <Link
                      className="text-brand-700 underline"
                      href={`/admin/payment-check?id=${r.id}` as Route}
                    >
                      {P.open}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

function CheckDetail({ run }: { run: PaymentCheckRow }) {
  const s = run.summary as Partial<PaymentCheckSummary>;
  return (
    <Card data-testid="payment-check" data-status={run.status}>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <CardTitle>
          {P.day}: {run.checkDate}
        </CardTitle>
        <Badge tone={TONE[run.status]}>{P.statuses[run.status]}</Badge>
      </div>
      {run.error ? <p className="mb-4 text-sm text-danger">{run.error}</p> : null}
      {!run.providerChecked ? <p className="mb-4 text-sm text-ink-500">{P.oursOnly}</p> : null}
      {run.status !== 'failed' ? (
        <dl className="mb-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Stat
            label={P.ourCaptured}
            value={`${inr(s.ourCapturedPaise)} · ${s.ourCapturedCount ?? 0}`}
          />
          <Stat
            label={P.theirCaptured}
            value={
              s.theirCapturedPaise == null
                ? '—'
                : `${inr(s.theirCapturedPaise)} · ${s.theirCapturedCount ?? 0}`
            }
          />
          <Stat label={P.ourRefunded} value={inr(s.ourRefundedPaise)} />
          <Stat label={P.theirRefunded} value={inr(s.theirRefundedPaise)} />
        </dl>
      ) : null}
      <h3 className="mb-2 font-medium">{P.issuesTitle}</h3>
      {run.issues.length === 0 ? (
        run.status === 'failed' ? null : (
          <p className="text-sm text-success">{P.noIssues}</p>
        )
      ) : (
        <table data-testid="payment-issues">
          <thead>
            <tr>
              <th>{P.kind}</th>
              <th>{P.ref}</th>
              <th>{P.order}</th>
              <th>{P.ours}</th>
              <th>{P.theirs}</th>
              <th>{P.note}</th>
            </tr>
          </thead>
          <tbody>
            {run.issues.map((i, n) => (
              <tr key={`${i.kind}-${i.ref}-${n}`}>
                <td>{P.kinds[i.kind]}</td>
                <td className="font-mono text-xs">{i.ref}</td>
                <td>
                  {i.orderNo ? (
                    <Link
                      className="text-brand-700 underline"
                      href={`/admin/orders?q=${encodeURIComponent(i.orderNo)}` as Route}
                    >
                      {i.orderNo}
                    </Link>
                  ) : (
                    '—'
                  )}
                </td>
                <td>{inr(i.ourPaise)}</td>
                <td>{inr(i.theirPaise)}</td>
                <td className="text-sm text-ink-500">{i.note ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-ink-500">{label}</dt>
      <dd className="mt-1 font-semibold tabular-nums">{value}</dd>
    </div>
  );
}
