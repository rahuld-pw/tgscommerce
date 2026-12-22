'use client';

import { type ReactNode, useActionState } from 'react';
import { Button } from '@gk/ui';
import type { GrowthState } from '@/app/actions/growth';

type Action = (prev: GrowthState, fd: FormData) => Promise<GrowthState>;

/** Small shopper form bound to a server action, with a status line. */
export function InlineForm({
  action,
  children,
  submitLabel,
  variant = 'primary',
  className = 'space-y-3',
  testId,
}: {
  action: Action;
  children?: ReactNode;
  submitLabel: string;
  variant?: 'primary' | 'secondary' | 'danger';
  className?: string;
  testId?: string;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  return (
    <form action={formAction} className={className} data-testid={testId}>
      {children}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant={variant} disabled={pending}>
          {submitLabel}
        </Button>
        {state && (
          <p role="status" className={`text-sm ${state.ok ? 'text-success' : 'text-danger'}`}>
            {state.message}
          </p>
        )}
      </div>
    </form>
  );
}
