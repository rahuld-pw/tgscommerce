'use client';

import { useActionState } from 'react';
import type { HelpThread } from '@gk/core';
import { Button, Label } from '@gk/ui';
import { openHelpAction, replyHelpAction, resolveHelpAction } from '@/app/actions/help';
import { dateTime } from '@/lib/inventory-format';
import { format, t } from '@/lib/i18n';
import type { FormState } from '@/server/admin-action';

const H = t.help;
const TOPICS = Object.keys(H.topics) as (keyof typeof H.topics)[];
const area =
  'w-full rounded-xl border border-ink-300 bg-white px-3 py-2 text-sm focus:border-brand-500 focus:outline-none';

function Status({ state }: { state: FormState }) {
  if (!state) return null;
  return (
    <p role="status" className={`text-sm ${state.ok ? 'text-success' : 'text-red-700'}`}>
      {state.message}
    </p>
  );
}

function Thread({ orderNo, r }: { orderNo: string; r: HelpThread }) {
  const [replyState, reply, replying] = useActionState<FormState, FormData>(
    replyHelpAction.bind(null, orderNo, r.id),
    null,
  );
  const [solveState, solve, solving] = useActionState<FormState, FormData>(
    resolveHelpAction.bind(null, orderNo, r.id),
    null,
  );
  return (
    <li
      className="space-y-3 rounded-2xl bg-canvas p-4 ring-1 ring-ink-300/50"
      data-testid="help-thread"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-semibold text-ink-900">
          {H.topics[r.topic]} · {format(H.requestNo, { no: r.requestNo })}
          {r.shipmentNo && <span className="font-normal text-ink-500"> · {r.shipmentNo}</span>}
        </span>
        <span
          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${r.status === 'answered' ? 'bg-brand-50 text-brand-700' : r.status === 'resolved' ? 'bg-ink-100 text-ink-700' : 'bg-amber-50 text-amber-800'}`}
          data-testid="help-status"
        >
          {H.status[r.status]}
        </span>
      </div>
      <ol className="space-y-2">
        {r.messages.map((m) => (
          <li
            key={m.id}
            className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${m.fromStaff ? 'bg-white ring-1 ring-brand-100' : 'ml-auto bg-brand-600 text-white'}`}
            data-testid="help-message"
          >
            <p className="whitespace-pre-wrap">{m.body}</p>
            <p className={`mt-1 text-[11px] ${m.fromStaff ? 'text-ink-500' : 'text-white/80'}`}>
              {m.author} · {dateTime(m.createdAt)}
            </p>
          </li>
        ))}
      </ol>
      <form action={reply} className="space-y-2">
        <Label htmlFor={`help-reply-${r.id}`}>{H.reply}</Label>
        <textarea
          id={`help-reply-${r.id}`}
          name="message"
          required
          maxLength={2000}
          rows={2}
          className={area}
        />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="sm" disabled={replying}>
            {H.replySend}
          </Button>
          {r.status !== 'resolved' && (
            <Button
              type="submit"
              size="sm"
              variant="secondary"
              formAction={solve}
              disabled={solving}
              formNoValidate
            >
              {H.solved}
            </Button>
          )}
        </div>
        <Status state={replyState} />
        <Status state={solveState} />
      </form>
    </li>
  );
}

/** Help with this order (D-174): earlier requests as threads, and a form for a new one. */
export function HelpCard({
  orderNo,
  threads,
  shipments,
}: {
  orderNo: string;
  threads: HelpThread[];
  shipments: { id: string; shipmentNo: string }[];
}) {
  const [state, open, opening] = useActionState<FormState, FormData>(
    openHelpAction.bind(null, orderNo),
    null,
  );
  const live = threads.filter((r) => r.status !== 'resolved').length;
  return (
    <section
      id="help"
      className="space-y-4 rounded-3xl bg-white p-5 shadow-card ring-1 ring-ink-300/60"
      data-testid="help-card"
    >
      <div>
        <h2 className="font-display text-lg font-extrabold text-ink-900">{H.title}</h2>
        <p className="text-sm text-ink-500">{H.intro}</p>
      </div>
      {threads.length > 0 && (
        <ul className="space-y-3">
          {threads.map((r) => (
            <Thread key={r.id} orderNo={orderNo} r={r} />
          ))}
        </ul>
      )}
      {live < 3 && (
        <details open={threads.length === 0} className="group">
          {threads.length > 0 && (
            <summary className="cursor-pointer text-sm font-semibold text-brand-700">
              {H.another}
            </summary>
          )}
          <form action={open} className="mt-3 space-y-3">
            <div className="space-y-1">
              <Label htmlFor="help-topic">{H.topic}</Label>
              <select id="help-topic" name="topic" required className={area} defaultValue="">
                <option value="" disabled>
                  —
                </option>
                {TOPICS.map((k) => (
                  <option key={k} value={k}>
                    {H.topics[k]}
                  </option>
                ))}
              </select>
            </div>
            {shipments.length > 1 && (
              <div className="space-y-1">
                <Label htmlFor="help-shipment">{H.shipment}</Label>
                <select id="help-shipment" name="shipmentId" className={area}>
                  {shipments.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.shipmentNo}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="space-y-1">
              <Label htmlFor="help-message">{H.message}</Label>
              <textarea
                id="help-message"
                name="message"
                required
                maxLength={2000}
                rows={3}
                className={area}
              />
            </div>
            <Button type="submit" disabled={opening} data-testid="help-send">
              {H.send}
            </Button>
            <Status state={state} />
          </form>
        </details>
      )}
    </section>
  );
}
