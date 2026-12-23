import Link from 'next/link';
import type { Route } from 'next';
import { queueBoard, type QueueToken } from '@gk/core';
import { Badge, Card, CardTitle } from '@gk/ui';
import { callNextAction, issueTokenAction, updateTokenAction } from '@/app/actions/queue';
import { AdminForm } from '@/components/admin/admin-form';
import { Field, Grid } from '@/components/admin/fields';
import { AutoRefresh } from '@/components/queue/auto-refresh';
import { format, t } from '@/lib/i18n';
import { orNotFound, pageStore } from '@/server/admin-page';

const Q = t.queue;
const TONE = { waiting: 'neutral', called: 'info', served: 'success', skipped: 'warning' } as const;
const time = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleTimeString('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';

/** Today's pickup desk queue at one store (D-164). */
export default async function StoreQueuePage({ params }: PageProps<'/store/[loc]/queue'>) {
  const { loc } = await params;
  const { ctx } = await pageStore();
  const board = await orNotFound(queueBoard(ctx, loc));
  return (
    <div className="space-y-6" data-testid="store-queue">
      <AutoRefresh seconds={10} />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{Q.title}</h1>
          <p className="mt-1 max-w-3xl text-sm text-ink-500">{Q.intro}</p>
        </div>
        <Link
          href={`/store/${loc}/queue/display` as Route}
          className="text-sm text-brand-700 underline"
          target="_blank"
        >
          {Q.display}
        </Link>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <AdminForm action={callNextAction.bind(null, loc)} submitLabel={Q.callNext}>
            <Field name="counter" label={Q.counter} hint={Q.counterHint} />
          </AdminForm>
        </Card>
        <Card>
          <CardTitle className="mb-3">{Q.issue}</CardTitle>
          <AdminForm
            action={issueTokenAction.bind(null, loc)}
            submitLabel={Q.issue}
            variant="secondary"
            resetOnSuccess
          >
            <Grid>
              <Field name="name" label={Q.issueName} />
              <Field name="ref" label={Q.issueRef} />
            </Grid>
          </AdminForm>
        </Card>
      </div>
      <p className="text-sm text-ink-700">
        {Q.servedCount}: <strong>{board.servedCount}</strong>
        {board.avgWaitMinutes != null ? (
          <>
            {' · '}
            {Q.avgWait}: <strong>{format(Q.minutes, { n: board.avgWaitMinutes })}</strong>
          </>
        ) : null}
      </p>
      <Tokens title={Q.serving} rows={board.serving} loc={loc} testId="queue-serving" />
      <Tokens title={Q.waiting} rows={board.waiting} loc={loc} testId="queue-waiting" />
      <Tokens title={Q.done} rows={board.done} loc={loc} testId="queue-done" />
    </div>
  );
}

function Tokens({
  title,
  rows,
  loc,
  testId,
}: {
  title: string;
  rows: QueueToken[];
  loc: string;
  testId: string;
}) {
  return (
    <Card>
      <CardTitle className="mb-4">{title}</CardTitle>
      {rows.length === 0 ? (
        <p className="text-sm text-ink-500">{Q.none}</p>
      ) : (
        <table data-testid={testId}>
          <thead>
            <tr>
              <th>{Q.token}</th>
              <th>{Q.who}</th>
              <th>{Q.counter}</th>
              <th />
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} data-token={r.tokenNo}>
                <td className="text-lg font-semibold tabular-nums">{r.tokenNo}</td>
                <td>
                  {r.orderNo ?? r.name ?? Q.walkIn}
                  {r.orderNo && r.name ? ` · ${r.name}` : ''}
                  <span className="block text-xs text-ink-500">
                    {time(r.createdAt)}
                    {r.calledAt ? ` → ${time(r.calledAt)}` : ''}
                  </span>
                </td>
                <td>{r.counter ?? '—'}</td>
                <td>
                  <Badge tone={TONE[r.status]}>{Q.statuses[r.status]}</Badge>
                </td>
                <td>
                  <div className="flex flex-wrap gap-2">
                    {r.status !== 'served' ? (
                      <AdminForm
                        action={updateTokenAction.bind(null, loc, r.id, 'call')}
                        submitLabel={r.status === 'waiting' ? Q.call : Q.recall}
                        variant="secondary"
                        className="contents"
                      >
                        <input type="hidden" name="counter" value={r.counter ?? ''} />
                      </AdminForm>
                    ) : null}
                    {r.status === 'waiting' || r.status === 'called' ? (
                      <>
                        <AdminForm
                          action={updateTokenAction.bind(null, loc, r.id, 'served')}
                          submitLabel={Q.served}
                          className="contents"
                        >
                          {null}
                        </AdminForm>
                        <AdminForm
                          action={updateTokenAction.bind(null, loc, r.id, 'skipped')}
                          submitLabel={Q.skip}
                          variant="danger"
                          className="contents"
                        >
                          {null}
                        </AdminForm>
                      </>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}
