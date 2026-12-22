'use client';

import { useActionState } from 'react';
import { type GrowthState, savePersonalisationAction } from '@/app/actions/growth';
import { t } from '@/lib/i18n';

const P = t.growth.personalise;

/** Name for labels on a personalised cart line (D-130). */
export function PersonaliseForm({ lineId, value }: { lineId: string; value: string | null }) {
  const [state, action, pending] = useActionState<GrowthState, FormData>(
    savePersonalisationAction.bind(null, lineId),
    null,
  );
  return (
    <form action={action} className="flex flex-wrap items-center gap-2" data-testid="personalise">
      <label className="sr-only" htmlFor={`pz-${lineId}`}>
        {P.label}
      </label>
      <input
        id={`pz-${lineId}`}
        name="personalisation"
        defaultValue={value ?? ''}
        maxLength={60}
        placeholder={P.placeholder}
        className="h-9 min-w-0 flex-1 rounded-lg border border-ink-300 px-2.5 text-sm"
      />
      <button
        type="submit"
        disabled={pending}
        className="h-9 rounded-lg bg-ink-900 px-3 text-sm font-medium text-white hover:bg-ink-700 disabled:opacity-60"
      >
        {P.save}
      </button>
      {state && (
        <span className={`text-xs ${state.ok ? 'text-success' : 'text-danger'}`}>
          {state.message}
        </span>
      )}
    </form>
  );
}
