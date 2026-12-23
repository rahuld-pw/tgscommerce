import { tillDay, type TillClose } from '@gk/core';
import { Badge, Card, CardTitle } from '@gk/ui';
import { closeTillAction } from '@/app/actions/till';
import { AdminForm } from '@/components/admin/admin-form';
import { Field, Grid } from '@/components/admin/fields';
import { formatInr } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';
import { dateTime } from '@/lib/inventory-format';
import { orNotFound, pageStore } from '@/server/admin-page';

const T = t.till;
const TILL_TONE = { balanced: 'success', short: 'danger', over: 'warning' } as const;
const signed = (n: number) => (n > 0 ? `+${formatInr(n)}` : formatInr(n));

/** End-of-day cash and UPI close for one store (D-162). */
export default async function StoreTillPage({
  params,
  searchParams,
}: PageProps<'/store/[loc]/till'>) {
  const { loc } = await params;
  const sp = await searchParams;
  const { ctx } = await pageStore();
  const day = await orNotFound(
    tillDay(ctx, loc, { date: typeof sp.date === 'string' ? sp.date : undefined }),
  );
  const e = day.expected;
  const showForm = !day.close || day.canRedo;
  return (
    <div className="space-y-6" data-testid="store-till">
      <div>
        <h1 className="text-2xl font-semibold">{T.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-500">{T.intro}</p>
      </div>
      <Card>
        <CardTitle className="mb-4">
          {T.expected} · {day.date}
        </CardTitle>
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3" data-testid="till-expected">
          <Stat
            label={T.deskCash}
            value={formatInr(e.cashPaise)}
            sub={format(T.payments, { n: e.deskPayments + e.exchangeCollections })}
          />
          <Stat label={T.deskUpi} value={formatInr(e.upiPaise)} />
          <Stat
            label={T.cod}
            value={formatInr(e.codPaise)}
            sub={format(T.deliveries, { n: e.codDeliveries })}
          />
        </dl>
      </Card>
      {day.close ? <CloseResult close={day.close} /> : null}
      {showForm ? (
        <Card>
          <CardTitle className="mb-4">{day.close ? T.recount : T.close}</CardTitle>
          <AdminForm
            action={closeTillAction.bind(null, loc)}
            submitLabel={day.close ? T.recount : T.close}
          >
            <input type="hidden" name="date" value={day.date} />
            <Grid>
              <Field name="countedCash" label={T.countedCash} inputMode="decimal" required />
              <Field name="countedUpi" label={T.countedUpi} inputMode="decimal" required />
              <Field name="note" label={T.note} hint={T.noteHint} />
            </Grid>
          </AdminForm>
        </Card>
      ) : (
        <p className="text-sm text-ink-500">{T.recountHint}</p>
      )}
      <Card>
        <CardTitle className="mb-4">{T.recent}</CardTitle>
        {day.recent.length === 0 ? (
          <p className="text-sm text-ink-500">{T.none}</p>
        ) : (
          <table data-testid="till-recent">
            <thead>
              <tr>
                <th>{T.date}</th>
                <th>{T.result}</th>
                <th>{T.cashDiff}</th>
                <th>{T.upiDiff}</th>
                <th>{T.note}</th>
              </tr>
            </thead>
            <tbody>
              {day.recent.map((c) => (
                <tr key={c.id}>
                  <td>{c.businessDate}</td>
                  <td>
                    <Badge tone={TILL_TONE[c.status]}>{T.statuses[c.status]}</Badge>
                  </td>
                  <td className="tabular-nums">{signed(c.cashDiffPaise)}</td>
                  <td className="tabular-nums">{signed(c.upiDiffPaise)}</td>
                  <td className="text-sm text-ink-500">{c.note ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

function CloseResult({ close }: { close: TillClose }) {
  return (
    <Card data-testid="till-result" data-status={close.status}>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <CardTitle>{T.result}</CardTitle>
        <Badge tone={TILL_TONE[close.status]}>{T.statuses[close.status]}</Badge>
      </div>
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Stat label={T.countedCash} value={formatInr(close.countedCashPaise)} />
        <Stat label={T.cashDiff} value={signed(close.cashDiffPaise)} />
        <Stat label={T.countedUpi} value={formatInr(close.countedUpiPaise)} />
        <Stat label={T.upiDiff} value={signed(close.upiDiffPaise)} />
      </dl>
      <p className="mt-4 text-sm text-ink-500">
        {format(T.closedBy, { name: close.closedByName ?? '—', time: dateTime(close.closedAt) })}
        {close.note ? ` · ${close.note}` : ''}
      </p>
    </Card>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div>
      <dt className="text-xs text-ink-500">{label}</dt>
      <dd className="mt-1 text-lg font-semibold tabular-nums">{value}</dd>
      {sub ? <dd className="text-xs text-ink-500">{sub}</dd> : null}
    </div>
  );
}
