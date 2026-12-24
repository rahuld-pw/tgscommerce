'use client';

import { useActionState } from 'react';
import type { HelpDetail } from '@gk/core';
import { Button, Label } from '@gk/ui';
import { answerHelpAction } from '@/app/actions/help';
import { dateTime } from '@/lib/inventory-format';
import { format, t } from '@/lib/i18n';
import type { FormState } from '@/server/admin-action';

const H = t.help;

/** One help request for staff: who asked, what they got, the thread and the reply box. */
export function StaffThread({ panel, r }: { panel: 'store' | 'admin'; r: HelpDetail }) {
  const [state, act, pending] = useActionState<FormState, FormData>(
    answerHelpAction.bind(null, panel, r.id),
    null,
  );
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
      <section className="space-y-4">
        <ol className="space-y-2" data-testid="staff-thread">
          {r.messages.map((m) => (
            <li
              key={m.id}
              className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${m.fromStaff ? 'ml-auto bg-brand-600 text-white' : 'bg-white ring-1 ring-ink-300/60'}`}
            >
              <p className="whitespace-pre-wrap">{m.body}</p>
              <p className={`mt-1 text-[11px] ${m.fromStaff ? 'text-white/80' : 'text-ink-500'}`}>
                {m.author} · {dateTime(m.createdAt)}
              </p>
            </li>
          ))}
        </ol>
        <form action={act} className="space-y-2">
          <Label htmlFor="staff-reply">{H.staff.reply}</Label>
          <textarea
            id="staff-reply"
            name="message"
            maxLength={2000}
            rows={4}
            className="w-full rounded-xl border border-ink-300 bg-white px-3 py-2 text-sm"
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" name="intent" value="send" disabled={pending}>
              {H.staff.send}
            </Button>
            <Button
              type="submit"
              name="intent"
              value="sendResolve"
              variant="secondary"
              disabled={pending}
            >
              {H.staff.sendSolve}
            </Button>
            {r.status !== 'resolved' && (
              <Button
                type="submit"
                name="intent"
                value="resolve"
                variant="ghost"
                disabled={pending}
              >
                {H.staff.resolve}
              </Button>
            )}
          </div>
          {state && (
            <p role="status" className={`text-sm ${state.ok ? 'text-success' : 'text-red-700'}`}>
              {state.message}
            </p>
          )}
        </form>
      </section>
      <aside className="space-y-3 rounded-2xl bg-white p-4 text-sm shadow-soft ring-1 ring-ink-100">
        <p>
          <span className="block text-xs text-ink-500">{H.staff.customer}</span>
          {r.customer.name ?? '—'} {r.customer.phoneHint && `(${r.customer.phoneHint})`}
        </p>
        <p>
          <span className="block text-xs text-ink-500">{H.staff.order}</span>
          {r.orderNo}
          {r.shipmentNo && ` · ${r.shipmentNo}`} · {r.storeName}
        </p>
        <p>
          <span className="block text-xs text-ink-500">{H.staff.state}</span>
          <span data-testid="staff-help-status">{H.status[r.status]}</span>
        </p>
        <div>
          <span className="block text-xs text-ink-500">{H.staff.items}</span>
          <ul className="list-disc pl-4">
            {r.items.map((i) => (
              <li key={i.title}>
                {i.title} × {i.quantity}
              </li>
            ))}
          </ul>
        </div>
        <p className="text-xs text-ink-500">{format(H.requestNo, { no: r.requestNo })}</p>
      </aside>
    </div>
  );
}
