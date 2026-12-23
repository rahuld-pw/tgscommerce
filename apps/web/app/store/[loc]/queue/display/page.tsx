import { queueBoard } from '@gk/core';
import { AutoRefresh } from '@/components/queue/auto-refresh';
import { format, t } from '@/lib/i18n';
import { orNotFound, pageStore } from '@/server/admin-page';

const Q = t.queue;

/** Waiting-area screen: who is being served and who is next (D-164). Refreshes itself. */
export default async function QueueDisplayPage({
  params,
}: PageProps<'/store/[loc]/queue/display'>) {
  const { loc } = await params;
  const { ctx } = await pageStore();
  const board = await orNotFound(queueBoard(ctx, loc));
  const serving = board.serving.slice(0, 4);
  return (
    <div className="space-y-8 py-4" data-testid="queue-display">
      <AutoRefresh seconds={5} />
      <h1 className="text-3xl font-semibold">{board.locationName}</h1>
      <section>
        <h2 className="text-xl font-semibold uppercase tracking-wide text-ink-500">
          {Q.nowServing}
        </h2>
        {serving.length === 0 ? (
          <p className="mt-4 text-2xl text-ink-500">—</p>
        ) : (
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {serving.map((s) => (
              <div
                key={s.id}
                className="rounded-3xl bg-brand-600 p-6 text-white"
                data-testid="queue-now"
              >
                <p className="text-7xl font-bold tabular-nums">{s.tokenNo}</p>
                {s.counter ? (
                  <p className="mt-2 text-2xl">{format(Q.goTo, { counter: s.counter })}</p>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </section>
      <section>
        <h2 className="text-xl font-semibold uppercase tracking-wide text-ink-500">{Q.next}</h2>
        <p className="mt-3 flex flex-wrap gap-4 text-4xl font-semibold tabular-nums">
          {board.waiting.slice(0, 10).map((w) => (
            <span key={w.id}>{w.tokenNo}</span>
          ))}
          {board.waiting.length === 0 ? <span className="text-ink-500">—</span> : null}
        </p>
      </section>
    </div>
  );
}
