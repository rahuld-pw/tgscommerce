'use client';

import {
  type FormEvent,
  type ReactNode,
  startTransition,
  useActionState,
  useEffect,
  useRef,
  useState,
} from 'react';
import { Button } from '@gk/ui';
import type { FormState } from '@/server/admin-action';

type Action = (prev: FormState, fd: FormData) => Promise<FormState>;

/**
 * Wraps a list whose rows carry `<RowCheck>` boxes: a bar to pick rows and delete them in one
 * go (super admins, D-195). The server deletes what is unused and archives the rest.
 */
export function BulkDelete({
  action,
  children,
  labels,
}: {
  action: Action;
  children: ReactNode;
  labels: { selectAll: string; selected: string; delete: string; confirm: string };
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null);
  const [picked, setPicked] = useState({ n: 0, at: 0 });
  const recount = () =>
    setPicked({
      n: ref.current?.querySelectorAll('input[name="ids"]:checked').length ?? 0,
      at: Date.now(),
    });
  // After a successful delete nothing is ticked any more (the boxes are cleared below).
  const count = state?.ok && state.at > picked.at ? 0 : picked.n;
  useEffect(() => {
    if (state?.ok)
      ref.current
        ?.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')
        .forEach((b) => (b.checked = false));
  }, [state]);
  const toggleAll = (on: boolean) => {
    ref.current
      ?.querySelectorAll<HTMLInputElement>('input[name="ids"]')
      .forEach((b) => (b.checked = on));
    recount();
  };
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!count || !window.confirm(labels.confirm.replace('{n}', String(count)))) return;
    const fd = new FormData(e.currentTarget);
    startTransition(() => formAction(fd));
  };
  return (
    <form ref={ref} action={formAction} onSubmit={onSubmit} onChange={recount} data-no-guard>
      <div
        className="mb-3 flex flex-wrap items-center gap-3 rounded-xl bg-ink-50 px-3 py-2 text-sm"
        data-testid="bulk-bar"
      >
        <label className="flex items-center gap-2 font-medium">
          <input
            type="checkbox"
            aria-label={labels.selectAll}
            onChange={(e) => toggleAll(e.currentTarget.checked)}
            className="size-4 accent-brand-600"
          />
          {labels.selectAll}
        </label>
        <span className="text-ink-500 tabular-nums">
          {labels.selected.replace('{n}', String(count))}
        </span>
        <Button
          type="submit"
          variant="danger"
          size="sm"
          disabled={!count || pending}
          className="ml-auto"
        >
          {pending ? '…' : labels.delete}
        </Button>
        {state && (
          <p
            role="status"
            data-testid="bulk-status"
            className={`w-full text-sm ${state.ok ? 'text-success' : 'text-danger'}`}
          >
            {state.message}
          </p>
        )}
      </div>
      {children}
    </form>
  );
}

/** One row's box inside `<BulkDelete>`. */
export function RowCheck({ id, label }: { id: string; label: string }) {
  return (
    <input
      type="checkbox"
      name="ids"
      value={id}
      aria-label={label}
      className="size-4 accent-brand-600"
    />
  );
}
