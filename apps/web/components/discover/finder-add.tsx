'use client';

import { useActionState, useEffect, useRef } from 'react';
import { finderAddAction } from '@/app/actions/discover';
import { openCartDrawer } from '@/components/cart/cart-drawer';
import { CartIcon } from '@/components/icons';
import { confetti, flyToCart } from '@/lib/fx';
import { t } from '@/lib/i18n';

/** "Add all required items" on a kit finder list; the server adds what is in stock nearby. */
export function FinderAdd({ booklistId }: { booklistId: string }) {
  const [state, action, pending] = useActionState(finderAddAction.bind(null, booklistId), null);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!state?.ok) return;
    flyToCart(btn.current);
    confetti(btn.current, 20);
    const id = window.setTimeout(openCartDrawer, 700);
    return () => window.clearTimeout(id);
  }, [state]);
  return (
    <form action={action} className="space-y-2">
      <button
        ref={btn}
        type="submit"
        disabled={pending}
        className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-brand-500 to-brand-700 px-5 font-bold text-white shadow-[var(--shadow-lift)] transition hover:-translate-y-0.5 disabled:opacity-60"
        data-testid="finder-add-all"
      >
        <CartIcon className={`size-5 ${pending ? 'animate-pulse' : ''}`} />
        {t.discover.finder.addAll}
      </button>
      {state && (
        <p
          role="status"
          className={`text-sm font-medium ${state.ok ? 'text-success' : 'text-danger'}`}
        >
          {state.message}
        </p>
      )}
    </form>
  );
}
