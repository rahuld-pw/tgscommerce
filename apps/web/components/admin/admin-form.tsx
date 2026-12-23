'use client';

import {
  type FormEvent,
  type ReactNode,
  startTransition,
  useActionState,
  useEffect,
  useRef,
} from 'react';
import { Button } from '@gk/ui';
import type { FormState } from '@/server/admin-action';
import { AlertIcon, CheckIcon } from '../icons';

type Action = (prev: FormState, fd: FormData) => Promise<FormState>;

/** Form bound to an admin server action, with a status line for success / errors. */
export function AdminForm({
  action,
  children,
  submitLabel = 'Save',
  className = 'space-y-4',
  variant = 'primary',
  encType,
  resetOnSuccess = false,
  submitName,
  submitValue,
}: {
  action: Action;
  children?: ReactNode;
  submitLabel?: string;
  className?: string;
  variant?: 'primary' | 'secondary' | 'danger';
  encType?: 'multipart/form-data';
  /** Clear the fields after a successful save (forms that add a new row). */
  resetOnSuccess?: boolean;
  /** name/value sent with the main button (forms with several submit buttons). */
  submitName?: string;
  submitValue?: string;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok && resetOnSuccess) ref.current?.reset();
  }, [state, resetOnSuccess]);
  // Submit via a transition so React does not reset the fields when validation fails
  // (`action` still works without JavaScript).
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // Keep the clicked button's name/value (forms with more than one submit button).
    const submitter = (e.nativeEvent as SubmitEvent).submitter;
    const fd = new FormData(e.currentTarget, submitter);
    startTransition(() => formAction(fd));
  };
  return (
    <form ref={ref} action={formAction} onSubmit={onSubmit} className={className} encType={encType}>
      {children}
      <div className="gk-form-actions flex flex-wrap items-center gap-3">
        <Button
          type="submit"
          variant={variant}
          disabled={pending}
          name={submitName}
          value={submitValue}
        >
          {pending ? 'Saving…' : submitLabel}
        </Button>
        {state && (
          <div
            role="status"
            data-testid="form-status"
            className={`flex max-w-full items-start gap-2 rounded-xl px-3 py-2 text-sm whitespace-pre-line ring-1 ring-inset ${
              state.ok
                ? 'bg-green-50 text-success ring-green-600/20'
                : 'bg-red-50 text-danger ring-red-600/20'
            }`}
          >
            {state.ok ? (
              <CheckIcon className="mt-0.5 size-4 shrink-0" />
            ) : (
              <AlertIcon className="mt-0.5 size-4 shrink-0" />
            )}
            <div className="min-w-0">
              {state.message}
              {state.errors && (
                <ul className="mt-1 list-disc pl-5">
                  {state.errors.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </div>
    </form>
  );
}
