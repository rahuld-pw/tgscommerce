'use client';

import { useActionState } from 'react';
import { fillSharedListAction, type GrowthState } from '@/app/actions/growth';
import { format, t } from '@/lib/i18n';

const B = t.growth.booklists;

/** Opened from a WhatsApp link (D-169): add every required item in one tap. */
export function SharedListBanner({
  booklistId,
  requiredCount,
  hasLocation,
}: {
  booklistId: string;
  requiredCount: number;
  hasLocation: boolean;
}) {
  const [state, action, pending] = useActionState<GrowthState, FormData>(
    fillSharedListAction.bind(null, booklistId),
    null,
  );
  return (
    <section
      className="flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-[#25D366]/10 p-5 ring-1 ring-[#25D366]/40"
      data-testid="shared-list"
    >
      <div className="max-w-xl">
        <h2 className="font-display text-lg font-bold">{B.sharedTitle}</h2>
        <p className="text-sm text-ink-700">
          {hasLocation ? format(B.sharedBody, { n: requiredCount }) : B.sharedPincode}
        </p>
        {state && !state.ok && (
          <p role="status" className="mt-1 text-sm text-danger">
            {state.message}
          </p>
        )}
      </div>
      <form action={action}>
        <button
          type="submit"
          disabled={pending || !hasLocation || requiredCount === 0}
          className="rounded-full bg-brand-600 px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-brand-700 disabled:opacity-60"
        >
          {format(B.fillCart, { n: requiredCount })}
        </button>
      </form>
    </section>
  );
}
