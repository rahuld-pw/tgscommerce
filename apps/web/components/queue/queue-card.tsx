'use client';

import { useActionState } from 'react';
import type { MyQueueToken } from '@gk/core';
import { Button } from '@gk/ui';
import { type QueueState, takeTokenAction } from '@/app/actions/queue';
import { format, t } from '@/lib/i18n';
import { AutoRefresh } from './auto-refresh';

const Q = t.queue;

/** Order page: take a queue token at the store, then follow your place (D-164). */
export function QueueCard({
  token,
  orderNo,
  shipmentId,
}: {
  token: MyQueueToken | null;
  orderNo: string;
  shipmentId: string;
}) {
  const [state, action, pending] = useActionState<QueueState>(
    takeTokenAction.bind(null, orderNo, shipmentId),
    null,
  );
  const live = token && (token.status === 'waiting' || token.status === 'called');
  if (!token || !live)
    return (
      <div
        className="rounded-2xl bg-canvas px-4 py-3 text-sm ring-1 ring-ink-300/50"
        data-testid="queue-card"
      >
        <p className="font-semibold text-ink-900">{Q.atStore}</p>
        <p className="text-ink-700">{token ? Q.finished : Q.atStoreHint}</p>
        <form action={action} className="mt-2">
          <Button type="submit" size="sm" disabled={pending}>
            {Q.take}
          </Button>
        </form>
        {state && !state.ok ? <p className="mt-2 text-rose-700">{state.message}</p> : null}
      </div>
    );
  const called = token.status === 'called';
  return (
    <div
      className={`flex items-center gap-4 rounded-2xl px-4 py-3 text-sm ring-1 ${called ? 'bg-green-50 ring-green-600' : 'bg-canvas ring-ink-300/50'}`}
      data-testid="queue-card"
      data-status={token.status}
    >
      <AutoRefresh seconds={15} />
      <div className="text-center">
        <p className="text-xs uppercase tracking-wide text-ink-500">{Q.yourToken}</p>
        <p className="text-3xl font-bold tabular-nums text-ink-900" data-testid="queue-token-no">
          {token.tokenNo}
        </p>
      </div>
      <div className="text-ink-700">
        {called ? (
          <p className="font-semibold text-emerald-700">
            {token.counter ? format(Q.calledAt, { counter: token.counter }) : Q.calledYou}
          </p>
        ) : (
          <>
            <p className="font-semibold text-ink-900">
              {token.ahead ? format(Q.ahead, { n: token.ahead }) : Q.aheadNone}
            </p>
            {token.nowServing ? (
              <p>
                {Q.nowServing}: {token.nowServing}
              </p>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
